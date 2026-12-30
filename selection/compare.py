"""Compare review queues on one frozen candidate pool without reading labels to rank."""

import argparse
from collections import Counter, defaultdict, deque
from statistics import fmean

from .common import check, digest, fields, read, save, token
from .intents import cluster, cosine, manifest, nearest, prepare, route, score

POLICIES = ("novelty", "random", "latest", "balanced", "diversity", "seed_only", "recent_base")
MEASURES = ("mean_novelty", "clusters", "new_clusters", "within_redundancy", "redundancy",
            "categories", "active", "active_new_clusters", "unique_objectives", "new_objectives",
            "review_slots", "shortfall", "active_shortfall", "reviewed", "proposed")


def validate(plan, pool):
    fields(plan, "schema dataset_version run_id source_digest budgets seeds")
    check(plan["schema"] == "selection.experiment/v1" and
          plan["dataset_version"] == pool["dataset_version"] and plan["source_digest"] == digest(pool),
          "experiment pool mismatch")
    token(plan["run_id"])
    for k in ("budgets", "seeds"):
        xs = plan[k]
        check(isinstance(xs, list) and xs and all(type(x) is int and x >= 0 for x in xs)
              and len(set(xs)) == len(xs), "need unique nonnegative integer budgets and seeds")


def labels_for(labels, pool, rows):
    if labels is None:
        return None
    fields(labels, "schema kind source_digest records")
    kind = "synthetic" if pool["kind"] == "synthetic" else "adjudicated"
    check(labels["schema"] == "selection.objectives/v1" and labels["kind"] == kind and
          labels["source_digest"] == digest(pool), "objective labels mismatch")
    check(isinstance(labels["records"], list), "expected objective labels")
    groups = {}
    for row in labels["records"]:
        fields(row, "id objective")
        key = token(row["id"])
        check(key not in groups, "duplicate label")
        groups[key] = token(row["objective"])
    check(set(groups) == {r["id"] for r in rows}, "need complete labels including references")
    return groups


def diverse_order(rows, limit):
    # Rows already have a seed-dependent order, used for the first choice and ties.
    by_id = {r["id"]: r for r in rows}
    closest = dict.fromkeys(by_id, -1.)
    chosen = []
    while closest and len(chosen) < limit:
        key = min(closest, key=closest.get)
        chosen.append(key)
        del closest[key]
        for other in closest:
            sim = cosine(by_id[key]["seed"], by_id[other]["seed"])
            closest[other] = max(closest[other], sim)
    return chosen


def rankings(rows, priorities, seed, limit):
    order = sorted(rows, key=lambda r: (digest([seed, r["id"]]), r["id"]))
    ids = [r["id"] for r in order]
    by_category = defaultdict(deque)
    for row in order:
        by_category[row["l2"]].append(row["id"])
    categories = sorted(by_category, key=lambda c: (digest([seed, c]), c))
    balanced = []
    # Rotate through all nonempty categories, skipping exhausted ones.
    while categories:
        for c in categories:
            balanced.append(by_category[c].popleft())
        categories = [c for c in categories if by_category[c]]
    return {
        "random": ids,
        "latest": [r["id"] for r in sorted(order, key=lambda r: r["published_at"], reverse=True)],
        "balanced": balanced,
        "diversity": diverse_order(order, limit),
        **{name: sorted(ids, key=values.get, reverse=True) for name, values in priorities.items()},
    }


def priorities_for(refs, candidates):
    recent_month = max(r["available_at"][:7] for r in refs)
    recent = [r for r in refs if r["available_at"][:7] == recent_month]
    result = {}
    for name, base, space in (("novelty", refs, "joint"), ("seed_only", refs, "seed"),
                              ("recent_base", recent, "joint")):
        result[name] = {r["id"]: round(1 - nearest(r, base, space)[0], 12) for r in candidates}
    return result


def measure(keys, by_id, prior, novelty, groups, old_groups, reviewed, proposed):
    selected = [by_id[k] for k in keys]
    n = len(selected)
    _, alone = cluster(selected)
    _, together = cluster(selected, prior)
    active = [r for r in selected if route(novelty[r["id"]]) == "active"]
    _, active_union = cluster(active, prior)
    new = len(together) - len(prior)
    unique = {groups[k] for k in keys} if groups is not None else None
    return {
        "review_slots": n, "categories": len({r["l2"] for r in selected}),
        "mean_novelty": fmean(novelty[k] for k in keys) if n else None,
        "clusters": len(alone), "new_clusters": new,
        "within_redundancy": (n - len(alone)) / n if n else None,
        "redundancy": (n - new) / n if n else None,
        "active": len(active), "active_new_clusters": len(active_union) - len(prior),
        "unique_objectives": len(unique) if unique is not None else None,
        "new_objectives": len(unique - old_groups) if unique is not None else None,
        "reviewed": len(reviewed.intersection(keys)) if reviewed is not None else None,
        "proposed": len(proposed.intersection(keys)) if proposed is not None else None,
    }


def diagnostics(refs, candidates, groups, novelty):
    """Audit the actual leader partition separately from the pair cutoff experiment."""
    if groups is None:
        return None
    leaders, _ = cluster(refs + candidates)
    old_ids = [r["id"] for r in refs]
    new_ids = [r["id"] for r in candidates]
    old_groups = {groups[k] for k in old_ids}

    def matches(key, cross):
        counts = Counter(map(key, new_ids))
        if cross:
            return sum(counts[key(k)] for k in old_ids)
        return sum(n * (n - 1) // 2 for n in counts.values())

    def pairs(cross):
        tp = matches(lambda k: (leaders[k], groups[k]), cross)
        return {
            "pairs": matches(lambda k: None, cross),
            "true_merges": tp,
            "false_merges": matches(leaders.get, cross) - tp,
            "missed_merges": matches(groups.get, cross) - tp,
        }

    active = [k for k in new_ids if route(novelty[k]) == "active"]
    return {
        "within_batch": pairs(False), "against_base": pairs(True),
        "active": len(active), "active_with_old_objective": sum(groups[k] in old_groups for k in active),
        "non_active": len(new_ids) - len(active),
        "non_active_with_new_objective": sum(
            groups[k] not in old_groups and route(novelty[k]) != "active" for k in new_ids
        ),
    }


def summarize(runs, plan):
    out = []
    for budget in plan["budgets"]:
        block = [row for row in runs if row["budget"] == budget]
        baseline = {row["seed"]: row for row in block if row["policy"] == "random"}
        for policy in POLICIES:
            rows = [r for r in block if r["policy"] == policy]
            means, deltas = {}, {}
            for name in MEASURES:
                values = [row[name] for row in rows]
                if None in values:
                    means[name] = deltas[name] = None
                else:
                    means[name] = fmean(values)
                    deltas[name] = fmean(r[name] - baseline[r["seed"]][name] for r in rows)
            out.append({"budget": budget, "policy": policy, "seeds": len(rows), "mean": means,
                        "mean_delta_vs_random": deltas})
    return out


def compare(plan, pool, receipts, labels=None, reviews=None):
    validate(plan, pool)
    refs, candidates, failed = prepare(pool, receipts)
    by_id = {r["id"]: r for r in candidates}
    _, prior = cluster(refs)
    priorities = priorities_for(refs, candidates)
    queues = {s: rankings(candidates, priorities, s, max(plan["budgets"])) for s in plan["seeds"]}

    # Only now inspect independent objective labels and already recorded review decisions.
    groups = labels_for(labels, pool, refs + candidates)
    old_groups = {groups[r["id"]] for r in refs} if groups is not None else None
    reviewed = proposed = None
    if reviews is not None:
        handoff = manifest(score(pool, receipts), reviews)
        reviewed = {r["id"] for r in reviews["records"]}
        proposed = {r["id"] for r in handoff["records"]}

    runs, cache = [], {}
    for seed, queues_for_seed in queues.items():
        for budget in plan["budgets"]:
            for policy in POLICIES:
                keys = queues_for_seed[policy][:budget]
                subset = tuple(sorted(keys))
                if subset not in cache:
                    cache[subset] = measure(subset, by_id, prior, priorities["novelty"],
                                            groups, old_groups, reviewed, proposed)
                stats = cache[subset]
                runs.append({
                    "seed": seed, "budget": budget, "policy": policy, "ids": keys,
                    "exhausted": len(keys) == len(candidates), "shortfall": budget - len(keys),
                    "active_shortfall": budget - stats["active"], **stats,
                })
    return {
        "schema": "selection.comparison/v1", "dataset_version": plan["dataset_version"],
        "kind": pool["kind"], "run_id": plan["run_id"], "source_digest": plan["source_digest"],
        "plan": plan, "base_version": pool["base_version"], "eligible": len(candidates),
        "excluded": len(failed), "eligible_digest": digest(sorted(by_id)),
        "label_digest": digest(labels) if labels is not None else None,
        "review_digest": digest(reviews) if reviews is not None else None,
        "pool_diagnostics": diagnostics(refs, candidates, groups, priorities["novelty"]),
        "summary": summarize(runs, plan), "records": runs,
    }


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("plan")
    cli.add_argument("pool")
    cli.add_argument("--docs", action="append", required=True)
    cli.add_argument("--labels")
    cli.add_argument("--reviews")
    cli.add_argument("--out", required=True)
    args = cli.parse_args()
    try:
        result = compare(read(args.plan), read(args.pool), [read(p) for p in args.docs],
                         read(args.labels) if args.labels else None,
                         read(args.reviews) if args.reviews else None)
        save(args.out, result)
    except (ValueError, OSError) as exc:
        cli.error(str(exc))


if __name__ == "__main__":
    main()

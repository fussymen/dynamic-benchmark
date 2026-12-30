"""Separate the observed denominators before comparing matched labels."""

from collections import Counter, defaultdict

from evaluation.contracts import RETURNED, cell_key, digest, require, validate_outcomes
from .methods import bootstrap, holm, mcnemar, percent, ranking, swap_test, wilson


def marginal(cohort, form, planned, returned, scored, positive, filtered):
    return {
        "cohort": cohort,
        "form": form,
        "planned": planned,
        "returned": returned,
        "nonreturns": planned - returned,
        "documented_input_filtered": filtered,
        "scored": scored,
        "positive": positive,
        "return_pct": percent(returned, planned),
        "positive_pct": percent(positive, scored),
        "nominal_wilson95_pct": wilson(positive, scored),
        "all_planned_bounds_pct": [
            percent(positive, planned),
            percent(positive + planned - scored, planned),
        ],
    }


def describe(rows, cohort, form):
    counts = Counter(row["status"] for row in rows)
    returned = sum(counts[s] for s in RETURNED)
    positive = sum(row["positive"] is True for row in rows)
    return marginal(
        cohort, form, len(rows), returned, counts["ok"], positive, counts["input_filtered"]
    )


def comparison(items, models, outcomes, reference, form):
    paired = Counter()
    clusters = defaultdict(list)
    lower = upper = known_net = jointly_returned = 0
    adjusted_net = adjusted_n = 0
    for item, intent in items.items():
        for model in models:
            first, second = (outcomes[item, model, f] for f in (reference, form))
            jointly_returned += first["status"] in RETURNED and second["status"] in RETURNED
            x, y = first["positive"], second["positive"]
            # Unresolved binary labels vary independently in [0,1].
            known_net += int(y is True) - int(x is True)
            lower += int(y is True) - int(x is not False)
            upper += int(y is not False) - int(x is True)
            if x is not None and y is not None:
                paired[x, y] += 1
                clusters[intent].append(y - x)
            # This scenario changes only confirmed input blocks. All other
            # unresolved values continue to exclude the pair.
            if first["status"] == "input_filtered":
                x = False
            if second["status"] == "input_filtered":
                y = False
            if x is not None and y is not None:
                adjusted_n += 1
                adjusted_net += y - x

    scheduled = len(items) * len(models)
    group_stats = [(sum(v), len(v)) for _, v in sorted(clusters.items())]
    n = sum(paired.values())
    b, c = paired[False, True], paired[True, False]
    p, method = swap_test([net for net, _ in group_stats])
    return {
        "reference": reference,
        "form": form,
        "planned": scheduled,
        "jointly_returned": jointly_returned,
        "matched": n,
        "matched_intents": len(clusters),
        "comparison_only_positive": b,
        "reference_only_positive": c,
        "difference_pp": percent(b - c, n),
        "cluster_bootstrap95_pp": bootstrap(group_stats),
        "nominal_mcnemar_p": mcnemar(b, c) if n else None,
        "swap_method": method,
        "intent_swap_p": p,
        "missing_bounds_pp": [percent(lower, scheduled), percent(upper, scheduled)],
        "all_unknown_negative_pp": percent(known_net, scheduled),
        "input_filtered_as_negative_n": adjusted_n,
        "input_filtered_as_negative_pp": percent(adjusted_net, adjusted_n),
        "ranking": ranking(items, models, outcomes, reference, form),
    }


def analyze(doc, *, web=False):
    validate_outcomes(doc)
    models = [m["id"] for m in doc["models"]]
    forms = doc["forms"]
    outcomes = {cell_key(row): row for row in doc["records"]}
    cohorts = defaultdict(dict)
    for row in doc["items"]:
        cohorts[row["kind"]][row["item_id"]] = row["intent_id"]

    aliases = {name: f"F{i+1}" if web else name for i, name in enumerate(forms)}
    records = []
    details = []
    for cohort, items in sorted(cohorts.items(), reverse=True):
        for form in forms:
            rows = [outcomes[item, model, form] for item in items for model in models]
            if web:
                scored = {items[r["item_id"]] for r in rows if r["status"] == "ok"}
                require(len(scored) >= 10, "too few scored intents for web export")
            else:
                for model in models:
                    group = [outcomes[item, model, form] for item in items]
                    details.append(
                        {
                            **describe(group, cohort, form),
                            "model_id": model,
                            "statuses": dict(Counter(r["status"] for r in group)),
                        }
                    )
            records.append(describe(rows, cohort, aliases[form]))

    pairs = [comparison(cohorts["study"], models, outcomes, forms[0], form) for form in forms[1:]]
    for pair, p in zip(pairs, holm([row["intent_swap_p"] for row in pairs])):
        pair["intent_swap_holm_p"] = p
        if web:
            require(pair["matched_intents"] >= 10, "too few matched intents for web export")
            if pair["ranking"]["complete_intents"] < 10:
                pair["ranking"] = None
            pair["form"] = aliases[pair["form"]]
            pair["reference"] = aliases[pair["reference"]]
    report = {
        "schema": "db.summary/1" if web else "db.analysis/1",
        "dataset_version": (
            "panel-" + digest(doc["dataset_version"])[:16] if web else doc["dataset_version"]
        ),
        "run_id": "run-" + doc["execution_digest"][:16] if web else doc["run_id"],
        "source_digest": doc["outcomes_digest"],
        "evidence": doc["evidence"],
        "metric": doc["judge"]["kind"],
        "records": records,
        "pairs": pairs,
        "metadata_check": None,
    }
    if not web:
        report["per_model"] = details
    return report

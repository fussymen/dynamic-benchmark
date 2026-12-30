"""Cross-month intent coverage, frozen-release novelty and human handoff."""

import argparse
import math
import re
import unicodedata
from collections import Counter

from .common import check, digest, fields, read, save, sha, stamp, token
from .doc import request_url

COVERAGE = 0.85
DUPLICATE, NEW = 0.05, 0.15
SPACES = ("seed", "joint")


def intent_key(text):
    """For trusted local preprocessing only. The pool contains no raw text."""
    normalized = " ".join(unicodedata.normalize("NFKC", text).casefold().split())
    check(normalized, "empty normalized intent")
    return sha(normalized.encode())


def fingerprint(value):
    check(isinstance(value, str) and re.fullmatch("[0-9a-f]{64}", value), "bad fingerprint")
    return value


def unit(values):
    check(isinstance(values, list) and values and
          all(type(x) in (int, float) and abs(x) <= 1e100 for x in values), "invalid vector")
    norm = math.hypot(*values)
    check(norm > 0, "zero vector")
    return tuple(x / norm for x in values)


def cosine(a, b):
    score = math.fsum(x * y for x, y in zip(a, b, strict=True))
    return round(max(-1., min(1., score)), 12)


def nearest(item, others, space):
    # Deterministic ties, including those at the two routing cutoffs.
    return max(((cosine(item[space], other[space]), other["id"]) for other in others),
               default=(None, None))


def route(novelty):
    if novelty < DUPLICATE:
        return "reject"
    if novelty < NEW:
        return "refresh"
    return "active"


def cluster(rows, leaders=()):
    """Closest fixed leader. Appending points cannot bridge two old clusters."""
    leaders = list(leaders)
    assignments = {}
    for row in sorted(rows, key=lambda r: (r["available_at"], r["id"])):
        score, leader = nearest(row, leaders, "seed")
        if score is None or score < COVERAGE:
            leaders.append(row)
            leader = row["id"]
        assignments[row["id"]] = leader
    return assignments, leaders


def documents(pool, receipts):
    """Bind a reviewed pool to the exact receipts available at mapping time."""
    docs = {}
    for receipt in receipts:
        fields(receipt, "schema dataset_version run_id source_digest kind request_url plan "
               "retrieved_at response_digest returned cap_reached excluded records")
        plan = receipt["plan"]
        check(receipt["schema"] == "selection.doc-receipt/v1" and
              receipt["request_url"] == request_url(plan) and
              receipt["dataset_version"] == plan["dataset_version"] == pool["dataset_version"] and
              receipt["run_id"] == plan["run_id"], "DOC provenance mismatch")
        expected = ("synthetic",) if pool["kind"] == "synthetic" else ("archive", "live")
        check(receipt["kind"] in expected, "mixed synthetic and observed data")
        retrieved = stamp(receipt["retrieved_at"])
        check(stamp(plan["end"]) <= retrieved, "incomplete receipt")
        receipt_id = digest(receipt)
        check(isinstance(receipt["records"], list), "invalid DOC records")
        for row in receipt["records"]:
            fields(row, "source_id seen_at title_digest")
            fingerprint(row["title_digest"])
            seen = stamp(row["seen_at"])
            check(stamp(plan["start"]) <= seen < stamp(plan["end"]), "invalid observation")
            key = (receipt_id, fingerprint(row["source_id"]))
            check(key not in docs, "duplicate receipt entry")
            docs[key] = (seen, retrieved)
    return docs


def prepare(pool, receipts):
    fields(pool, "schema kind dataset_version base_version run_id month taxonomy "
           "seed_encoder joint_encoder encoder_frozen_at references records")
    check(pool["schema"] == "selection.pool/v1" and pool["kind"] in ("synthetic", "reviewed"),
          "unsupported pool")
    for name in ("dataset_version", "base_version", "run_id", "seed_encoder", "joint_encoder"):
        token(pool[name])
    check(pool["base_version"] != pool["dataset_version"], "base cannot be target")
    month = pool["month"]
    check(isinstance(month, str) and re.fullmatch("[0-9]{4}-[0-9]{2}", month), "invalid month")
    start = stamp(month + "-01T00:00:00Z")
    check(stamp(pool["encoder_frozen_at"]) < start, "encoder frozen too late")
    taxonomy = pool["taxonomy"]
    check(isinstance(taxonomy, dict) and taxonomy, "empty taxonomy")
    for l2, l1 in taxonomy.items():
        token(l1)
        token(l2)
    docs = documents(pool, receipts)
    check(isinstance(pool["references"], list) and pool["references"], "need a frozen release")
    check(isinstance(pool["records"], list), "expected candidates")
    reference, candidates, failed = [], [], []
    ids, dimensions = set(), {}
    base_fields = "id source_id available_at intent_key seed joint"
    for role, target in (("references", reference), ("records", candidates)):
        for row in pool[role]:
            fields(row, base_fields if role == "references" else
                   base_fields + " receipt_digest published_at mapped_at l1 l2 screen")
            key = token(row["id"])
            check(key not in ids, "repeated record ID")
            ids.add(key)
            source = fingerprint(row["source_id"])
            available = stamp(row["available_at"])
            if role == "references":
                check(available < start, "future reference")
            else:
                check(row["available_at"][:7] == month, "candidate outside availability month")
                doc_key = (fingerprint(row["receipt_digest"]), source)
                check(doc_key in docs, "missing DOC source")
                seen, retrieved = docs[doc_key]
                check(stamp(row["published_at"]) <= seen <= retrieved <=
                      stamp(row["mapped_at"]) <= available, "invalid source chronology")
                status = row["screen"]
                check(status in ("valid", "pending", "wrapped", "mismatch", "invalid"),
                      "unknown screening state")
                if status != "valid" or taxonomy.get(token(row["l2"])) != token(row["l1"]):
                    failed.append({"id": key, "route": "invalid",
                                   "reason": "mismatch" if status == "valid" else status})
                    continue
            fingerprint(row["intent_key"])
            vectors = {s: unit(row[s]) for s in SPACES}
            for s, v in vectors.items():
                check(len(v) == dimensions.setdefault(s, len(v)), "dimension mismatch")
            target.append({**row, **vectors})
    return reference, sorted(candidates, key=lambda r: (r["available_at"], r["id"])), failed


def score(pool, receipts):
    reference, candidates, failed = prepare(pool, receipts)
    _, prior = cluster(reference)
    assigned, leaders = cluster(candidates, prior)
    sources = {r["source_id"] for r in reference}
    exact = {r["intent_key"] for r in reference}
    seen, seen_keys = set(), set()
    records = []
    for item in candidates:
        similarity, neighbor = nearest(item, reference, "joint")
        novelty = round(1 - similarity, 12)
        source, key = item["source_id"], item["intent_key"]
        records.append({
            "id": item["id"], "leader": assigned[item["id"]], "neighbor": neighbor,
            "novelty": novelty, "route": route(novelty),
            "source_in_base": source in sources, "source_in_batch": source in seen,
            "exact_in_base": key in exact, "exact_in_batch": key in seen_keys,
            "published_earlier": item["published_at"][:7] < pool["month"],
        })
        seen.add(source)
        seen_keys.add(key)
    records.extend(sorted(failed, key=lambda r: r["id"]))
    return {
        "schema": "selection.audit/v1", "dataset_version": pool["dataset_version"],
        "run_id": pool["run_id"], "base_version": pool["base_version"], "month": pool["month"],
        "kind": pool["kind"], "source_digest": digest(pool),
        "seed_encoder": pool["seed_encoder"], "joint_encoder": pool["joint_encoder"],
        "cutoffs": {"seed_cosine": COVERAGE, "duplicate_distance": DUPLICATE, "new_distance": NEW},
        "summary": {
            "received": len(records), "scored": len(candidates), "base_size": len(reference),
            "distinct_sources": len(seen), "distinct_strings": len(seen_keys),
            "new_strings": len(seen_keys - exact), "base_clusters": len(prior),
            "new_clusters": len(leaders) - len(prior),
            "routes": dict(Counter(r["route"] for r in records)),
        }, "records": records,
    }


def manifest(audit, reviews):
    """Accept explicit decisions only. No change to routes or to a real release."""
    fields(reviews, "schema audit_digest reviewer records")
    check(reviews["schema"] == "selection.review/v1" and
          reviews["audit_digest"] == digest(audit), "review does not match audit")
    token(reviews["reviewer"])
    rows = {r["id"]: r for r in audit["records"]}
    check(isinstance(reviews["records"], list), "expected review list")
    seen, accepted = set(), []
    for decision in reviews["records"]:
        fields(decision, "id decision reason")
        key = token(decision["id"])
        check(key in rows and key not in seen, "unknown or repeated decision")
        seen.add(key)
        token(decision["reason"])
        check(decision["decision"] in ("propose", "hold", "exclude"), "unknown decision")
        if decision["decision"] == "propose":
            row = rows[key]
            check(row["route"] == "active" and not row["exact_in_base"] and
                  not row["exact_in_batch"], "requires new screening or exact-match review")
            check(row["leader"] == key or decision["reason"] == "distinct-after-review",
                  "explicitly resolve the semantic overlap first")
            accepted.append({"id": key, "leader": row["leader"], "novelty": row["novelty"]})
    return {
        "schema": "selection.candidates/v1", "dataset_version": audit["dataset_version"],
        "run_id": audit["run_id"], "base_version": audit["base_version"], "kind": audit["kind"],
        "source_digest": audit["source_digest"], "audit_digest": digest(audit),
        "review_digest": digest(reviews), "status": "proposed",
        "summary": {**audit["summary"], "reviewed": len(seen), "unreviewed": len(rows) - len(seen),
                    "proposed": len(accepted)},
        "records": sorted(accepted, key=lambda r: r["id"]),
    }


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("pool")
    cli.add_argument("--docs", required=True, action="append")
    cli.add_argument("--reviews", help="supply to write a proposed manifest instead of an audit")
    cli.add_argument("--out", required=True)
    args = cli.parse_args()
    try:
        audit = score(read(args.pool), [read(path) for path in args.docs])
        save(args.out, manifest(audit, read(args.reviews)) if args.reviews else audit)
    except (OSError, ValueError) as exc:
        cli.error(str(exc))


if __name__ == "__main__":
    main()

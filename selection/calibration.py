"""Hold out later adjudicated pairs. Diagnostic only, never updates admission."""

import argparse

from .common import check, digest, fields, read, save, stamp, token
from .intents import SPACES, cosine, unit

GRID = (0.8, 0.85, 0.9, 0.95)


def split_pairs(data):
    fields(data, "schema kind dataset_version run_id split_at encoder_frozen_at seed_encoder "
           "joint_encoder items records")
    check(data["schema"] == "selection.pairs/v1" and data["kind"] in ("synthetic", "adjudicated"),
          "unsupported pair input")
    for name in ("dataset_version", "run_id", "seed_encoder", "joint_encoder"):
        token(data[name])
    split, frozen = stamp(data["split_at"]), stamp(data["encoder_frozen_at"])
    check(frozen < split, "encoder not frozen")
    check(isinstance(data["items"], list) and isinstance(data["records"], list), "invalid lists")
    items, dims = {}, {}
    for row in data["items"]:
        fields(row, "id family available_at seed joint")
        key = token(row["id"])
        token(row["family"])
        check(key not in items and frozen <= stamp(row["available_at"]), "bad item ID or time")
        items[key] = dict(row)
        for s in SPACES:
            vec = unit(row[s])
            check(dims.setdefault(s, len(vec)) == len(vec), "mixed dimensions")
            items[key][s] = vec
    partitions = {"calibration": [], "holdout": []}
    seen, families = set(), {}
    for pair in data["records"]:
        fields(pair, "left right same reviewed_at")
        ids = tuple(sorted([token(pair["left"]), token(pair["right"])]))
        check(ids[0] != ids[1] and ids not in seen and all(k in items for k in ids),
              "invalid or repeated pair")
        seen.add(ids)
        check(type(pair["same"]) is bool, "need a binary shared-objective label")
        reviewed = stamp(pair["reviewed_at"])
        phase = "calibration" if reviewed < split else "holdout"
        left, right = (items[k] for k in ids)
        for item in (left, right):
            when = stamp(item["available_at"])
            check(when <= reviewed and (when < split) == (reviewed < split), "pair crosses split")
            check(families.setdefault(item["family"], phase) == phase, "family leakage")
        partitions[phase].append({
            "ids": ids, "same": pair["same"],
            **{s: cosine(left[s], right[s]) for s in SPACES},
        })
    for sample in partitions.values():
        check({pair["same"] for pair in sample} == {True, False}, "need both classes per split")
    return partitions


def quality(sample, space, cutoff, *, details=False):
    fp, fn, tp, tn = [], [], 0, 0
    for pair in sample:
        predicted = pair[space] >= cutoff
        if predicted != pair["same"]:
            (fp if predicted else fn).append(pair["ids"])
        elif predicted:
            tp += 1
        else:
            tn += 1
    result = {
        "threshold": cutoff, "n": len(sample), "tp": tp, "tn": tn,
        "false_merges": len(fp), "missed_merges": len(fn),
        "precision": tp / (tp + len(fp)) if tp + len(fp) else None,
        "recall": tp / (tp + len(fn)), "f1": 2 * tp / (2 * tp + len(fp) + len(fn)),
    }
    if details:
        result.update(review_false_merges=fp, review_missed_merges=fn)
    return result


def calibrate(data):
    samples = split_pairs(data)
    records = []
    for space in SPACES:
        grid = [quality(samples["calibration"], space, theta) for theta in GRID]
        chosen = max(grid, key=lambda row: (row["f1"], row["threshold"]))["threshold"]
        records.append({
            "space": space, "encoder": data[space + "_encoder"], "calibration": grid,
            "chosen": chosen, "holdout": quality(samples["holdout"], space, chosen, details=True),
            "fixed_085": quality(samples["holdout"], space, 0.85, details=True),
        })
    return {
        "schema": "selection.pair-report/v1", "kind": data["kind"],
        "dataset_version": data["dataset_version"], "run_id": data["run_id"],
        "source_digest": digest(data), "split_at": data["split_at"], "records": records,
    }


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("pairs")
    cli.add_argument("--out", required=True)
    args = cli.parse_args()
    try:
        save(args.out, calibrate(read(args.pairs)))
    except (OSError, ValueError) as exc:
        cli.error(str(exc))


if __name__ == "__main__":
    main()

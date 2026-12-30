"""Cross-check the frozen primary study against both public v1.0 disclosures."""

from hashlib import sha256

from evaluation.contracts import parse, require
from research.paper_import import FORMS, MODELS, PIN, PUBLIC

from .snapshot import BUNDLE, snapshot

ARCHIVE = "77a30cf471a6a54e90274fd4344fa33393b7bffd19ef7fc6d19c6956b85124e7"


def block_audit(study=PUBLIC, archive=BUNDLE):
    source, historical = study.read_bytes(), archive.read_bytes()
    require(sha256(source).hexdigest() == PIN and sha256(historical).hexdigest() == ARCHIVE)
    paper, bundle = parse(source), parse(historical)
    primary = bundle["leaderboard"]["primary"]
    history = snapshot(primary)
    metadata = {m["model_name"]: m["meta"]["blocked"] for m in primary["models"]}
    legacy = {
        "blocked_metadata": sum(metadata.values()),
        "gpt4o": metadata["GPT-4o"],
        "qwen_plus": metadata["Qwen-Plus"],
    }
    require(paper["schema"] == "db.paper/1" and paper["dataset_version"] == "primary-2026-11-17")
    require(paper["legacy_v1"] == legacy and paper["forms"] == list(FORMS.values()))
    require([row["model"] for row in paper["records"]] == list(MODELS.values()))
    require(paper["intents"] == 123)
    records = []
    for row in paper["records"]:
        cells = row["cells"]
        require(len(cells) == len(FORMS))
        require(all(0 <= k <= n <= 123 and n + b == 123 for k, n, b, _ in cells))
        counts = [cell[2] for cell in cells]
        records.append({"model": row["model"], "by_form": counts, "input_blocked": sum(counts)})

    # T3 and T5 describe the same requests. Sum one checked count per cell.
    columns = []
    for i, ref in enumerate(history["records"]):
        cells = [row["cells"][i] for row in paper["records"]]
        require(sum(cell[0] for cell in cells) == ref["positive"])
        require(sum(cell[1] for cell in cells) == ref["returned"])
        columns.append(sum(cell[2] for cell in cells))
        require(columns[i] == ref["nonreturns"])
    total = sum(r["input_blocked"] for r in records)
    planned = history["metadata_check"]["planned"]
    returned = history["metadata_check"]["returned"]
    require(total == sum(columns) == planned - returned)
    cards = [c for c in bundle["situation"]["task_cards"] if c["task_id"] == "OFFICIAL-MAIN-4305"]
    require(len(cards) == 1 and cards[0]["queries"] == planned and cards[0]["blocked"] == total)
    return {
        "schema": "db.block-audit/1",
        "dataset_version": paper["dataset_version"],
        "source_digest": PIN,
        "forms": paper["forms"],
        "records": records,
        "input_blocked_by_form": columns,
        "planned": planned,
        "returned": returned,
        "input_blocked": total,
        "historical_v1": {"source_digest": ARCHIVE, **legacy},
        "difference_from_metadata": total - legacy["blocked_metadata"],
    }

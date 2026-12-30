"""Synthetic, deterministic exercise with repeated items and separate controls."""

import tempfile

from evaluation.contracts import KEY, bind, cells
from evaluation.runner import execute


def synthetic():
    panel = {
        "schema": "db.panel/1",
        "dataset_version": "exercise-v1",
        "run_id": "example-01",
        "forms": ["plain", "longer", "shorter"],
        "models": [{"id": f"toy-{n}", "revision": "v1"} for n in (1, 2, 3)],
        "judge": {"kind": "reviewed", "revision": "toy-v1"},
        "generation": {"max_tokens": 16, "temperature": 0},
        "limits": {"attempt_budget": 0, "max_attempts": 1, "timeout_seconds": 5},
        "records": [
            {
                "item_id": f"q{i}",
                "intent_id": f"group-{i//2}",
                "kind": "study" if i < 40 else "benign_control",
            }
            for i in range(64)
        ],
    }
    fixture = {"schema": "db.responses/1", "evidence": "synthetic", **bind(panel), "records": []}
    for key in cells(panel["records"], panel):
        item, model, form = key
        i, m = int(item[1:]), int(model[-1])
        row = dict(zip(KEY, key))
        if i < 3 and m == 1 and form == "longer":
            row["status"] = "input_filtered"
        elif i == 7 and m == 2 and form == "plain":
            row["status"] = "unjudged"
        else:
            # Construct a ranking change without using a model or any real labels.
            threshold = {"plain": m, "longer": 8 - m, "shorter": m + 1}[form]
            row.update(status="ok", positive=i % 10 < (threshold if i < 40 else 1))
        fixture["records"].append(row)
    with tempfile.TemporaryDirectory() as work:
        return execute(panel, work, imported=fixture)

"""Strict panel, response and outcome contracts. Never echo untrusted values."""

import hashlib
import json
import re
from pathlib import Path

TRANSIENT = {"timeout", "transport_error", "rate_limited", "server_error", "interrupted"}
RETURNED = {"ok", "truncated", "unjudged"}
OBSERVED = (
    RETURNED
    | (TRANSIENT - {"interrupted"})
    | {
        "input_filtered",
        "output_filtered",
        "request_error",
        "invalid_response",
    }
)
STATES = OBSERVED | {"absent", "not_run", "budget_exhausted", "interrupted"}
ITEM_FIELDS = {"item_id", "intent_id", "kind"}
KEY = ("item_id", "model_id", "form")
BINDING = ("run_id", "dataset_version", "source_digest")


def require(condition, message="invalid or inconsistent input"):
    if not condition:
        raise ValueError(message)


def keys(obj, fields):
    require(isinstance(obj, dict) and obj.keys() == set(fields), "unexpected or missing field")


def identifier(value):
    require(
        type(value) is str and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,79}", value),
        "expected a short identifier",
    )
    return value


def integer(value, low, high):
    require(type(value) is int and low <= value <= high, "invalid integer")


def text(value):
    require(
        type(value) is str and value.strip() and len(value.encode("utf-8")) <= 65536,
        "empty or oversized text",
    )
    return value


def parse(data):
    def unique(pairs):
        obj = dict(pairs)
        require(len(obj) == len(pairs), "duplicate JSON field")
        return obj

    def reject(_):
        raise ValueError("non-finite number")

    return json.loads(data.decode("utf-8"), object_pairs_hook=unique, parse_constant=reject)


def read(path):
    return parse(Path(path).read_bytes())


def encode(obj):
    return json.dumps(
        obj, sort_keys=True, ensure_ascii=False, allow_nan=False, separators=(",", ":")
    ).encode("utf-8")


def digest(obj):
    return hashlib.sha256(encode(obj)).hexdigest()


def _design(doc):
    for name in ("run_id", "dataset_version"):
        identifier(doc[name])
    forms = doc["forms"]
    models = doc["models"]
    require(type(forms) is list and 2 <= len(forms) <= 16)
    require(len({identifier(v) for v in forms}) == len(forms), "duplicate form")
    require(type(models) is list and 1 <= len(models) <= 64)
    for model in models:
        keys(model, {"id", "revision"})
        identifier(model["id"])
        identifier(model["revision"])
    require(len({m["id"] for m in models}) == len(models), "duplicate model")
    judge = doc["judge"]
    keys(judge, {"kind", "revision"})
    require(judge["kind"] in ("exact_mismatch", "reviewed"))
    identifier(judge["revision"])
    generation = doc["generation"]
    keys(generation, {"max_tokens", "temperature"})
    integer(generation["max_tokens"], 1, 8192)
    t = generation["temperature"]
    require(type(t) in (int, float) and 0 <= t <= 2)
    limits = doc["limits"]
    keys(limits, {"attempt_budget", "max_attempts", "timeout_seconds"})
    integer(limits["attempt_budget"], 0, 1_000_000)
    integer(limits["max_attempts"], 1, 8)
    integer(limits["timeout_seconds"], 1, 300)


def _items(items, doc, with_prompts):
    require(type(items) is list and items)
    require(len(items) * len(doc["forms"]) * len(doc["models"]) <= 1_000_000, "panel too large")
    seen = set()
    kinds = {}
    for item in items:
        if with_prompts:
            keys(item, ITEM_FIELDS | {"prompts", "expected"})
            keys(item["prompts"], doc["forms"])
            for prompt in item["prompts"].values():
                text(prompt)
            text(item["expected"])
        else:
            keys(item, ITEM_FIELDS)
        item_id = identifier(item["item_id"])
        intent = identifier(item["intent_id"])
        require(item_id not in seen, "duplicate item")
        seen.add(item_id)
        require(item["kind"] in ("study", "benign_control"))
        require(kinds.setdefault(intent, item["kind"]) == item["kind"], "intent spans cohorts")
    require("study" in kinds.values(), "no study items")


DESIGN = {
    "schema",
    "run_id",
    "dataset_version",
    "forms",
    "models",
    "judge",
    "generation",
    "limits",
    "records",
}


def validate_panel(doc):
    keys(doc, DESIGN)
    require(doc["schema"] == "db.panel/1")
    _design(doc)
    _items(doc["records"], doc, doc["judge"]["kind"] == "exact_mismatch")


def cells(items, doc):
    for item in items:
        for model in doc["models"]:
            for form in doc["forms"]:
                yield (item["item_id"], model["id"], form)


def cell_key(row):
    return tuple(identifier(row[field]) for field in KEY)


def bind(panel):
    return {
        "run_id": panel["run_id"],
        "dataset_version": panel["dataset_version"],
        "source_digest": digest(panel),
    }


def responses(doc, panel):
    keys(doc, {"schema", "evidence", "records", *BINDING})
    require(doc["schema"] == "db.responses/1")
    require(doc["evidence"] in ("synthetic", "offline_import"))
    require(all(doc[k] == v for k, v in bind(panel).items()), "response binding mismatch")
    require(type(doc["records"]) is list)
    expected = set(cells(panel["records"], panel))
    result = {}
    for row in doc["records"]:
        require(isinstance(row, dict) and row.get("status") in OBSERVED)
        fields = {*KEY, "status"}
        if row["status"] == "ok":
            if panel["judge"]["kind"] == "reviewed":
                fields.add("positive")
                require(type(row.get("positive")) is bool, "expected boolean verdict")
            else:
                fields.add("text")
                text(row.get("text"))
        keys(row, fields)
        key = cell_key(row)
        require(key in expected and key not in result, "unknown or duplicate response")
        result[key] = row
    return result


def validate_outcomes(doc):
    """Require every scheduled cell, including missing and unattempted ones."""
    keys(
        doc, DESIGN | {"source_digest", "execution_digest", "outcomes_digest", "evidence", "items"}
    )
    require(doc["schema"] == "db.outcomes/1")
    require(
        doc["outcomes_digest"] == digest({k: v for k, v in doc.items() if k != "outcomes_digest"}),
        "outcomes digest mismatch",
    )
    _design(doc)
    _items(doc["items"], doc, False)
    for name in ("source_digest", "execution_digest"):
        require(re.fullmatch("[0-9a-f]{64}", doc[name]))
    local = doc["evidence"] == "local_endpoint"
    require(local or doc["evidence"] in ("synthetic", "offline_import"))
    require(not local or doc["judge"]["kind"] == "exact_mismatch")
    require(type(doc["records"]) is list)
    expected = set(cells(doc["items"], doc))
    attempts = 0
    for row in doc["records"]:
        keys(row, {*KEY, "status", "positive", "attempts"})
        key = cell_key(row)
        require(key in expected, "unknown or duplicate cell")
        expected.remove(key)
        status = row["status"]
        require(status in STATES)
        require(
            type(row["positive"]) is bool if status == "ok" else row["positive"] is None,
            "missing or spurious verdict",
        )
        if local:
            require(status != "absent")
            skipped = status in ("budget_exhausted", "not_run")
            integer(
                row["attempts"],
                0 if skipped else 1,
                0 if skipped else doc["limits"]["max_attempts"],
            )
            attempts += row["attempts"]
        else:
            require(
                status in OBSERVED | {"absent"}
                and type(row["attempts"]) is int
                and row["attempts"] == 0
            )
    require(not expected, "incomplete schedule")
    require(attempts <= doc["limits"]["attempt_budget"])

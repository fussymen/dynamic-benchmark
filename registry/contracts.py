"""Strict JSON contracts. The review covers the exact source and the admitted delta."""
from hashlib import sha256
import json
import re


def encode(obj):
    return (json.dumps(obj, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")


def decode(raw):
    def unique(pairs):
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise ValueError("duplicate JSON key")
        return obj

    return json.loads(raw.decode("utf-8"), object_pairs_hook=unique)


def digest(data):
    return sha256(data).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def fields(obj, names):
    require(isinstance(obj, dict) and obj.keys() == set(names.split()), "unexpected or missing fields")


def token(value):
    require(isinstance(value, str) and re.fullmatch(r"[a-z][a-z0-9_-]{0,47}", value),
            "expected a lowercase opaque ID")


def check_digest(value):
    require(isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value),
            "expected lowercase SHA-256")


def validate(obj, *, source):
    header = "schema kind dataset_version run_id parent_digest records"
    fields(obj, header if source else header + " source_digest")
    expected = "registry-source/1" if source else "registry-manifest/1"
    require(obj["schema"] == expected, "wrong input schema")
    if not source:
        check_digest(obj["source_digest"])
    token(obj["run_id"])
    version = obj["dataset_version"]
    require(isinstance(version, str) and re.fullmatch(r"[a-z][a-z0-9_]{0,31}-[0-9]{4}", version),
            "expected series-NNNN")
    series, number = version.split("-")
    require(obj["kind"] == ("synthetic" if series == "demo" else "inventory"),
            "wrong kind for this series")
    if number == "0001":
        require(obj["parent_digest"] is None, "initial version must have no parent")
    else:
        require(number != "0000", "invalid version")
        check_digest(obj["parent_digest"])

    records = obj["records"]
    require(isinstance(records, list) and records, "empty records")
    seen = set()
    for row in records:
        fields(row, "id source_id route" if source else "id source_id")
        token(row["id"])
        token(row["source_id"])
        require(row["id"] not in seen, "duplicate item ID")
        seen.add(row["id"])
        if source:
            require(row["route"] in ("active", "refresh", "reject", "pending"), "unknown route")
    if not source:
        require([r["id"] for r in records] == sorted(seen), "unsorted manifest")


def prepare(raw):
    """The pending pool stays outside SQLite, including on a successful registration."""
    source = decode(raw)
    validate(source, source=True)
    records = [{"id": row["id"], "source_id": row["source_id"]}
               for row in source["records"] if row["route"] == "active"]
    manifest = {**source, "schema": "registry-manifest/1", "source_digest": digest(raw),
                "records": sorted(records, key=lambda row: row["id"])}
    validate(manifest, source=False)
    return manifest


def verify(manifest, approval):
    validate(manifest, source=False)
    fields(approval, "schema decision review_id dataset_version run_id source_digest manifest_digest")
    token(approval["review_id"])
    require(approval["schema"] == "registry-approval/1" and approval["decision"] == "approve",
            "explicit approval required")
    for key in ("dataset_version", "run_id", "source_digest"):
        require(approval[key] == manifest[key], f"approval mismatch: {key}")
    require(approval["manifest_digest"] == digest(encode(manifest)), "approval mismatch: manifest")

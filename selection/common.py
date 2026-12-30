"""Strict JSON, reproducible fingerprints and UTC times. Python >= 3.10."""

import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path


def check(ok, message):
    if not ok:
        raise ValueError(message)


def fields(obj, names):
    check(isinstance(obj, dict) and obj.keys() == set(names.split()), "unexpected or missing fields")


def token(value):
    check(isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,95}", value),
          "invalid opaque identifier")
    return value


def stamp(value):
    check(isinstance(value, str) and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:]{8}Z", value),
          "expected YYYY-MM-DDTHH:MM:SSZ")
    dt = datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    check(dt.isoformat().replace("+00:00", "Z") == value, "noncanonical UTC")
    return dt


def sha(data):
    return hashlib.sha256(data).hexdigest()


def digest(obj):
    return sha(json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"),
                          allow_nan=False).encode("utf-8"))


def _unique(pairs):
    obj = dict(pairs)
    check(len(obj) == len(pairs), "duplicate JSON key")
    return obj


def parse(data):
    def invalid(_):
        raise ValueError("invalid number")
    return json.loads(data.decode("utf-8"), object_pairs_hook=_unique, parse_constant=invalid)


def read(path):
    return parse(Path(path).read_bytes())


def save(path, obj):
    data = json.dumps(obj, ensure_ascii=False, sort_keys=True, indent=2, allow_nan=False)
    with Path(path).open("x", encoding="utf-8", newline="\n") as f:
        f.write(data + "\n")

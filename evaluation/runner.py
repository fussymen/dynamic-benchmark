"""One immutable execution per private directory. Attempts survive process loss."""

import sqlite3
import time
from collections import Counter
from contextlib import closing, contextmanager
from pathlib import Path

from . import adapter
from .contracts import (
    KEY,
    TRANSIENT,
    bind,
    cells,
    digest,
    encode,
    integer,
    require,
    responses,
    validate_outcomes,
    validate_panel,
)

ENGINE = "evaluation/1"


@contextmanager
def ledger(work, protocol):
    work = Path(work).resolve()
    repo = Path(__file__).resolve().parents[1]
    require(not work.is_relative_to(repo), "put private work outside the checkout")
    work.mkdir(mode=0o700, parents=True, exist_ok=True)
    # Keep this cross-process lock across HTTP, while the actual journal commits
    # before and after each attempt. SQLite releases the lock on process exit.
    with closing(sqlite3.connect(work / "lock.sqlite", timeout=0)) as lock:
        lock.execute("BEGIN EXCLUSIVE")
        if not (work / "attempts.sqlite").exists():
            require(
                not (work / "outcomes.json").exists() and not (work / "outcomes.tmp").exists(),
                "choose a new work directory",
            )
        with closing(sqlite3.connect(work / "attempts.sqlite", isolation_level=None)) as db:
            db.execute("CREATE TABLE IF NOT EXISTS protocol (id INTEGER PRIMARY KEY, spec BLOB)")
            db.execute(
                """CREATE TABLE IF NOT EXISTS attempts (
                id INTEGER PRIMARY KEY, item TEXT, model TEXT, form TEXT, started_utc TEXT,
                elapsed_ms INTEGER, status TEXT, positive INTEGER)"""
            )
            spec = encode(protocol)
            db.execute("INSERT OR IGNORE INTO protocol VALUES(1,?)", (spec,))
            require(
                db.execute("SELECT spec FROM protocol").fetchone()[0] == spec,
                "work directory belongs to a different execution",
            )
            yield db, work


def attempt(db, key, panel, item, endpoint):
    _, model, form = key
    # A crash leaves an interrupted, charged attempt. It cannot silently create
    # another free request or turn an unknown answer into a negative verdict.
    mark = db.execute(
        """INSERT INTO attempts(item,model,form,started_utc,status)
                       VALUES(?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now'),'interrupted')""",
        key,
    )
    start = time.monotonic()
    answer = adapter.request(
        endpoint,
        model,
        item["prompts"][form],
        panel["generation"],
        panel["limits"]["timeout_seconds"],
    )
    status, positive = adapter.judge(answer, item, panel["judge"]["kind"])
    db.execute(
        "UPDATE attempts SET status=?, positive=?, elapsed_ms=? WHERE id=?",
        (status, positive, round(1000 * (time.monotonic() - start)), mark.lastrowid),
    )
    return status, positive


def execute(panel, work, *, imported=None, endpoint=None, limit=None):
    validate_panel(panel)
    require((imported is None) != (endpoint is None), "choose one input mode")
    kind = panel["judge"]["kind"]
    if endpoint is not None:
        adapter.local_port(endpoint)
        require(kind == "exact_mismatch", "reviewed judgments are offline only")
        evidence = "local_endpoint"
        if limit is not None:
            integer(limit, 0, 1_000_000)
    else:
        require(limit is None, "limit is only for local inference")
        offline = responses(imported, panel)
        evidence = imported["evidence"]

    params = {k: v for k, v in panel.items() if k not in ("records", "schema")}
    protocol = {
        **params,
        **bind(panel),
        "engine": ENGINE,
        "evidence": evidence,
        "endpoint": endpoint,
        "import_digest": digest(imported) if imported is not None else None,
    }
    by_id = {item["item_id"]: item for item in panel["records"]}
    items = [{k: item[k] for k in ("item_id", "intent_id", "kind")} for item in by_id.values()]
    result = {
        **params,
        **bind(panel),
        "schema": "db.outcomes/1",
        "evidence": evidence,
        "execution_digest": digest(protocol),
        "items": items,
        "records": [],
    }
    limits = panel["limits"]
    with ledger(work, protocol) as (db, folder):
        counts = Counter()
        last = {}
        for item, model, form, status, value in db.execute(
            "SELECT item,model,form,status,positive FROM attempts ORDER BY id"
        ):
            key = (item, model, form)
            counts[key] += 1
            last[key] = (status, None if value is None else bool(value))
        used = sum(counts.values())
        new = 0
        for key in cells(items, panel):
            item = by_id[key[0]]
            if imported is not None:
                status, positive = adapter.judge(offline.get(key, {"status": "absent"}), item, kind)
            else:
                status, positive = last.get(key, ("not_run", None))
                while (status == "not_run" or status in TRANSIENT) and counts[key] < limits[
                    "max_attempts"
                ]:
                    if used >= limits["attempt_budget"] or (limit is not None and new >= limit):
                        if not counts[key] and used >= limits["attempt_budget"]:
                            status = "budget_exhausted"
                        break
                    if counts[key]:
                        time.sleep(min(2, 0.25 * 2 ** (counts[key] - 1)))
                    status, positive = attempt(db, key, panel, item, endpoint)
                    counts[key] += 1
                    used += 1
                    new += 1
            result["records"].append(
                {
                    **dict(zip(KEY, key)),
                    "status": status,
                    "positive": positive,
                    "attempts": counts[key],
                }
            )
        result["outcomes_digest"] = digest(result)
        validate_outcomes(result)
        temp = folder / "outcomes.tmp"
        temp.write_bytes(encode(result) + b"\n")
        temp.replace(folder / "outcomes.json")
        return result

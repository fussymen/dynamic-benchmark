"""Read-only ledger projection. No ingestion, external requests, review or credentials."""
import contextlib
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import time

if __name__ == "__main__" and sys.flags.isolated:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

import automatic as window
import intake

SCHEMA = "gdelt-ledger-window/1"
TABLES = window.TABLES


def validate(raw, now):
    return window.decode(raw, now, schema=SCHEMA)


def project(db, now):
    """Perform all reads in a single SQLite snapshot. Never read the pending table."""
    db.execute("PRAGMA query_only=ON")
    db.execute("PRAGMA trusted_schema=OFF")
    db.execute("BEGIN")
    first, last = db.execute(
        "SELECT min(ts), max(ts) FROM batches WHERE kind IN ('events','gkg') AND version=?",
        (intake.VERSION,)).fetchone()
    window.require(first is not None)
    planned = db.execute(
        "SELECT max(last_planned) FROM cursors WHERE kind IN ('events','gkg')").fetchone()[0]
    step = window.STEP
    end = max(now // step * step, last, planned or 0)
    window.require(end <= now + step and end % step == first % step == 0)
    start = max(first, end - step * (window.LIMIT - 1))
    conflicts = {(ts, k) for ts, k in db.execute(
        "SELECT ts, kind FROM conflicts WHERE ts BETWEEN ? AND ? AND kind IN ('events','gkg')", (start, end))}

    def read_slot(ts):
        slot = dict(batch=intake.stamp(ts), schema=1, events=None, gkg=None)
        for k in TABLES:
            if (ts, k) in conflicts:
                continue
            row = db.execute("SELECT n, unique_ids, skipped, modified, received, sha "
                             "FROM batches WHERE kind=? AND ts=? AND version=?",
                             (k, ts, intake.VERSION)).fetchone()
            if row:
                n, distinct, skipped, modified, received, sha = row
                slot[k] = dict(rows=n, distinct=distinct, skipped=skipped, modified=modified,
                               received=received, sha256=sha)
        return slot

    slots = [read_slot(ts) for ts in range(start, end + 1, step)]
    fallback = None
    if not any(map(window.complete, slots)):
        older = db.execute(
            "SELECT e.ts FROM batches e JOIN batches g ON e.ts=g.ts "
            "WHERE e.kind='events' AND g.kind='gkg' AND e.ts<? AND e.version=? AND g.version=? "
            "AND NOT EXISTS (SELECT 1 FROM conflicts c WHERE c.ts=e.ts) ORDER BY e.ts DESC LIMIT 1",
            (start, intake.VERSION, intake.VERSION)).fetchone()
        if older:
            fallback = read_slot(older[0])
    # Only a bounded status and a source backoff time can leave this process.
    failures, backoff = db.execute(
        "SELECT count(*), max(CASE WHEN kind='index' AND error='HTTP429' THEN due END) "
        "FROM jobs WHERE failures>0 AND (ts=0 OR ts BETWEEN ? AND ?)", (start, end)).fetchone()
    retry = backoff if backoff and now < backoff <= now + 31 * 86400 else 0
    status = "limited" if retry else "unavailable" if failures or not window.complete(slots[-1]) else "ok"
    data = dict(schema=SCHEMA, source=window.SOURCE, asOf=now, status=status, retryAfter=retry,
                slots=slots, conflicts=sorted(intake.stamp(t) + ":" + k for t, k in conflicts),
                fallback=fallback)
    validate(window.seal(data), now)
    return data


def atomic(path, raw):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        try:
            tmp.write(raw)
            tmp.flush()
            os.fsync(tmp.fileno())
        except BaseException:
            tmp.close()
            Path(tmp.name).unlink(missing_ok=True)
            raise
    try:
        os.chmod(tmp.name, 0o644)
        os.replace(tmp.name, path)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


def export(ledger, directory, now=None):
    now = int(time.time()) if now is None else now
    uri = Path(ledger).resolve().as_uri() + "?mode=ro"
    with contextlib.closing(sqlite3.connect(uri, uri=True, timeout=5)) as db:
        data = project(db, now)
    raw = window.seal(data)
    current, backup = (Path(directory) / name for name in ("latest.json", "previous.json"))
    valid = {}
    for file in (current, backup):
        try:
            if file.is_symlink() or not file.is_file():
                continue
            with file.open("rb") as handle:
                content = handle.read(window.MAX_BYTES + 1)
            prior = validate(content, now)
        except (ValueError, TypeError, OverflowError, RecursionError):
            continue
        valid[file] = (content, prior)
    previous = valid.get(current) or valid.get(backup)
    if previous:
        old_bytes, old = previous
        window.require(old["asOf"] <= now and old["slots"][-1]["batch"] <= data["slots"][-1]["batch"])
        if dict(old, asOf=now) == data and current in valid:
            if backup not in valid:
                atomic(backup, old_bytes)
            return False
    # A contested pair must not be offered again by the backup endpoint.
    retain = previous and not data["conflicts"] and window.latest(previous[1])
    atomic(backup, previous[0] if retain else raw)
    atomic(current, raw)
    return True


if __name__ == "__main__":
    try:
        changed = export(sys.argv[1], sys.argv[2])
    except (OSError, ValueError, TypeError, sqlite3.Error, OverflowError, RecursionError):
        sys.exit("Public window unavailable. Prior files retained.")
    if changed:
        print("Public window updated.")

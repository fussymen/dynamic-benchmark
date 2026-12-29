"""Export public metadata from a read-only snapshot. Does not run the collector."""
import hashlib
import json
import sqlite3
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

VERSION = "gdelt-ledger/1"
STEP = 900
LIMIT = 8


def stamp(t):
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y%m%d%H%M%S")


def snapshot(db, now):
    # Use planned batches as well as completed ones. A missing final file must
    # not shrink the denominator. An unadvanced cursor can also leave a gap.
    cursors = dict(db.execute("SELECT kind,last_planned FROM cursors"))
    if set(cursors) != {"events", "gkg"}:
        raise ValueError("both sources must be initialized")
    first = db.execute("""SELECT min(ts) FROM (
        SELECT min(ts) AS ts FROM batches
        UNION ALL SELECT min(ts) FROM jobs WHERE ts>0)""").fetchone()[0]
    end = max(now // STEP * STEP, *cursors.values())
    if not first or first % STEP or end % STEP or end > now+STEP or first > end:
        raise ValueError("inconsistent time range")
    start = max(first, end-(LIMIT-1)*STEP)
    slots = {t: dict(batch=stamp(t), events=None, gkg=None, schema=1)
             for t in range(start, end+1, STEP)}
    rows = db.execute("""SELECT kind,ts,n,unique_ids,skipped,modified,received,sha,version
        FROM batches WHERE ts BETWEEN ? AND ? AND NOT EXISTS (
        SELECT 1 FROM conflicts c WHERE c.kind=batches.kind AND c.ts=batches.ts)""",
                      (start, end))
    for kind, ts, n, distinct, skipped, modified, received, sha, version in rows:
        if kind not in cursors or ts > cursors[kind] or ts not in slots or version != VERSION:
            raise ValueError("unexpected table, batch or version")
        slots[ts][kind] = dict(rows=n, distinct=distinct, skipped=skipped,
                               modified=modified, received=received, sha256=sha)
    return dict(schema=1, source="The GDELT Project https://www.gdeltproject.org/",
                version=VERSION, first=stamp(first), asOf=now, slots=list(slots.values()))


def export(path):
    db = sqlite3.connect(Path(path).resolve().as_uri()+"?mode=ro", uri=True, timeout=3)
    try:
        db.execute("PRAGMA query_only=ON")
        db.execute("BEGIN")
        # Acquire a consistent read snapshot before assigning the observation clock.
        db.execute("SELECT 1 FROM batches LIMIT 1").fetchone()
        doc = snapshot(db, int(time.time()))
        return (json.dumps(doc, separators=(",", ":"), sort_keys=True)+"\n").encode("ascii")
    finally:
        db.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: python3 -I -B window.py /path/to/ledger.sqlite")
    data = export(sys.argv[1])
    print(hashlib.sha256(data).hexdigest(), file=sys.stderr, flush=True)
    sys.stdout.buffer.write(data)

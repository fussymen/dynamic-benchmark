"""Build a bounded public GDELT aggregate without opening a ledger or saving inputs."""
import email.utils
import hashlib
import json
import re
import time
import urllib.error
import zipfile

import intake

STEP = intake.STEP
TABLES = tuple(intake.FILES)
SOURCE = "The GDELT Project https://www.gdeltproject.org/"
SCHEMA = "gdelt-actions/1"
LIMIT = 8
MAX_BYTES = 8192
MAX_DOWNLOADS = 8


def require(ok):
    if not ok:
        raise ValueError("invalid public aggregate")


def compact(obj):
    return (json.dumps(obj, sort_keys=True, separators=(",", ":"), allow_nan=False) + "\n").encode("ascii")


def seal(data):
    return compact({"data": data, "sha256": hashlib.sha256(compact(data)).hexdigest()})


def shape(obj, fields):
    require(type(obj) is dict and set(obj) == set(fields.split()))


def slot_time(slot, as_of):
    shape(slot, "batch schema events gkg")
    require(type(slot["schema"]) is int and slot["schema"] == 1)
    ts = intake.parse(slot["batch"])
    for table in TABLES:
        row = slot[table]
        if row is None:
            continue
        shape(row, "distinct rows skipped modified received sha256")
        require(all(type(v) is int for k, v in row.items() if k != "sha256"))
        require(0 < row["distinct"] <= row["rows"] <= 120000)
        require(0 <= row["skipped"] <= row["rows"] - row["distinct"])
        require(table != "events" or row["skipped"] == 0)
        require(ts - STEP <= row["received"] <= as_of)
        require(ts - 86400 <= row["modified"] <= row["received"] + 300)
        require(re.fullmatch("[a-f0-9]{64}", row["sha256"]))
    return ts


def complete(slot):
    return all(slot[t] is not None for t in TABLES)


def decode(raw, now, *, schema=SCHEMA):
    """Validate every field before restoring state or handing it to the writer."""
    require(0 < len(raw) <= MAX_BYTES)
    obj = json.loads(raw.decode("ascii"))
    shape(obj, "data sha256")
    d = obj["data"]
    shape(d, "asOf conflicts fallback retryAfter schema slots source status")
    require(seal(d) == raw and d["source"] == SOURCE and d["schema"] == schema)
    as_of = d["asOf"]
    require(type(as_of) is int and 1424304000 <= as_of <= min(now + 300, 4102444799))
    require(d["status"] in ("ok", "unavailable", "invalid", "limited"))
    retry = d["retryAfter"]
    require(type(retry) is int)
    require(as_of < retry < 4102444800 if d["status"] == "limited" else retry == 0)
    slots = d["slots"]
    require(type(slots) is list and 1 <= len(slots) <= LIMIT)
    stamps = [slot_time(slot, as_of) for slot in slots]
    require(all(b - a == STEP for a, b in zip(stamps, stamps[1:])))
    require(as_of // STEP * STEP <= stamps[-1] <= as_of + STEP)
    missing = {s["batch"] + ":" + k for s in slots for k in TABLES if not s[k]}
    conflicts = d["conflicts"]
    require(type(conflicts) is list and conflicts == sorted(set(conflicts)) and set(conflicts) <= missing)
    if d["fallback"] is not None:
        require(not any(map(complete, slots)))
        require(slot_time(d["fallback"], as_of) < stamps[0] and complete(d["fallback"]))
    return d


def retry_time(exc, now):
    value = (exc.headers or {}).get("Retry-After", "")
    try:
        until = now + int(value) if value.isdigit() else int(email.utils.parsedate_to_datetime(value).timestamp())
    except (TypeError, ValueError, OverflowError):
        until = now
    return min(4102444799, max(until, now + 3600))


def receive(table, ts, expected, fetch, clock):
    raw, modified = fetch(intake.stamp(ts) + "." + intake.FILES[table] + ".zip",
                          (8 if table == "events" else 32) * intake.MB)
    # Reuse the bounded ZIP / row / batch checks. Discard all review-only outputs.
    n, distinct, skipped = intake.inspect(table, ts, raw, expected)[:3]
    return dict(rows=n, distinct=distinct, skipped=skipped, modified=modified,
                received=int(clock()), sha256=hashlib.sha256(raw).hexdigest())


def latest(data):
    return next((s for s in reversed(data["slots"]) if complete(s)), data["fallback"])


def collect(previous=None, *, fetch=intake.fetch, clock=time.time):
    """Return sealed bytes, or None for identical evidence / source backoff."""
    now = int(clock())
    old = decode(previous, now) if previous is not None else None
    if old and (old["retryAfter"] > now or old["asOf"] > now):
        return None
    known = {intake.parse(s["batch"]): dict(s) for s in old["slots"]} if old else {}
    blocked = set(old["conflicts"]) if old else set()
    status, retry = "ok", 0
    heads = {}
    try:
        index, _ = fetch("lastupdate.txt", 4096)
        heads = {k: intake.manifest(index, k, now) for k in TABLES}
        end = max(now // STEP * STEP, *known, *(v[0] for v in heads.values()))
        start = max(end - (LIMIT - 1)*STEP, min(known, default=end - STEP))
        budget = MAX_DOWNLOADS
        # Check the current manifest pair and recover recent holes, newest first.
        for ts in range(end, start - 1, -STEP):
            batch = intake.stamp(ts)
            slot = known.setdefault(ts, dict(batch=batch, schema=1, events=None, gkg=None))
            for table in TABLES:
                head, size, md5 = heads[table]
                tag = batch + ":" + table
                former = slot[table]
                if not budget or ts > head or tag in blocked or (former and ts != head):
                    continue
                budget -= 1
                try:
                    row = receive(table, ts, (size, md5) if head == ts else None, fetch, clock)
                    if former and former["sha256"] != row["sha256"]:
                        blocked.add(tag)
                        slot[table] = None
                    elif not former:
                        slot[table] = row
                        slot_time(slot, int(clock()))
                except urllib.error.HTTPError as exc:
                    if exc.code != 404 or (exc.headers or {}).get("Retry-After"):
                        raise
                    status = "unavailable"  # continue the other table / recoverable holes
                except (ValueError, TypeError, zipfile.BadZipFile, EOFError, RuntimeError):
                    slot[table] = former
                    status = "invalid"
    except urllib.error.HTTPError as exc:
        status = "unavailable"
        if exc.code == 429 or (exc.headers or {}).get("Retry-After"):
            status, retry = "limited", retry_time(exc, int(clock()))
    except OSError:
        status = "unavailable"
    except (TypeError, ValueError, OverflowError):
        status = "invalid"

    as_of = int(clock())
    if status == "ok" and min(v[0] for v in heads.values()) < now // STEP * STEP:
        status = "unavailable"  # the manifest itself has fallen behind the expected slot
    end = max(as_of // STEP * STEP, *known, *(v[0] for v in heads.values()), 0)
    start = max(end - (LIMIT - 1)*STEP, min(known, default=end - STEP))
    slots = [known.get(t, dict(batch=intake.stamp(t), schema=1, events=None, gkg=None))
             for t in range(start, end + 1, STEP)]
    conflicts = sorted(tag for tag in blocked if tag[:14] >= slots[0]["batch"])
    fallback = None
    if old and not any(map(complete, slots)):
        # Do not resurrect a contested pair, even when its other table is valid.
        candidates = [s for s in [old["fallback"], *old["slots"]] if s and complete(s)
                      and s["batch"] < slots[0]["batch"] and not any(s["batch"] + ":" + k in blocked for k in TABLES)]
        fallback = candidates[-1] if candidates else None

    data = dict(schema=SCHEMA, source=SOURCE, status=status, asOf=as_of, retryAfter=retry,
                conflicts=conflicts, slots=slots, fallback=fallback)
    raw = seal(data)
    decode(raw, as_of)
    if old:
        if dict(old, asOf=as_of) == data:
            return None
        # Freeze the last observation during a continuing outage. Do not create
        # another commit just because the clock or the empty end of the window moved.
        old_rows = {(s["batch"], k) for s in old["slots"] for k in TABLES if s[k]}
        new_rows = {(s["batch"], k) for s in slots for k in TABLES if s[k]}
        if (old["status"] == status and retry == old["retryAfter"] and status != "ok"
                and old["conflicts"] == conflicts and new_rows <= old_rows and latest(old) == latest(data)):
            return None
    return raw

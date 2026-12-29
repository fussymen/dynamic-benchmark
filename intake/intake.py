"""Bounded, metadata-only GDELT receiver. Python 3.11+, standard library."""
import argparse
import email.utils
import hashlib
import io
import json
import logging
import logging.handlers
import os
import re
import shutil
import signal
import sqlite3
import time
import urllib.request
import zipfile
from datetime import datetime, timezone
from pathlib import Path

BASE = "https://data.gdeltproject.org/gdeltv2/"
FILES = {"events": "export.CSV", "gkg": "gkg.csv"}
MB = 1024 * 1024
STEP = 900
VERSION = "gdelt-ledger/1"
LOG = logging.getLogger("intake")


def check(condition, reason):
    if not condition:
        raise ValueError(reason)


def stamp(epoch):
    return datetime.fromtimestamp(epoch, timezone.utc).strftime("%Y%m%d%H%M%S")


def parse(key):
    check(re.fullmatch("[0-9]{14}", key), "key")
    ts = int(datetime.strptime(key, "%Y%m%d%H%M%S").replace(tzinfo=timezone.utc).timestamp())
    check(ts >= 1424304000 and ts % STEP == 0 and stamp(ts) == key, "quarter-hour")
    return ts


def manifest(data, kind, now):
    matches = re.findall(
        rb"^([0-9]+) ([0-9a-f]{32}) https?://data\.gdeltproject\.org/gdeltv2/([0-9]{14})\."
        + re.escape(FILES[kind].encode()) + rb"\.zip\r?$", data, re.M)
    check(len(matches) == 1, "manifest")
    size, md5, key = matches[0]
    ts = parse(key.decode())
    check(0 < int(size) <= 32*MB and ts <= now + STEP, "range")
    return ts, int(size), md5.decode()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def fetch(name, limit):
    # All paths constructed locally. Never visit an article, URL from the feed or redirect.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect)
    with opener.open(BASE + name, timeout=24) as res:
        check(res.status == 200, "status")
        data = res.read(limit + 1)
        check(0 < len(data) <= limit, "download")
        modified = int(email.utils.parsedate_to_datetime(res.headers["Last-Modified"]).timestamp())
        return data, modified


def inspect(kind, ts, data, expected=None):
    if expected:
        # Compare the publisher's transport checksum. Identity is tracked separately by SHA-256.
        check(len(data) == expected[0], "size")
        check(hashlib.md5(data, usedforsecurity=False).hexdigest() == expected[1], "checksum")
    key = stamp(ts).encode()
    member = stamp(ts) + "." + FILES[kind]
    ids, eligible = set(), set()
    rows = skipped = 0
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        check(archive.namelist() == [member], "member")
        info = archive.getinfo(member)
        check(0 < info.file_size <= 160*MB and info.compress_type == 8, "expanded")
        with archive.open(info) as stream:
            while line := stream.readline(MB + 1):
                rows += 1
                check(len(line) <= MB and rows <= 120000, "row limit")
                f = line.rstrip(b"\r\n").split(b"\t")
                if kind == "events":
                    check(len(f) == 61 and f[59] == key and re.fullmatch(rb"[0-9]{1,16}", f[0]), "events")
                    ids.add(f[0])
                else:
                    check(len(f) == 27 and f[1] == key and f[0].startswith(key + b"-"), "gkg")
                    if f[2] != b"1" or not f[4].startswith((b"https://", b"http://")):
                        skipped += 1
                        continue
                    doc = hashlib.sha256(f[4]).digest()
                    ids.add(doc)
                    if b"EDUCATION" in f[7].split(b";"):
                        eligible.add(doc)
    check(rows and ids, "empty")
    # Stable, small human review budget per batch. A document is not an intent.
    return rows, len(ids), skipped, len(eligible), sorted(eligible)[:8]


def connect(path="ledger.sqlite"):
    db = sqlite3.connect(path, timeout=8)
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("PRAGMA synchronous=FULL")
    db.execute("PRAGMA max_page_count=131072")  # 512 MiB with default 4 KiB pages
    db.executescript("""
        CREATE TABLE IF NOT EXISTS batches(
            kind TEXT, ts INTEGER, received INTEGER, modified INTEGER,
            sha TEXT NOT NULL, bytes INTEGER, n INTEGER, unique_ids INTEGER,
            skipped INTEGER, eligible INTEGER, checked TEXT, version TEXT,
            PRIMARY KEY(kind,ts));
        CREATE TABLE IF NOT EXISTS pending(
            fingerprint BLOB PRIMARY KEY, kind TEXT, ts INTEGER,
            FOREIGN KEY(kind,ts) REFERENCES batches(kind,ts));
        CREATE TABLE IF NOT EXISTS jobs(
            kind TEXT, ts INTEGER, size INTEGER, checksum TEXT,
            failures INTEGER DEFAULT 0, due INTEGER DEFAULT 0, error TEXT,
            PRIMARY KEY(kind,ts));
        CREATE TABLE IF NOT EXISTS cursors(kind TEXT PRIMARY KEY, last_planned INTEGER);
        CREATE TABLE IF NOT EXISTS conflicts(kind TEXT, ts INTEGER, detected INTEGER,
            PRIMARY KEY(kind,ts));
    """)
    return db


def plan(db, kind, latest, size, checksum):
    with db:
        old = db.execute("SELECT last_planned FROM cursors WHERE kind=?", (kind,)).fetchone()
        start = old[0] + STEP if old else latest - STEP
        # Bound each catch-up step. Never jump a checkpoint over an unplanned interval.
        end = min(latest, start + 95*STEP)
        if end >= start:
            db.executemany("INSERT OR IGNORE INTO jobs(kind,ts) VALUES(?,?)",
                           ((kind, ts) for ts in range(start, end+1, STEP)))
            db.execute("INSERT OR REPLACE INTO cursors VALUES(?,?)", (kind, end))
        known = db.execute("SELECT bytes,checked FROM batches WHERE kind=? AND ts=?",
                           (kind, latest)).fetchone()
        if known:
            if known not in ((size, checksum), (size, 'md5:' + checksum)):
                db.execute("INSERT OR IGNORE INTO conflicts VALUES(?,?,?)", (kind, latest, int(time.time())))
                LOG.error("manifest conflict %s %s", kind, stamp(latest))
        elif latest <= end:
            db.execute("UPDATE jobs SET size=?, checksum=? WHERE kind=? AND ts=?",
                       (size, checksum, kind, latest))


def ingest(db, kind, ts, data, modified, expected=None):
    now = int(time.time())
    check(ts-86400 <= modified <= now+300, "source time")
    sha = hashlib.sha256(data).hexdigest()
    n, distinct, skipped, eligible, docs = inspect(kind, ts, data, expected)
    with db:
        db.execute("BEGIN IMMEDIATE")
        existing = db.execute("SELECT sha FROM batches WHERE kind=? AND ts=?", (kind, ts)).fetchone()
        if existing:
            check(existing[0] == sha, "changed batch")
            return "duplicate"
        md5 = hashlib.md5(data, usedforsecurity=False).hexdigest()
        db.execute("INSERT INTO batches VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                   (kind, ts, now, modified, sha, len(data), n, distinct, skipped, eligible, 'md5:'+md5, VERSION))
        db.executemany("INSERT OR IGNORE INTO pending VALUES(?,?,?)", ((d, kind, ts) for d in docs))
        db.execute("DELETE FROM jobs WHERE kind=? AND ts=?", (kind, ts))
    return "stored"


def receive(db, kind, ts, expected=None):
    name = stamp(ts) + "." + FILES[kind] + ".zip"
    data, modified = fetch(name, 32*MB if kind == "gkg" else 8*MB)
    return ingest(db, kind, ts, data, modified, expected)


def fail(db, kind, ts, e):
    status = getattr(e, "code", 0)
    reason = f"HTTP{status}" if status else type(e).__name__
    with db:
        db.execute("INSERT OR IGNORE INTO jobs(kind,ts) VALUES(?,?)", (kind, ts))
        n = db.execute("SELECT failures FROM jobs WHERE kind=? AND ts=?", (kind, ts)).fetchone()[0]
        delay = min(21600, 300 * 2**min(n, 7))
        if status == 429:
            retry = e.headers.get("Retry-After", "")
            try:
                wait = int(retry) if retry.isdigit() else int(
                    email.utils.parsedate_to_datetime(retry).timestamp() - time.time()) + 1
            except (ValueError, TypeError, OverflowError):
                wait = 0
            delay = max(delay, 3600, min(wait, 30*86400))
        due = int(time.time()) + delay
        db.execute("UPDATE jobs SET failures=failures+1,due=?,error=? WHERE kind=? AND ts=?",
                   (due, reason, kind, ts))
        if status == 429:
            db.execute("INSERT OR REPLACE INTO jobs(kind,ts,failures,due,error) VALUES('index',0,?,?,?)",
                       (n+1, due, reason))
    LOG.warning("%s %s %s delay=%ds", kind, ts, reason, delay)


def limited(fn, *args):
    def timeout(*_):
        raise TimeoutError()
    signal.signal(signal.SIGALRM, timeout)
    signal.alarm(35)
    try:
        return fn(*args)
    finally:
        signal.alarm(0)


def tick(db):
    check(shutil.disk_usage(".").free >= 2*1024*MB, "space reserve")
    now = int(time.time())
    wait = db.execute("SELECT due FROM jobs WHERE kind='index'").fetchone()
    if wait and wait[0] > now:
        return
    try:
        raw, _ = limited(fetch, "lastupdate.txt", 4096)
        with db:
            db.execute("DELETE FROM jobs WHERE kind='index'")
    except Exception as e:
        fail(db, "index", 0, e)
        if getattr(e, "code", 0) == 429:
            return
    else:
        for kind in FILES:
            blocked = db.execute("SELECT due FROM jobs WHERE kind=? AND ts=0", (kind,)).fetchone()
            if blocked and blocked[0] > now:
                continue
            try:
                plan(db, kind, *manifest(raw, kind, now))
                with db:
                    db.execute("DELETE FROM jobs WHERE kind=? AND ts=0", (kind,))
            except Exception as e:
                fail(db, kind, 0, e)
    started = time.monotonic()
    for order in ("DESC", "ASC"):
        for kind in FILES:
            if time.monotonic() - started > 94:
                return
            row = db.execute("SELECT ts,size,checksum FROM jobs WHERE kind=? AND ts>0 AND due<=? "
                             "ORDER BY ts " + order + " LIMIT 1", (kind, now)).fetchone()
            if not row:
                continue
            ts, size, digest = row
            try:
                result = limited(receive, db, kind, ts, (size, digest) if size else None)
                LOG.info("%s %s %s", kind, stamp(ts), result)
            except Exception as e:
                fail(db, kind, ts, e)
                if getattr(e, "code", 0) == 429:
                    return


def receipt(db):
    # Fixed public allowlist; only complete pairs from a common batch are eligible.
    ts = db.execute("""SELECT max(ts) FROM (
        SELECT ts FROM batches WHERE kind IN ('events','gkg') AND version=?
        AND ts NOT IN (SELECT ts FROM conflicts)
        GROUP BY ts HAVING count(*)=2)""", (VERSION,)).fetchone()[0]
    check(ts is not None, "no complete pair")
    doc = {"schema": 1, "batch": stamp(ts)}
    for kind in FILES:
        n, distinct, skipped, modified, received, sha = db.execute(
            "SELECT n,unique_ids,skipped,modified,received,sha FROM batches WHERE kind=? AND ts=?",
            (kind, ts)).fetchone()
        doc[kind] = dict(rows=n, distinct=distinct, skipped=skipped,
                         modified=modified, received=received, sha256=sha)
    return json.dumps(doc, sort_keys=True, separators=(",", ":"))


def report(db):
    print("UTC", stamp(int(time.time())), VERSION, db.execute("PRAGMA quick_check").fetchone()[0])
    for kind, n, start, end, last in db.execute(
            "SELECT kind,count(*),min(ts),max(ts),max(received) FROM batches GROUP BY kind"):
        print(kind, n, stamp(start), stamp(end), "last received", stamp(last))
    print("pending", db.execute("SELECT count(*) FROM pending").fetchone()[0],
          "conflicts", db.execute("SELECT count(*) FROM conflicts").fetchone()[0],
          "queue", db.execute("SELECT count(*) FROM jobs").fetchone()[0])
    for kind, ts, failures, due, error in db.execute(
            "SELECT kind,ts,failures,due,error FROM jobs ORDER BY failures DESC LIMIT 6"):
        print(kind, stamp(ts), failures, stamp(due), error)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["tick", "report", "receipt", "repeat"])
    args = parser.parse_args()
    os.umask(0o077)
    db = connect()
    try:
        if args.action == "report":
            report(db)
        elif args.action == "receipt":
            print(receipt(db))
        elif args.action == "repeat":
            check(not db.execute("SELECT 1 FROM jobs WHERE kind='index' AND due>?",
                                 (int(time.time()),)).fetchone(), "source backoff")
            ts = db.execute("SELECT max(ts) FROM batches WHERE kind='events'").fetchone()[0]
            check(ts, "no event batch")
            print(stamp(ts), limited(receive, db, "events", ts))
        else:
            handler = logging.handlers.RotatingFileHandler("receiver.log", maxBytes=256*1024,
                                                          backupCount=3)
            logging.Formatter.converter = time.gmtime
            handler.setFormatter(logging.Formatter("%(asctime)sZ %(levelname)s %(message)s"))
            LOG.addHandler(handler)
            LOG.setLevel(logging.INFO)
            tick(db)
            import resource
            LOG.info("complete rss_kib=%d cpu_s=%.3f", resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
                     time.process_time())
    finally:
        db.close()


if __name__ == "__main__":
    main()

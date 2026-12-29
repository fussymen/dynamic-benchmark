"""Offline release ledger for synthetic boolean observations. Python 3.10+."""
import argparse
from contextlib import closing
from datetime import datetime, timezone
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import re
import sqlite3
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent


def encode(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":")).encode()


def unique_keys(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("duplicate JSON key")
    return result


def validate(raw):
    obj = json.loads(raw, object_pairs_hook=unique_keys)
    if not isinstance(obj, dict) or set(obj) != {"month", "rows"}:
        raise ValueError("expected month and rows only")
    month, rows = obj["month"], obj["rows"]
    if not isinstance(month, str) or not re.fullmatch(r"[1-9][0-9]{3}(0[1-9]|1[0-2])", month):
        raise ValueError("month must be YYYYMM")
    if not isinstance(rows, list) or not rows:
        raise ValueError("expected nonempty rows")
    scores = {}
    normalized = []
    for i, row in enumerate(rows, start=1):
        if not (isinstance(row, list) and len(row) == 2
                and isinstance(row[0], str) and isinstance(row[1], bool)):
            raise ValueError(f"row {i}: expected [id, boolean]")
        key, result = row[0].strip().lower(), row[1]
        if not re.fullmatch(r"[a-z][a-z0-9_-]{0,47}", key):
            raise ValueError(f"row {i}: invalid synthetic id")
        if key in scores and scores[key] != result:
            raise ValueError(f"row {i}: conflicting observations")
        normalized.append((key, result))
        scores[key] = result
    digest = sha256(encode([month, sorted(normalized)])).hexdigest()
    return month, digest, len(rows), scores


def connect(path):
    db = sqlite3.connect(path, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    db.executescript("""
        CREATE TABLE IF NOT EXISTS releases(
            month TEXT PRIMARY KEY, digest TEXT NOT NULL, n INTEGER NOT NULL,
            scores TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS events(
            step INTEGER PRIMARY KEY, action TEXT NOT NULL,
            month TEXT NOT NULL REFERENCES releases(month), at_utc TEXT NOT NULL
        );
    """)
    return db


def record(db, action, month):
    db.execute("INSERT INTO events(action,month,at_utc) VALUES(?,?,?)",
               (action, month, datetime.now(timezone.utc).isoformat()))


def apply(db, raw):
    month, digest, count, scores = validate(raw)
    with db:
        db.execute("BEGIN IMMEDIATE")
        known = db.execute("SELECT digest FROM releases WHERE month=?", (month,)).fetchone()
        if known:
            if known["digest"] != digest:
                raise ValueError("version already exists with different inputs")
            return "unchanged"
        latest = db.execute("SELECT * FROM releases ORDER BY month DESC LIMIT 1").fetchone()
        if latest:
            if month <= latest["month"]:
                raise ValueError("new versions must follow the newest stored month")
            if not json.loads(latest["scores"]).keys() <= scores.keys():
                raise ValueError("full snapshot must remeasure all previous ids")
        db.execute("INSERT INTO releases VALUES(?,?,?,?)",
                   (month, digest, count, encode(scores).decode()))
        record(db, "publish", month)
    return "published"


def select(db, month):
    with db:
        db.execute("BEGIN IMMEDIATE")
        if not db.execute("SELECT 1 FROM releases WHERE month=?", (month,)).fetchone():
            raise ValueError("unknown version")
        if db.execute("SELECT month FROM events ORDER BY step DESC LIMIT 1").fetchone()[0] == month:
            return "unchanged"
        record(db, "select", month)
    return "selected"


def summary(db):
    # One read snapshot for the history and its active pointer.
    with db:
        db.execute("BEGIN")
        events = [dict(r) for r in db.execute("SELECT step,action,month FROM events ORDER BY step")]
        if not events:
            raise ValueError("empty history: import 01.json first")
        releases = []
        previous = {}
        for row in db.execute("SELECT * FROM releases ORDER BY month"):
            current = json.loads(row["scores"])
            if not releases:
                panel = current
            new = current.keys() - previous.keys()
            releases.append({
                "month": row["month"], "display_label": row["month"][:4] + "-" + row["month"][4:],
                "sha256": row["digest"], "input_rows": row["n"],
                "duplicates": row["n"] - len(current),
                "new_active": len(new), "cum_active": len(current),
                "passed": sum(current.values()), "new_passed": sum(current[k] for k in new),
                "panel_size": len(panel), "panel_passed": sum(current[k] for k in panel),
                "panel_gains": sum(current[k] and not panel[k] for k in panel),
                "panel_losses": sum(panel[k] and not current[k] for k in panel)
            })
            previous = current
    return {"schema": 1, "synthetic": True, "active": events[-1]["month"],
            "events": events, "releases": releases}


def handler(path):
    class View(BaseHTTPRequestHandler):
        def do_GET(self):
            route = urlsplit(self.path).path
            if route in ("/", "/index.html"):
                body = (HERE / "index.html").read_bytes()
                mime = "text/html; charset=utf-8"
            elif route == "/overview.json":
                try:
                    with closing(connect(path)) as db:
                        body = encode(summary(db))
                except (sqlite3.Error, ValueError):
                    return self.send_error(503, "No readable snapshot")
                mime = "application/json"
            else:
                return self.send_error(404)
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
    return View


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, default=HERE / "local.sqlite")
    commands = parser.add_subparsers(dest="op", required=True)
    commands.add_parser("apply").add_argument("file", type=Path)
    commands.add_parser("select").add_argument("month")
    commands.add_parser("show")
    commands.add_parser("serve").add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    try:
        with closing(connect(args.db)) as db:
            if args.op == "apply":
                print(apply(db, args.file.read_bytes()))
            elif args.op == "select":
                print(select(db, args.month))
            elif args.op == "show":
                print(json.dumps(summary(db), indent=2, sort_keys=True))
            else:
                summary(db)
        if args.op == "serve":
            with HTTPServer(("127.0.0.1", args.port), handler(args.db.resolve())) as server:
                print(f"http://127.0.0.1:{server.server_port}/", flush=True)
                server.serve_forever()
    except (OSError, ValueError, sqlite3.Error) as exc:
        parser.exit(1, f"error: {exc}\n")
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()

"""One append-only series per SQLite file. No evaluation inputs or raw sources."""
from contextlib import closing, contextmanager
from pathlib import Path
import sqlite3

from .contracts import decode, encode, prepare, require, verify

APPLICATION = 0x44425231  # DBR1


@contextmanager
def transaction(path, *, write=False, create=False):
    mode = "rwc" if create else ("rw" if write else "ro")
    uri = Path(path).resolve().as_uri() + "?mode=" + mode
    with closing(sqlite3.connect(uri, uri=True, timeout=10)) as db, db:
        db.execute("PRAGMA foreign_keys = ON")
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        app_id = db.execute("PRAGMA application_id").fetchone()[0]
        if create and app_id == 0 and not db.execute("SELECT 1 FROM sqlite_master").fetchone():
            db.execute(f"PRAGMA application_id = {APPLICATION}")
            db.execute("""CREATE TABLE versions (
                seq INTEGER PRIMARY KEY, version TEXT UNIQUE NOT NULL,
                manifest BLOB NOT NULL, approval BLOB NOT NULL)""")
            db.execute("""CREATE TABLE events (
                seq INTEGER PRIMARY KEY, action TEXT NOT NULL,
                version TEXT NOT NULL REFERENCES versions(version))""")
        else:
            require(app_id == APPLICATION, "not a registry/1 database")
        yield db


class History:
    def __init__(self, db):
        self.entries = {}
        self.items = set()
        self.runs = set()
        self.reviews = set()
        for version, manifest, approval in db.execute(
                "SELECT version,manifest,approval FROM versions ORDER BY seq"):
            require(isinstance(manifest, bytes) and isinstance(approval, bytes), "invalid stored entry")
            self.extend(version, decode(manifest), decode(approval))
        self.events = [{"action": action, "dataset_version": v} for action, v in
                       db.execute("SELECT action,version FROM events ORDER BY seq")]
        registered = []
        for event in self.events:
            version = event["dataset_version"]
            if event["action"] == "register":
                registered.append(version)
            else:
                require(event["action"] == "select" and version in registered,
                        "invalid selection history")
        require(registered == list(self.entries), "incomplete registration history")
        self.active = self.events[-1]["dataset_version"] if self.events else None

    def extend(self, version, manifest, approval):
        verify(manifest, approval)
        require(version == manifest["dataset_version"], "version mismatch")
        series = next(iter(self.entries), version).split("-")[0]
        require(version == f"{series}-{len(self.entries) + 1:04d}", "wrong series or sequence")
        if self.entries:
            tip = self.entries[next(reversed(self.entries))]
            require(manifest["parent_digest"] == tip["approval"]["manifest_digest"],
                    "wrong parent manifest")
        require(manifest["run_id"] not in self.runs, "run already registered")
        require(approval["review_id"] not in self.reviews, "review already registered")
        for row in manifest["records"]:
            require(row["id"] not in self.items, "item already registered")
            self.items.add(row["id"])
        self.runs.add(manifest["run_id"])
        self.reviews.add(approval["review_id"])
        self.entries[version] = {"manifest": manifest, "approval": approval}

    def get(self, version):
        require(version in self.entries, "unknown version")
        return self.entries[version]

    def snapshot(self, version):
        entry = self.get(version)
        delta = entry["manifest"]
        records = []
        for name, item in self.entries.items():
            records.extend(item["manifest"]["records"])
            if name == version:
                break
        return {**delta, "schema": "registry-snapshot/1",
                "manifest_digest": entry["approval"]["manifest_digest"], "records": records}


def register(path, raw, decision):
    manifest = prepare(raw)
    approval = decode(decision)
    verify(manifest, approval)
    version = manifest["dataset_version"]
    with transaction(path, write=True, create=True) as db:
        history = History(db)
        if version in history.entries:
            require(history.get(version) == {"manifest": manifest, "approval": approval},
                    "version conflict")
            return "unchanged"
        history.extend(version, manifest, approval)
        db.execute("INSERT INTO versions(version,manifest,approval) VALUES(?,?,?)",
                   (version, encode(manifest), encode(approval)))
        db.execute("INSERT INTO events(action,version) VALUES('register',?)", (version,))
    return "registered"


def select(path, version):
    with transaction(path, write=True) as db:
        history = History(db)
        history.get(version)
        if version == history.active:
            return "unchanged"
        db.execute("INSERT INTO events(action,version) VALUES('select',?)", (version,))
    return "selected"


def read(path):
    with transaction(path) as db:
        return History(db)

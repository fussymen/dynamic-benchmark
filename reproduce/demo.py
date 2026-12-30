"""Rebuild two independent public examples and check their expected outputs."""
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory

from registry.contracts import decode, digest, encode, require
from registry.ledger import read, register, select
from replay import snapshots

ROOT = Path(__file__).resolve().parents[1]
EXPECTED = ROOT / "reproduce/expected.json"
KIT = (
    "registry/__init__.py", "registry/__main__.py", "registry/contracts.py",
    "registry/ledger.py", "registry/test_registry.py",
    "registry/examples/01.json", "registry/examples/01.approval.json",
    "registry/examples/02.json", "registry/examples/02.approval.json",
    "replay/snapshots.py", "replay/01.json", "replay/02.json", "replay/overview.json",
    "reproduce/__init__.py", "reproduce/__main__.py", "reproduce/check.py",
    "reproduce/demo.py", "reproduce/expected.json",
)


def inventory(db):
    examples = ROOT / "registry/examples"
    versions = []
    for n in ("01", "02"):
        raw = (examples / f"{n}.json").read_bytes()
        approval = (examples / f"{n}.approval.json").read_bytes()
        require(register(db, raw, approval) == "registered", "expected a new version")
        history = read(db)
        snapshot = history.snapshot(history.active)
        require(snapshot["kind"] == "synthetic", "expected synthetic data")
        versions.append({
            "dataset_version": history.active,
            "run_id": snapshot["run_id"],
            "source_digest": snapshot["source_digest"],
            "manifest_digest": snapshot["manifest_digest"],
            "snapshot_digest": digest(encode(snapshot)),
            "added": len(history.get(history.active)["manifest"]["records"]),
            "cumulative": len(snapshot["records"]),
        })

    select(db, versions[0]["dataset_version"])
    require(register(db, raw, approval) == "unchanged", "late retry changed the ledger")
    old = read(db)
    require(digest(encode(old.snapshot(old.active))) == versions[0]["snapshot_digest"],
            "rollback did not restore the original snapshot")
    return versions


def replay(db):
    with closing(snapshots.connect(db)) as conn:
        for n in ("01", "02"):
            snapshots.apply(conn, (ROOT / f"replay/{n}.json").read_bytes())
        summary = snapshots.summary(conn)
    expected = decode((ROOT / "replay/overview.json").read_bytes())
    require(encode(summary) == encode(expected), "synthetic replay output changed")
    return [{"month": r["month"], "passed": r["passed"], "total": r["cum_active"],
             "panel_passed": r["panel_passed"], "panel_total": r["panel_size"]}
            for r in summary["releases"]]


def rebuild():
    with TemporaryDirectory() as tmp:
        return {"schema": "reproduce-demo/1", "kind": "synthetic",
                "inventory": inventory(Path(tmp) / "registry.sqlite"),
                "boolean_replay": replay(Path(tmp) / "replay.sqlite")}


def run(*, prepare=False):
    result = rebuild()
    require(encode(result) == encode(decode(EXPECTED.read_bytes())), "demo output changed")
    if not prepare:
        return result
    files = [{"path": name, "sha256": digest((ROOT / name).read_bytes())} for name in sorted(KIT)]
    return {"schema": "reproduce-kit/1", "kind": "synthetic", "status": "local-draft",
            "source_digest": digest(encode(files)), "result_digest": digest(encode(result)),
            "records": files}

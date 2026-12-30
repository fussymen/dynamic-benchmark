"""Bind two simulated, separately reviewed changes to an immutable selection."""
from pathlib import Path

from registry import ledger
from registry.contracts import digest, encode, prepare, require
from selection import common, demo, doc, intents

FIXTURES = Path(__file__).with_name("fixtures")
# More *distinct prior* library tasks for this exercise. Never duplicate a
# proposal to satisfy a minimum group size in a later statistical export.
EXTRA = (
    "Apply for a library card", "Book a study room", "Report a lost item",
    "Request a large-print copy", "Ask about printing fees",
    "Donate a collection", "Volunteer at the desk",
)


def inputs():
    source = doc.receipt(common.read(demo.EXAMPLES / "query.json"),
                         common.read(demo.EXAMPLES / "capture.json"))
    pool = demo.library(source)
    for row in pool["references"] + pool["records"]:
        for space in intents.SPACES:
            if row[space]:
                row[space].extend([0.] * len(EXTRA))
    for i, objective in enumerate(EXTRA):
        vector = [0.] * 10 + [float(i == j) for j in range(len(EXTRA))]
        pool["references"].append(dict(
            id=f"old{i + 3}", intent_key=intents.intent_key(objective), seed=vector, joint=vector,
            available_at="2025-02-10T00:00:00Z", source_id=common.sha(objective.encode())))
    pool.update(seed_encoder="library-17-seed", joint_encoder="library-17-joint")
    return source, pool


def propose(source, pool, review):
    require((pool["kind"], pool["base_version"], pool["dataset_version"], pool["run_id"])
            == ("synthetic", "library-v0", "library-v1", "march"), "wrong library or version")
    require(review["reviewer"] == "mock-librarian", "expected a simulated screening decision")
    return intents.manifest(intents.score(pool, [source]), review)


def changes(source, pool, review, proposal):
    """Reject an edited proposal, even if its claimed status and digests look valid."""
    expected = propose(source, pool, review)
    require(common.digest(expected) == common.digest(proposal), "proposal mismatch")
    ids = {row["id"] for row in expected["records"]}
    candidates = [row for row in pool["records"] if row["id"] in ids]
    aliases = {}

    def project(rows, version, parent, run):
        records = []
        for row in sorted(rows, key=lambda r: r["id"]):
            # The target accepts short lower-case IDs, not the original 64 hex digits.
            key = "src-" + row["source_id"][:40]
            require(aliases.setdefault(key, row["source_id"]) == row["source_id"],
                    "ambiguous source alias")
            records.append(dict(id=row["id"], route="active", source_id=key))
        return encode(dict(schema="registry-source/1", kind="synthetic", records=records,
                           dataset_version=version, run_id=run, parent_digest=parent))

    first = project(pool["references"], "demo-0001", None,
                    "base-" + common.digest(pool["references"])[:40])
    parent = digest(encode(prepare(first)))
    second = project(candidates, "demo-0002", parent, "march-" + common.digest(expected)[:40])
    return first, second


def exercise(path):
    source, pool = inputs()
    review = common.read(FIXTURES / "screening.json")
    proposed = propose(source, pool, review)
    first, second = changes(source, pool, review, proposed)
    # Approvals are input fixtures. No code creates, signs or updates decisions.
    decision1 = (FIXTURES / "base.approval.json").read_bytes()
    decision2 = (FIXTURES / "march.approval.json").read_bytes()
    require(ledger.register(path, first, decision1) == "registered", "expected empty ledger")
    base = ledger.read(path).snapshot("demo-0001")
    require(ledger.register(path, second, decision2) == "registered", "expected second version")
    head = ledger.read(path).snapshot("demo-0002")
    ledger.select(path, "demo-0001")
    require(ledger.register(path, second, decision2) == "unchanged", "non-idempotent retry")
    history = ledger.read(path)
    require(history.active == "demo-0001" and history.snapshot(history.active) == base,
            "late registration moved the rollback")
    ledger.select(path, "demo-0002")
    history = ledger.read(path)
    require(history.active == "demo-0002" and history.snapshot(history.active) == head,
            "forward selection changed the snapshot")
    return head, dict(selection=proposed["summary"], proposal_digest=common.digest(proposed),
                      versions=[e["dataset_version"] for e in history.events],
                      sizes=[len(s["records"]) for s in (base, head)],
                      manifest_digest=head["manifest_digest"])

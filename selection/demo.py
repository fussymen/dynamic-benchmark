"""Make small, inspectable fixtures from the synthetic library receipt only."""

import argparse
import math
from pathlib import Path

from .common import check, digest, read, save, sha
from .doc import receipt
from .intents import intent_key

EXAMPLES = Path(__file__).with_name("examples")
ENCODERS = dict(seed_encoder="toy-intent-v1", joint_encoder="toy-pair-v1",
                encoder_frozen_at="2024-01-01T00:00:00Z")


def axis(i, j=9, value=1.):
    v = [0.] * 10
    v[i], v[j] = value, round(math.sqrt(1 - value ** 2), 12)
    return v


def library(docs):
    fixture = receipt(read(EXAMPLES / "query.json"), read(EXAMPLES / "capture.json"))
    check(digest(docs) == digest(fixture), "expected the synthetic library receipt")
    records, refs = [], []
    for i, text in enumerate(("Renew a loan", "Check opening hours", "Find a branch")):
        refs.append(dict(id=f"old{i}", intent_key=intent_key(text), seed=axis(i), joint=axis(i),
                         source_id=sha(f"fixture{i}".encode()),
                         available_at=f"2025-0{1 + i % 2}-0{i + 1}T00:00:00Z"))
    sources = {r["seen_at"][8:10]: r for r in docs["records"]}

    def add(key, day, category, intent, seed, joint, screen="valid"):
        src = sources[day]
        records.append(dict(
            id=key, source_id=src["source_id"], receipt_digest=digest(docs),
            published_at=src["seen_at"], mapped_at="2025-03-01T01:00:00Z",
            available_at=f"2025-03-{len(records) + 2:02d}T00:00:00Z", l1="library",
            l2=category, screen=screen, intent_key=intent_key(intent) if intent else None,
            seed=seed, joint=joint,
        ))

    # Intentionally imperfect vectors. Include paraphrases and exact boundary cases.
    add("a", "02", "loans", " RENEW  a loan ", axis(0), axis(0))
    add("b", "02", "loans", "Extend my checkout", axis(0, 3, .98), axis(0, 3, .95))
    add("c", "13", "hours", "Check holiday hours", axis(1, 4, .86), axis(1, 4, .85))
    add("d", "19", "events", "Join the book club", axis(3), axis(3))
    add("e", "19", "events", "Sign up for the reading group", axis(3, 4, .96), axis(3, 0, .98))
    add("f", "19", "events", "Find the reading group schedule", axis(4), axis(1, 4, .88))
    add("g", "27", "events", "Join the garden tour", axis(5), axis(5))
    add("h", "27", "events", "Register for the garden walk", axis(5, 6, .8), axis(5, 1, .92))
    add("i", "27", "events", "Find the garden tour date", axis(5, 6, .9), axis(1, 6, .64))
    add("j", "02", "loans", "Reserve a book", axis(6), axis(0, 6, .8))
    add("k", "13", "hours", "Locate the library", axis(2), axis(7))
    add("l", "02", "loans", "Cancel a reservation", axis(7), axis(0, 7, .91))
    add("m", "02", "loans", "Request a new title", axis(8), axis(0, 8, .45))
    add("n", "19", "events", "Join the book club", axis(3), axis(8))
    for state in ("wrapped", "pending", "invalid", "mismatch"):
        add(state, "19", "events", None, None, None, state)
    return dict(schema="selection.pool/v1", dataset_version=docs["dataset_version"],
                base_version="library-v0", month="2025-03", kind="synthetic", run_id="march",
                taxonomy=dict(events="library", hours="library", loans="library"),
                references=refs, records=records, **ENCODERS)


def pairs():
    items, labels = [], []
    for period, cases in [
        ("2024-02", [(.97, .9, True), (.92, .84, True), (.89, .92, False), (.7, .76, False)]),
        ("2024-06", [(.96, .96, True), (.83, .8, True), (.92, .87, False), (.65, .75, False)]),
    ]:
        for seed, joint, same in cases:
            k = str(len(labels))
            when = period + "-01T00:00:00Z"
            for side, a, b in (("a", 1., 1.), ("b", seed, joint)):
                items.append(dict(id=k + side, family=k, available_at=when,
                                  seed=axis(0, 1, a), joint=axis(0, 1, b)))
            labels.append(dict(left=k + "a", right=k + "b", same=same, reviewed_at=when))
    return dict(schema="selection.pairs/v1", kind="synthetic", dataset_version="toy-pairs-v1",
                run_id="pairs", split_at="2024-05-01T00:00:00Z", items=items, records=labels,
                **ENCODERS)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("docs")
    cli.add_argument("directory", type=Path)
    args = cli.parse_args()
    pool = library(read(args.docs))
    args.directory.mkdir(exist_ok=False)
    save(args.directory / "pool.json", pool)
    save(args.directory / "pairs.json", pairs())

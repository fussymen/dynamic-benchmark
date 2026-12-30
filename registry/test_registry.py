from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest

from registry.contracts import decode, digest, encode, prepare
from registry.ledger import read, register, select

EXAMPLES = Path(__file__).parent / "examples"
A, B = [(EXAMPLES / f"{n}.json").read_bytes() for n in ("01", "02")]
YES_A, YES_B = [(EXAMPLES / f"{n}.approval.json").read_bytes() for n in ("01", "02")]


def reviewed(source, review="example-two"):
    """Test fixture only. Simulate an approved but incompatible second proposal."""
    raw = encode(source)
    manifest = prepare(raw)
    approval = dict(decode(YES_B), review_id=review, dataset_version=source["dataset_version"],
                    run_id=source["run_id"], source_digest=digest(raw),
                    manifest_digest=digest(encode(manifest)))
    return raw, encode(approval)


class Registry(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.db = Path(temp.name) / "local registry.sqlite"

    def test_source_digest_covers_every_byte_even_outside_the_delta(self):
        self.assertEqual(prepare(A)["source_digest"], digest(A))
        for raw in (A + b" ", A.replace(b"unused", b"other"), A.replace(b"active", b"refresh", 1)):
            with self.assertRaisesRegex(ValueError, "approval mismatch"):
                register(self.db, raw, YES_A)
        self.assertFalse(self.db.exists())

    def test_missing_changed_or_wrong_approval(self):
        for key in decode(YES_A):
            decision = decode(YES_A)
            decision[key] = ""
            with self.subTest(key=key), self.assertRaises(ValueError):
                register(self.db, A, encode(decision))
        for bad in (b"{}", YES_B, YES_A.replace(b'"decision":', b'"decision":"reject","decision":')):
            with self.assertRaises(ValueError):
                register(self.db, A, bad)
        self.assertFalse(self.db.exists())

    def test_evaluation_mixed_rows_invalid_ids_and_empty_delta_fail(self):
        for bad in (
            A.replace(b"registry-source", b"evaluation"),
            A.replace(b'"route":', b'"score":0,"route":'),
            A.replace(b'"id":', b'"dataset_version":"demo-0002","id":'),
            A.replace(b'"kind":', b'"kind":"synthetic","kind":'),
            A.replace(b"demo-0001", b"demo-0000"),
            A.replace(b"synthetic", b"inventory"),
            A.replace(b"calendar", b"https://example.invalid"),
            A.replace(b"reading-hours", b"book-locations"),
            A.replace(b"refresh", b"unknown"),
            A.replace(b"active", b"pending"),
            A.replace(b'"reading-hours"', b"true"), b"\xff", b"null",
        ):
            with self.assertRaises(ValueError):
                prepare(bad)

    def test_non_active_rows_never_enter_the_database(self):
        self.assertEqual(register(self.db, A, YES_A), "registered")
        before = read(self.db)
        self.assertEqual(before.items, {"book-locations", "reading-hours"})
        for marker in (b"quiet-seats", b"waiting-list", b"opening-hours", b"blank-card"):
            self.assertNotIn(marker, self.db.read_bytes())
        register(self.db, B, YES_B)
        after = read(self.db)
        self.assertEqual(after.items - before.items, {"quiet-seats"})
        self.assertEqual(len(after.get("demo-0002")["manifest"]["records"]), 1)
        self.assertEqual(len(after.snapshot("demo-0002")["records"]), 3)
        self.assertNotIn(b"new-books", self.db.read_bytes())

    def test_reject_stale_parent_series_gaps_reused_run_review_or_item(self):
        with self.assertRaisesRegex(ValueError, "sequence"):
            register(self.db, B, YES_B)
        register(self.db, A, YES_A)
        for patch in (
            {"parent_digest": "0" * 64},
            {"dataset_version": "demo-0003"},
            {"kind": "inventory", "dataset_version": "catalog-0002"},
            {"run_id": "library-a"},
            {"records": [decode(A)["records"][0]]},
        ):
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                register(self.db, *reviewed(dict(decode(B), **patch)))
        with self.assertRaisesRegex(ValueError, "review already"):
            register(self.db, *reviewed(decode(B), review="example-one"))
        self.assertEqual(len(read(self.db).events), 1)

    def test_cannot_replace_a_version_or_its_decision(self):
        register(self.db, A, YES_A)
        with self.assertRaisesRegex(ValueError, "conflict"):
            register(self.db, *reviewed(dict(decode(A), run_id="new-run")))
        with self.assertRaisesRegex(ValueError, "conflict"):
            register(self.db, A, YES_A.replace(b"example-one", b"example-three"))
        self.assertEqual(register(self.db, A, YES_A), "unchanged")
        self.assertEqual(len(read(self.db).events), 1)

    def test_separate_series_cannot_absorb_the_demo(self):
        inventory = dict(decode(A), dataset_version="books-0001", kind="inventory")
        register(self.db, *reviewed(inventory, review="catalog-review"))
        self.assertEqual(read(self.db).snapshot("books-0001")["kind"], "inventory")
        with self.assertRaisesRegex(ValueError, "series"):
            register(self.db, B, YES_B)
        self.assertEqual(read(self.db).active, "books-0001")

    def test_failed_write_rolls_back_both_tables_and_retry_recovers(self):
        register(self.db, A, YES_A)
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("""CREATE TRIGGER stop BEFORE INSERT ON events
                          BEGIN SELECT RAISE(ABORT, 'injected failure'); END""")
            with self.assertRaisesRegex(sqlite3.IntegrityError, "injected failure"):
                register(self.db, B, YES_B)
            self.assertEqual(db.execute("SELECT count(*) FROM versions").fetchone(), (1,))
            db.execute("DROP TRIGGER stop")
        self.assertEqual(read(self.db).active, "demo-0001")
        self.assertEqual(register(self.db, B, YES_B), "registered")

    def test_rebuild_rollback_late_retry_and_next_parent(self):
        register(self.db, A, YES_A)
        first = encode(read(self.db).snapshot("demo-0001"))
        register(self.db, B, YES_B)
        self.assertEqual(select(self.db, "demo-0001"), "selected")
        self.assertEqual(register(self.db, B, YES_B), "unchanged")
        self.assertEqual(select(self.db, "demo-0001"), "unchanged")
        with self.assertRaisesRegex(ValueError, "unknown version"):
            select(self.db, "demo-0009")
        history = read(self.db)
        self.assertEqual(len(history.events), 3)
        self.assertEqual(first, encode(history.snapshot(history.active)))
        third = dict(decode(B), dataset_version="demo-0003", run_id="library-c")
        third["records"][0]["id"] = "reading-room"
        with self.assertRaisesRegex(ValueError, "parent"):
            register(self.db, *reviewed(third, review="example-three"))
        third["parent_digest"] = decode(YES_B)["manifest_digest"]
        register(self.db, *reviewed(third, review="example-three"))
        self.assertEqual(first, encode(read(self.db).snapshot("demo-0001")))
        self.assertEqual(len(read(self.db).snapshot("demo-0003")["records"]), 4)

    def test_concurrent_first_registration(self):
        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(lambda _: register(self.db, A, YES_A), range(8)))
        self.assertEqual(results.count("registered"), 1)
        self.assertEqual(results.count("unchanged"), 7)
        self.assertEqual(len(read(self.db).events), 1)

    def test_read_only_unknown_and_foreign_databases(self):
        with self.assertRaises(sqlite3.OperationalError):
            read(self.db)
        self.assertFalse(self.db.exists())
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("CREATE TABLE some_other_project (id TEXT)")
        before = self.db.read_bytes()
        with self.assertRaisesRegex(ValueError, "not a registry"):
            register(self.db, A, YES_A)
        self.assertEqual(self.db.read_bytes(), before)

    def test_recheck_stored_deltas_when_loading(self):
        register(self.db, A, YES_A)
        register(self.db, B, YES_B)
        with closing(sqlite3.connect(self.db)) as db, db:
            raw = encode(prepare(A)).replace(b"calendar", b"other")
            db.execute("UPDATE versions SET manifest=? WHERE seq=1", (raw,))
        with self.assertRaisesRegex(ValueError, "manifest"):
            read(self.db)

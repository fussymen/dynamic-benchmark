from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from urllib.error import HTTPError
from urllib.request import urlopen

import snapshots as s

A, B, BAD = [(s.HERE / name).read_bytes() for name in ("01.json", "02.json", "bad.json")]


class TestReleases(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / "ledger.sqlite"
        self.db = s.connect(self.path)
        self.addCleanup(self.db.close)
        self.assertEqual(s.apply(self.db, A), "published")

    def test_golden_output(self):
        s.apply(self.db, B)
        self.assertEqual(s.summary(self.db), json.loads((s.HERE / "overview.json").read_bytes()))

    def test_retry_and_conflict(self):
        s.apply(self.db, B)
        before = s.summary(self.db)
        same = json.loads(B)
        same["rows"].reverse()
        same["rows"][0][0] = " calendar "
        self.assertEqual(s.apply(self.db, json.dumps(same)), "unchanged")
        for changed in [B.replace(b"false", b"true"), A.replace(b"map", b"town")]:
            with self.assertRaisesRegex(ValueError, "already exists"):
                s.apply(self.db, changed)
        self.assertEqual(before, s.summary(self.db))

    def test_rejected_inputs_are_atomic(self):
        s.apply(self.db, B)
        before = s.summary(self.db)
        for raw in [BAD, b"{", b"[]", B.replace(b"202602", b"202613"),
                    A.replace(b"202601", b"202603"), A.replace(b"202601", b"202512"),
                    B.replace(b"true", b"1"), B.replace(b"clock", b"map"),
                    B.replace(b'"rows":', b'"rows":[],"rows":'),
                    B.replace(b'"rows":', b'"notes":"none","rows":')]:
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                s.apply(self.db, raw)
            self.assertEqual(before, s.summary(self.db))

    def test_injected_failure_between_writes(self):
        self.db.execute("""CREATE TEMP TRIGGER interrupt BEFORE INSERT ON events
                           BEGIN SELECT RAISE(ABORT, 'injected failure'); END""")
        with self.assertRaisesRegex(sqlite3.IntegrityError, "injected"):
            s.apply(self.db, B)
        with closing(s.connect(self.path)) as reopened:
            self.assertEqual(len(s.summary(reopened)["releases"]), 1)
            self.assertEqual(s.apply(reopened, B), "published")

    def test_rollback_survives_restart_and_old_retries(self):
        s.apply(self.db, B)
        self.assertEqual(s.select(self.db, "202601"), "selected")
        with closing(s.connect(self.path)) as reopened:
            self.assertEqual(s.apply(reopened, B), "unchanged")
            self.assertEqual(s.select(reopened, "202601"), "unchanged")
            with self.assertRaises(ValueError):
                s.select(reopened, "202612")
            self.assertEqual(s.summary(reopened)["active"], "202601")
            s.select(reopened, "202602")
            result = s.summary(reopened)
            self.assertEqual(result["active"], "202602")
            self.assertEqual(len(result["events"]), 4)
            self.assertEqual(len(result["releases"]), 2)

    def test_concurrent_retry(self):
        def writer(_):
            with closing(s.connect(self.path)) as conn:
                return s.apply(conn, B)
        with ThreadPoolExecutor(max_workers=4) as pool:
            outcomes = list(pool.map(writer, range(8)))
        self.assertEqual(outcomes.count("published"), 1)
        self.assertEqual(outcomes.count("unchanged"), 7)
        self.assertEqual(len(s.summary(self.db)["events"]), 2)

    def test_offsets_can_hide_movement(self):
        s.apply(self.db, B)
        third = json.loads(B)
        third["month"] = "202603"
        third["rows"][1][1], third["rows"][2][1] = False, True
        s.apply(self.db, json.dumps(third))
        r = s.summary(self.db)["releases"][-1]
        self.assertEqual((r["panel_passed"], r["panel_gains"], r["panel_losses"]), (3, 1, 1))

    def test_http_tracks_commits_and_exposes_aggregates_only(self):
        with s.HTTPServer(("127.0.0.1", 0), s.handler(self.path)) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            root = f"http://127.0.0.1:{server.server_port}/"
            try:
                for month in ("202601", "202602"):
                    with urlopen(root + "overview.json", timeout=3) as response:
                        body = response.read()
                        self.assertNotIn(b"atlas", body)
                        self.assertEqual(json.loads(body)["active"], month)
                    s.apply(self.db, B)
                with self.assertRaises(HTTPError) as error:
                    urlopen(root + "ledger.sqlite", timeout=3)
                self.assertEqual(error.exception.code, 404)
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    unittest.main()

"""Exercise the real interfaces and negative cases. No live source or remote model."""
from copy import deepcopy
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from evaluation import contracts as c, runner
from integration import controlled, library, preview, run
from registry import ledger
from registry.contracts import decode, encode
from selection import common


class Bridge(unittest.TestCase):
    def setUp(self):
        self.source, self.pool = library.inputs()
        self.review = common.read(library.FIXTURES / "screening.json")
        self.proposed = library.propose(self.source, self.pool, self.review)

    def changes(self):
        return library.changes(self.source, self.pool, self.review, self.proposed)

    def test_preview_exposes_only_site_assets(self):
        files = preview.assets()
        for url in ("/", "/research/", "/research/experiments.html", "/research/summary.mjs",
                    "/overview/receipts/quality.json", "/research/snapshot.bib",
                    "/research/paper.html", "/research/paper.json", "/research/paper-view.mjs"):
            self.assertIn(url, files)
        for url in ("/.git/config", "/integration/fixtures/screening.json", "/../work",
                    "/statistics_report/examples/public-v1.json", "/evaluation/runner.py"):
            self.assertNotIn(url, files)

    def test_only_explicitly_proposed_rows_cross_the_boundary(self):
        first, second = map(decode, self.changes())
        self.assertEqual([len(first["records"]),len(second["records"])], [10,2])
        self.assertEqual([r["id"] for r in second["records"]], ["d","g"])
        self.assertEqual(self.proposed["summary"]["routes"]["active"], 10)
        self.assertTrue(all(set(r) == {"id","route","source_id"} for r in second["records"]))
        self.assertNotIn("novelty", str(second))
        self.assertNotIn("intent_key", str(first))

    def test_reject_labels_wrong_versions_missing_and_duplicate_records(self):
        for change in (lambda p: p.update(status="approved"),
                       lambda p: p.update(base_version="library-v1"),
                       lambda p: p.update(dataset_version="demo-0002"),
                       lambda p: p["records"].pop(),
                       lambda p: p["records"].append(p["records"][0]),
                       lambda p: p["records"][0].update(positive=True),
                       lambda p: p["records"][0].update(prompt="private")):
            forged = deepcopy(self.proposed)
            change(forged)
            with self.assertRaisesRegex(ValueError, "proposal mismatch"):
                library.changes(self.source, self.pool, self.review, forged)

    def test_history_contamination_and_label_input_rejected_before_registration(self):
        for change in (lambda p: p["references"][0].update(available_at="2025-03-01T00:00:00Z"),
                       lambda p: p["references"][0].update(joint=[1.]*17),
                       lambda p: p["records"][0].update(positive=False),
                       lambda p: p["records"][0].update(id="old0"),
                       lambda p: p.update(kind="reviewed"),
                       lambda p: p.update(base_version="later")):
            pool = deepcopy(self.pool)
            change(pool)
            with self.assertRaises(ValueError):
                library.propose(self.source, pool, self.review)
        self.review["records"][0]["positive"] = True
        with self.assertRaises(ValueError):
            self.changes()

    def test_decisions_cannot_be_substituted_or_replayed_on_different_bytes(self):
        a, b = self.changes()
        one, two = [(library.FIXTURES / f"{x}.approval.json").read_bytes()
                    for x in ("base","march")]
        with TemporaryDirectory() as tmp:
            db = Path(tmp) / "state"
            ledger.register(db, a, one)
            for raw, approval in ((b,one), (b,encode(self.review)), (b+b" ",two),
                                  (b,encode(dict(decode(two),decision="pending")))):
                with self.assertRaises(ValueError):
                    ledger.register(db, raw, approval)
                self.assertEqual(ledger.read(db).active, "demo-0001")

    def test_reject_changed_ancestry_even_with_same_tip_and_incomplete_run(self):
        with TemporaryDirectory() as tmp:
            head, _ = library.exercise(Path(tmp)/"ledger")
            forged = deepcopy(head)
            forged["records"][0]["source_id"] = "other"
            with self.assertRaises(ValueError):
                controlled.panel(forged)
            work = Path(tmp)/"run"
            plan = controlled.panel(head)
            with controlled.responder(plan) as (url, calls):
                partial = runner.execute(plan, work, endpoint=url, limit=0)
                with self.assertRaisesRegex(ValueError, "unfinished"):
                    controlled.summarize(head, partial)
                other = dict(plan, dataset_version="demo-0001")
                with self.assertRaisesRegex(ValueError, "different execution"):
                    runner.execute(other, work, endpoint=url)
                self.assertFalse(calls)
            for field in ("dataset_version", "source_digest"):
                other = dict(partial)
                del other["outcomes_digest"]
                other[field] = "0"*64
                other["outcomes_digest"] = c.digest(other)
                with self.assertRaisesRegex(ValueError, "different execution design"):
                    controlled.summarize(head, other)

    def test_cli_to_portal_after_pause_retry_rollback_and_replay(self):
        with TemporaryDirectory() as tmp:
            output = Path(tmp)/"aggregate.json"
            cmd = [sys.executable, "-B", "-m", "reproduce", "integration", "--output", str(output)]
            p = subprocess.run(cmd, cwd=run.ROOT, check=True, stdout=subprocess.PIPE)
            receipt = c.parse(p.stdout)
            data = c.read(output)
            self.assertEqual(receipt["lineage"]["versions"], ["demo-0001","demo-0002"]*2)
            self.assertEqual(receipt["lineage"]["sizes"], [10,12])
            self.assertEqual(receipt["execution"]["attempts"], 49)
            self.assertEqual(receipt["execution"]["replay_calls"], 0)
            self.assertEqual(receipt["execution"]["deferred"], 47)
            self.assertEqual(receipt["public"]["scored"], [854,856,852,761,858])
            self.assertIsNone(receipt["public"]["matched"])
            self.assertEqual(receipt["portal"], dict(source_digest=data["source_digest"],
                                                     matched=[22], scored=[23,23]))
            self.assertEqual([(r["planned"],r["returned"],r["scored"],r["positive"])
                              for r in data["records"]], [(24,23,23,0),(24,24,23,2)])
            self.assertEqual(data["pairs"][0]["jointly_returned"], 23)
            self.assertEqual(data["pairs"][0]["matched_intents"], 12)
            for key in ("echo-a","old0","item_id","prompt","expected","127.0.0.1","manifest_digest"):
                self.assertNotIn(key, str(data))
            self.assertNotEqual(subprocess.run(cmd,cwd=run.ROOT,capture_output=True).returncode, 0)
            self.assertEqual(c.read(output), data)

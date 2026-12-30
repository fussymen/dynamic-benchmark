import copy
import math
import unittest

from selection.calibration import calibrate
from selection.common import digest, read
from selection.demo import EXAMPLES, axis, library, pairs
from selection.doc import receipt
from selection.intents import cluster, intent_key, manifest, route, score, unit


class TestIntents(unittest.TestCase):
    def setUp(self):
        self.docs = receipt(read(EXAMPLES / "query.json"), read(EXAMPLES / "capture.json"))
        self.pool = library(self.docs)
        self.rows = self.pool["records"]
        self.reviews = read(EXAMPLES / "review.json")

    def audit(self):
        return score(self.pool, [self.docs])

    def test_normalization_has_no_paraphrase_claim(self):
        self.assertEqual(intent_key("Ａ  Book "), intent_key("a book"))
        self.assertNotEqual(intent_key("Extend a loan"), intent_key("Renew a loan"))
        with self.assertRaises(ValueError):
            intent_key("  ")

    def test_units_and_screened_denominators(self):
        result = self.audit()
        self.assertEqual(result["summary"], dict(
            received=18, scored=14, base_size=3, distinct_sources=4, distinct_strings=13,
            new_strings=12, base_clusters=3, new_clusters=7,
            routes=dict(invalid=4, reject=1, refresh=3, active=10)))
        rows = {r["id"]: r for r in result["records"]}
        self.assertTrue(rows["a"]["exact_in_base"])
        self.assertFalse(rows["b"]["exact_in_base"])
        self.assertTrue(rows["b"]["source_in_batch"])
        self.assertEqual(rows["b"]["leader"], "old0")
        self.assertEqual(rows["k"]["leader"], "old2")
        self.assertEqual(rows["k"]["novelty"], 1)
        self.assertEqual(rows["k"]["route"], "active")
        self.assertTrue(rows["n"]["exact_in_batch"])
        self.assertNotIn("novelty", rows["pending"])
        self.assertTrue(rows["c"]["published_earlier"])

    def test_cutoff_equality_belongs_to_refresh_then_active(self):
        self.assertEqual([route(n) for n in (.04999, .05, .14999, .15)],
                         ["reject", "refresh", "refresh", "active"])
        a, b, c = self.audit()["records"][:3]
        self.assertEqual((b["novelty"], b["route"]), (.05, "refresh"))
        self.assertEqual((c["novelty"], c["route"]), (.15, "active"))
        self.rows[0]["joint"] = [-1, -1, -1] + [0] * 7
        self.assertGreater(self.audit()["records"][0]["novelty"], 1.)

    def test_leaders_do_not_chain_and_are_stable_in_time(self):
        def row(i, degree):
            angle = math.radians(degree)
            return dict(id=i, available_at=i, seed=(math.cos(angle), math.sin(angle)))
        assigned, leaders = cluster([row("c", 50), row("a", 0), row("b", 25)])
        self.assertEqual(assigned, dict(a="a", b="a", c="c"))
        self.assertEqual(len(leaders), 2)
        self.rows[0]["seed"] = axis(0, 9, .85)
        self.assertEqual(self.audit()["records"][0]["leader"], "old0")

    def test_frozen_base_and_stable_order(self):
        scored = self.audit()["records"]
        self.rows.reverse()
        self.pool["references"].reverse()
        self.assertEqual(scored, self.audit()["records"])
        self.assertTrue(all(r["neighbor"].startswith("old") for r in scored if "neighbor" in r))
        self.rows.clear()
        self.assertEqual(self.audit()["summary"]["new_clusters"], 0)
        self.pool["references"].clear()
        with self.assertRaisesRegex(ValueError, "frozen release"):
            self.audit()

    def test_bad_taxonomy_is_logged_and_skipped_before_scoring(self):
        self.rows[0].update(l1="other", seed=None)
        result = self.audit()
        failed = next(r for r in result["records"] if r["id"] == "a")
        self.assertEqual(failed, dict(id="a", reason="mismatch", route="invalid"))

    def test_source_binding_and_leakage(self):
        for change in (dict(id="b"), dict(id="old0"), dict(available_at="2025-04-01T00:00:00Z"),
                       dict(mapped_at="2025-02-28T00:00:00Z"), dict(published_at="2025-03-02T00:00:00Z"),
                       dict(source_id="0"*64), dict(receipt_digest="0"*64), dict(seed=[1]),
                       dict(joint=[0]*10), dict(response="x"), dict(score=1), dict(same=True)):
            modified = copy.deepcopy(self.pool)
            modified["records"][0].update(change)
            with self.subTest(change=change), self.assertRaises(ValueError):
                score(modified, [self.docs])
        for change in (dict(kind="reviewed"), dict(encoder_frozen_at="2025-03-01T00:00:00Z")):
            with self.assertRaises(ValueError):
                score({**self.pool, **change}, [self.docs])
        self.pool["references"][0]["available_at"] = "2025-03-01T00:00:00Z"
        with self.assertRaisesRegex(ValueError, "future reference"):
            self.audit()

    def test_cross_month_document_match_does_not_force_semantic_match(self):
        self.pool["references"][0]["source_id"] = self.rows[3]["source_id"]
        row = self.audit()["records"][3]
        self.assertTrue(row["source_in_base"])
        self.assertFalse(row["exact_in_base"])
        self.assertEqual(row["leader"], row["id"])

    def test_non_numeric_or_nonfinite_vectors(self):
        for v in ([True], [float("inf")], [float("nan")], [0], [], ["1"]):
            with self.assertRaises(ValueError):
                unit(v)

    def test_digest_bound_review_only(self):
        result = manifest(self.audit(), self.reviews)
        self.assertEqual(result["status"], "proposed")
        self.assertEqual(result["summary"]["reviewed"], 5)
        self.assertEqual(result["summary"]["unreviewed"], 13)
        self.assertEqual([r["id"] for r in result["records"]], ["d", "g"])
        self.assertNotIn("reviewer", result)
        self.pool["run_id"] = "changed"
        with self.assertRaisesRegex(ValueError, "does not match"):
            manifest(self.audit(), self.reviews)

    def test_no_promotion_from_rejected_refresh_pending_or_exact(self):
        for key in ("a", "b", "pending", "n", "unknown", "g"):
            decisions = copy.deepcopy(self.reviews)
            decisions["records"][0]["id"] = key
            with self.subTest(key=key), self.assertRaises(ValueError):
                manifest(self.audit(), decisions)

    def test_shared_leader_needs_explicit_review(self):
        self.reviews["records"][3].update(decision="propose")
        with self.assertRaisesRegex(ValueError, "semantic overlap"):
            manifest(self.audit(), self.reviews)
        self.reviews["records"][3]["reason"] = "distinct-after-review"
        self.assertEqual(manifest(self.audit(), self.reviews)["summary"]["proposed"], 3)


class TestPairs(unittest.TestCase):
    def test_fixed_and_calibrated_thresholds(self):
        seed, joint = calibrate(pairs())["records"]
        self.assertEqual([seed["chosen"], joint["chosen"]], [.9, .8])
        result = seed["holdout"]
        self.assertEqual([result[k] for k in ("tp", "tn", "false_merges", "missed_merges")],
                         [1, 1, 1, 1])
        self.assertEqual(result["f1"], .5)
        self.assertIsNone(joint["calibration"][-1]["precision"])

    def test_holdout_never_selects_threshold(self):
        data = pairs()
        for pair in data["records"][4:]:
            pair["same"] = not pair["same"]
        self.assertNotEqual(digest(data), digest(pairs()))
        for old, new in zip(calibrate(pairs())["records"], calibrate(data)["records"]):
            self.assertEqual(old["calibration"], new["calibration"])
            self.assertEqual(old["chosen"], new["chosen"])

    def test_reversed_pair_or_leaked_family_or_label(self):
        cases = [pairs() for _ in range(5)]
        cases[0]["records"].append(dict(cases[0]["records"][0], left="0b", right="0a"))
        cases[1]["items"][-1]["family"] = "0"
        cases[2]["records"][0]["reviewed_at"] = "2025-01-01T00:00:00Z"
        cases[3]["records"][0]["same"] = 1
        cases[4]["records"] = cases[4]["records"][:4]
        for i, data in enumerate(cases):
            with self.subTest(i=i), self.assertRaises(ValueError):
                calibrate(data)

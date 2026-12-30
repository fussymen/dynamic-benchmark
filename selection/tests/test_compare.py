import unittest

from selection.common import digest, read
from selection.compare import POLICIES, compare, diverse_order
from selection.demo import EXAMPLES, library
from selection.doc import receipt


class TestComparison(unittest.TestCase):
    def setUp(self):
        self.docs = receipt(read(EXAMPLES / "query.json"), read(EXAMPLES / "capture.json"))
        self.pool = library(self.docs)
        self.plan = read(EXAMPLES / "plan.json")
        self.labels = read(EXAMPLES / "objectives.json")
        self.reviews = read(EXAMPLES / "review.json")

    def report(self):
        return compare(self.plan, self.pool, [self.docs], self.labels, self.reviews)

    def test_same_input_same_budget_nested_queues(self):
        result = self.report()
        self.assertEqual((result["eligible"], result["excluded"]), (14, 4))
        self.assertEqual(len(result["records"]), 5 * 3 * len(POLICIES))
        self.assertEqual(result, self.report())
        all_ids = set("abcdefghijklmn")
        queues = {}
        for row in result["records"]:
            seed, policy, budget = row["seed"], row["policy"], row["budget"]
            self.assertEqual(len(set(row["ids"])), min(budget, 14))
            self.assertEqual(row["review_slots"] + row["shortfall"], budget)
            self.assertEqual(row["active"] + row["active_shortfall"], budget)
            self.assertLessEqual(row["proposed"], row["reviewed"])
            self.assertLessEqual(row["reviewed"], row["review_slots"])
            if budget == 20:
                self.assertEqual(set(row["ids"]), all_ids)
                self.assertEqual(row["shortfall"], 6)
                self.assertTrue(row["exhausted"])
                self.assertEqual(row["active"], 10)
                self.assertEqual(row["reviewed"], 5)
                self.assertEqual(row["proposed"], 2)
            else:
                self.assertFalse(row["exhausted"])
            prev = queues.get((seed, policy), [])
            self.assertEqual(row["ids"][:len(prev)], prev)
            queues[seed, policy] = row["ids"]

    def test_priority_and_ablation(self):
        rows = [r for r in self.report()["records"] if r["seed"] == 3]
        small = {r["policy"]: r for r in rows if r["budget"] == 3}
        self.assertEqual(small["novelty"]["mean_novelty"], 1.)
        self.assertEqual(small["random"]["ids"], ["j", "b", "d"])
        self.assertEqual(set(small["latest"]["ids"]), set("ghi"))
        self.assertEqual(small["balanced"]["categories"], 3)
        self.assertNotEqual(small["seed_only"]["ids"], small["novelty"]["ids"])
        self.assertNotEqual(small["recent_base"]["ids"], small["novelty"]["ids"])
        large = next(r for r in rows if r["budget"] == 6 and r["policy"] == "novelty")
        self.assertEqual(large["ids"], ["d", "k", "g", "n", "e", "h"])
        self.assertEqual(large["new_clusters"], 3)
        self.assertEqual(large["new_objectives"], 2)
        self.assertEqual(large["redundancy"], .5)
        self.assertEqual(large["within_redundancy"], 2 / 6)

    def test_diversity_uses_closest_selected_item(self):
        rows = [dict(id=i, seed=v) for i, v in (
            ("x", (1, 0)), ("b", (-.8, .6)), ("c", (0, -1)), ("a", (-1, 0)))]
        self.assertEqual(diverse_order(rows, 3), ["x", "a", "c"])

    def test_diagnostics_check_partition_and_route_separately(self):
        diag = self.report()["pool_diagnostics"]
        self.assertEqual(diag["within_batch"], dict(pairs=91, true_merges=4,
                                                   false_merges=1, missed_merges=1))
        self.assertEqual(diag["against_base"], dict(pairs=42, true_merges=3,
                                                   false_merges=1, missed_merges=0))
        self.assertEqual(diag["active_with_old_objective"], 1)
        self.assertEqual(diag["non_active_with_new_objective"], 2)

    def test_seed_paired_summary(self):
        result = self.report()
        summary = next(r for r in result["summary"] if r["budget"] == 6 and r["policy"] == "novelty")
        self.assertEqual(summary["seeds"], 5)
        self.assertEqual(summary["mean"]["new_objectives"], 2.)
        self.assertAlmostEqual(summary["mean_delta_vs_random"]["new_objectives"], -2.2)
        self.assertAlmostEqual(summary["mean_delta_vs_random"]["new_clusters"], -.4)

    def test_documented_synthetic_table(self):
        text = (EXAMPLES.parent / "README.md").read_text(encoding="utf-8")
        for row in self.report()["summary"]:
            if row["budget"] == 6:
                m = row["mean"]
                line = (f"| {row['policy']} | {m['mean_novelty']:.3f} | {m['new_clusters']:.1f} | "
                        f"{m['new_objectives']:.1f} | {m['redundancy']:.1%} | {m['active']:.1f} | "
                        f"{m['reviewed']:.1f} |")
                self.assertIn(line, text)

    def test_labels_and_reviews_are_not_ranking_features(self):
        with_labels = self.report()
        for row in self.labels["records"]:
            row["objective"] = "same"
        different = self.report()
        self.labels = self.reviews = None
        without = self.report()
        self.assertIsNone(without["pool_diagnostics"])
        for a, b, c in zip(with_labels["records"], different["records"], without["records"]):
            self.assertEqual(a["ids"], b["ids"])
            self.assertEqual(a["ids"], c["ids"])
            self.assertEqual(b["new_objectives"], 0)
            self.assertIsNone(c["new_objectives"])
            self.assertIsNone(c["reviewed"])
            self.assertIsNone(c["proposed"])

    def test_missing_mixed_or_duplicate_labels_rejected(self):
        for change in (dict(kind="adjudicated"), dict(source_digest=""),
                       dict(records=self.labels["records"][1:]),
                       dict(records=self.labels["records"] * 2)):
            with self.assertRaises(ValueError):
                compare(self.plan, self.pool, [self.docs], {**self.labels, **change})

    def test_pool_and_plan_are_bound(self):
        for change in (dict(budgets=[]), dict(seeds=[0, 0]), dict(budgets=[-1]), dict(seeds=[True]),
                       dict(dataset_version="v2"), dict(policy="custom")):
            with self.assertRaises(ValueError):
                compare({**self.plan, **change}, self.pool, [self.docs])
        self.pool["records"][0]["screen"] = "pending"
        with self.assertRaisesRegex(ValueError, "experiment pool mismatch"):
            self.report()

    def test_eligible_order_does_not_drive_ties(self):
        self.labels = self.reviews = None
        before = self.report()
        self.pool["records"].reverse()
        self.pool["references"].reverse()
        self.plan["source_digest"] = digest(self.pool)
        self.assertEqual(before["records"], self.report()["records"])

    def test_zero_budget_and_no_eligible_rows(self):
        self.labels = self.reviews = None
        self.plan["budgets"] = [0]
        for row in self.report()["records"]:
            self.assertFalse(row["exhausted"])
            self.assertEqual(row["ids"], [])
            self.assertIsNone(row["mean_novelty"])
            self.assertIsNone(row["redundancy"])
        self.plan["budgets"] = [3]
        self.pool["records"] = self.pool["records"][-4:]
        self.plan["source_digest"] = digest(self.pool)
        for row in self.report()["records"]:
            self.assertTrue(row["exhausted"])
            self.assertEqual(row["shortfall"], 3)
            self.assertEqual(row["new_clusters"], 0)
            self.assertIsNone(row["within_redundancy"])

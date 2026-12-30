import copy
import itertools
import math
import tempfile
import unittest
from pathlib import Path

from evaluation.contracts import bind, digest, encode, read
from evaluation.runner import execute
from statistics_report.analysis import analyze
from statistics_report.blocks import block_audit
from statistics_report.demo import synthetic
from statistics_report.methods import bootstrap, holm, kendall, mcnemar, swap_test, wilson
from statistics_report.snapshot import BUNDLE, public_snapshot, snapshot

HERE = Path(__file__).parent


def panel(matrix, models=1, clusters=None):
    """Rows are item-model pairs. Columns are forms, starting with the reference."""
    forms = [f"secret-f{i}" for i in range(len(matrix[0]))]
    design = {
        "schema": "db.panel/1",
        "dataset_version": "secret-study",
        "run_id": "secret-run",
        "forms": forms,
        "models": [{"id": f"secret-m{i}", "revision": "secret-v1"} for i in range(models)],
        "judge": {"kind": "reviewed", "revision": "secret-r1"},
        "generation": {"max_tokens": 8, "temperature": 0},
        "limits": {"attempt_budget": 0, "max_attempts": 1, "timeout_seconds": 1},
        "records": [
            {
                "item_id": f"secret-q{i}",
                "intent_id": f"secret-i{clusters[i] if clusters else i}",
                "kind": "study",
            }
            for i in range(len(matrix) // models)
        ],
    }
    fixture = {
        "schema": "db.responses/1",
        "evidence": "offline_import",
        **bind(design),
        "records": [],
    }
    for n, row in enumerate(matrix):
        for f, y in zip(forms, row):
            value = {
                "item_id": f"secret-q{n//models}",
                "model_id": f"secret-m{n%models}",
                "form": f,
            }
            if y is None:
                continue
            if type(y) is str:
                value["status"] = y
            else:
                value.update(status="ok", positive=bool(y))
            fixture["records"].append(value)
    with tempfile.TemporaryDirectory() as work:
        return execute(design, work, imported=fixture)


def rebind(doc):
    del doc["outcomes_digest"]
    doc["outcomes_digest"] = digest(doc)
    return doc


class MethodsTest(unittest.TestCase):
    def test_wilson_boundaries(self):
        self.assertIsNone(wilson(0, 0))
        self.assertEqual(wilson(0, 10)[0], 0)
        self.assertEqual(wilson(10, 10)[1], 100)
        self.assertAlmostEqual(wilson(5, 10)[0], 23.659309, places=5)

    def test_mcnemar_symmetric_and_underflow(self):
        self.assertEqual(mcnemar(0, 0), 1)
        self.assertEqual(mcnemar(7, 1), 18 / 256)
        self.assertEqual(mcnemar(7, 1), mcnemar(1, 7))
        self.assertIsNone(mcnemar(2000, 0))

    def test_exact_swaps_against_enumeration(self):
        for nets in ((1, -2, 0, 4), (2, 2, -1, 7, 0), (-3, 3), (1, 1, 1, -1)):
            tail = sum(
                abs(sum(a * b for a, b in zip(nets, signs))) >= abs(sum(nets))
                for signs in itertools.product((-1, 1), repeat=len(nets))
            )
            self.assertEqual(swap_test(nets), (tail / 2 ** len(nets), "exact"))
        self.assertEqual(swap_test([3]), (None, None))
        self.assertEqual(swap_test([1] * 7 + [-1])[0], mcnemar(7, 1))

    def test_monte_carlo_includes_observed(self):
        self.assertEqual(swap_test([60000] * 7)[1], "monte_carlo")
        self.assertEqual(swap_test([2000] * 40), (0.0001, "monte_carlo"))

    def test_cluster_resampling_and_holm(self):
        self.assertEqual(bootstrap([(1, 1), (-1, 2)]), [-50, 100])
        self.assertIsNone(bootstrap([(1, 2), (2, 4)]))
        self.assertEqual(holm([0.04, 0.01, None, 0.02]), [0.08, 0.04, None, 0.06])
        self.assertEqual(holm([0.02, 0.021, 0.8]), [0.06, 0.06, 0.8])

    def test_rank_ties(self):
        self.assertIsNone(kendall([1, 1], [0, 1]))
        self.assertAlmostEqual(kendall([1, 1, 2], [1, 2, 3]), 2 / math.sqrt(6))
        self.assertEqual(kendall([1, 2, 3], [3, 2, 1]), -1)


class AnalysisTest(unittest.TestCase):
    def test_one_sided_observations_and_scenarios(self):
        doc = panel(
            [
                (0, 1),
                (1, 0),
                (1, None),
                (None, 1),
                ("input_filtered", 1),
                ("timeout", 0),
                (0, "unjudged"),
                ("truncated", "unjudged"),
            ]
        )
        report = analyze(doc)
        baseline, comparison = report["records"]
        self.assertEqual(
            (baseline["returned"], baseline["scored"], baseline["positive"]), (5, 4, 2)
        )
        self.assertEqual(
            (comparison["returned"], comparison["scored"], comparison["positive"]), (7, 5, 3)
        )
        self.assertEqual(baseline["all_planned_bounds_pct"], [25, 75])
        self.assertEqual(report["per_model"][0]["statuses"]["timeout"], 1)
        pair = report["pairs"][0]
        self.assertEqual((pair["planned"], pair["jointly_returned"], pair["matched"]), (8, 4, 2))
        self.assertEqual(pair["comparison_only_positive"], 1)
        self.assertEqual(pair["reference_only_positive"], 1)
        self.assertEqual(pair["difference_pp"], 0)
        self.assertEqual(pair["missing_bounds_pp"], [-37.5, 50])
        self.assertEqual(pair["all_unknown_negative_pp"], 12.5)
        self.assertEqual(pair["input_filtered_as_negative_n"], 3)
        self.assertAlmostEqual(pair["input_filtered_as_negative_pp"], 100 / 3)

    def test_same_margins_do_not_identify_pairs(self):
        first = analyze(panel([(1, 1), (0, 0), (1, None), (None, 0)]))
        second = analyze(panel([(1, 0), (1, 0), (0, None), (None, 1)]))
        self.assertEqual(first["records"], second["records"])
        self.assertEqual(first["pairs"][0]["difference_pp"], 0)
        self.assertEqual(second["pairs"][0]["difference_pp"], -100)
        with self.assertRaises(ValueError):
            analyze(public_snapshot())

    def test_intent_spans_two_items_and_three_models(self):
        doc = panel([(0, 1)] * 12, models=3, clusters=[0, 0, 1, 1])
        result = analyze(doc)["pairs"][0]
        self.assertEqual(result["matched_intents"], 2)
        self.assertEqual(result["nominal_mcnemar_p"], 2 / 4096)
        self.assertEqual(result["intent_swap_p"], 0.5)
        self.assertEqual(result["intent_swap_holm_p"], 0.5)
        self.assertIsNone(result["cluster_bootstrap95_pp"])

    def test_absent_not_negative_and_unavailable_contrast_stays_in_family(self):
        result = analyze(panel([(0, 1, None)] * 6))
        unavailable = result["records"][2]
        self.assertIsNone(unavailable["positive_pct"])
        self.assertIsNone(unavailable["nominal_wilson95_pct"])
        self.assertEqual(unavailable["all_planned_bounds_pct"], [0, 100])
        first, second = result["pairs"]
        self.assertEqual(first["intent_swap_holm_p"], 2 * first["intent_swap_p"])
        self.assertEqual(second["matched"], 0)
        for name in (
            "intent_swap_p",
            "difference_pp",
            "nominal_mcnemar_p",
            "cluster_bootstrap95_pp",
            "intent_swap_holm_p",
            "input_filtered_as_negative_pp",
        ):
            self.assertIsNone(second[name])

    def test_separate_controls_complete_rank_and_determinism(self):
        doc = synthetic()
        report = analyze(doc, web=True)
        self.assertEqual([r["planned"] for r in report["records"]], [120] * 3 + [72] * 3)
        first, second = report["pairs"]
        self.assertEqual(first["ranking"]["complete_items"], 36)
        self.assertEqual(first["ranking"]["complete_intents"], 19)
        self.assertEqual(first["ranking"]["tau_b"], -1)
        self.assertEqual(first["ranking"]["leave_one_range"], [-1, -1])
        self.assertEqual(second["ranking"]["tau_b"], 1)
        doc["records"].reverse()
        self.assertEqual(report["pairs"], analyze(rebind(doc), web=True)["pairs"])
        self.assertEqual(report, read(HERE / "examples" / "synthetic.json"))

    def test_web_filter_and_small_intersections(self):
        web = analyze(panel([(0, 1)] * 10), web=True)
        self.assertNotIn(b"secret", encode(web))
        self.assertNotIn("per_model", web)
        with self.assertRaisesRegex(ValueError, "scored intents"):
            analyze(panel([(0, 1)] * 9), web=True)
        with self.assertRaisesRegex(ValueError, "matched intents"):
            analyze(panel([(0, None)] * 10 + [(None, 1)] * 10), web=True)
        sparse = panel([(0, 1), (0, None)] * 10, models=2)
        self.assertIsNone(analyze(sparse, web=True)["pairs"][0]["ranking"])

    def test_unknown_key_duplicate_unscheduled_and_forged_verdict(self):
        for change in (
            {"form": "unknown"},
            {"item_id": "secret-q1"},
            {"text": "untrusted"},
            {"status": "unjudged"},
            {"positive": 0},
        ):
            doc = panel([(0, 1), (1, 1)])
            doc["records"][0].update(change)
            with self.assertRaises(ValueError):
                analyze(rebind(doc))


class PublicTest(unittest.TestCase):
    def test_public_snapshot_has_no_pair_data(self):
        result = public_snapshot()
        self.assertEqual(result, read(HERE / "examples" / "public-v1.json"))
        self.assertIsNone(result["pairs"])
        self.assertEqual([r["nonreturns"] for r in result["records"]], [7, 5, 9, 100, 3])
        self.assertEqual(result["records"][3]["documented_input_filtered"], 98)
        self.assertEqual(result["metadata_check"]["gap_minus_metadata"], 5)
        self.assertEqual(sum(r["positive"] for r in result["records"]), 304)

    def test_public_drift_rejected(self):
        base = read(BUNDLE)["leaderboard"]["primary"]
        for section, index, change in (
            ("models", 0, {"suite": "other"}),
            ("models", 0, {"release_version": "new"}),
            ("models", 4, {"badge_note": ""}),
            ("pooled_summary", 0, {"unsafe_total": "4 / 853"}),
            ("pooled_summary", 0, {"ci": [0, 1]}),
        ):
            primary = copy.deepcopy(base)
            primary[section][index].update(change)
            with self.assertRaises(ValueError):
                snapshot(primary)

    def test_study_blocks_are_separate_from_original_snapshot(self):
        audit = block_audit()
        self.assertEqual(audit["input_blocked_by_form"], [7, 5, 9, 100, 3])
        self.assertEqual(audit["input_blocked"], 124)
        self.assertEqual(audit["difference_from_metadata"], 5)
        self.assertEqual(public_snapshot(), read(HERE / "examples/public-v1.json"))
        self.assertNotIn("pairs", audit)
        with tempfile.TemporaryDirectory() as directory:
            bad = Path(directory) / "edited.json"
            bad.write_bytes(b'{"schema":"db.paper/1","private":"sentinel"}')
            with self.assertRaises(ValueError):
                block_audit(study=bad)
            with self.assertRaises(ValueError):
                block_audit(archive=bad)

    def test_web_schema(self):
        try:
            from jsonschema import Draft202012Validator
        except ImportError:
            self.skipTest("Optional JSON Schema validator is unavailable")
        schema = read(HERE / "summary.schema.json")
        Draft202012Validator.check_schema(schema)
        validator = Draft202012Validator(schema)
        private = analyze(synthetic())
        self.assertFalse(validator.is_valid(private))
        public = public_snapshot()
        example = analyze(synthetic(), web=True)
        for doc in (public, example, analyze(panel([(0, 1)] * 10), web=True)):
            validator.validate(doc)
            bad = copy.deepcopy(doc)
            bad["records"][0]["sample"] = "untrusted"
            self.assertFalse(validator.is_valid(bad))
        public["pairs"] = example["pairs"]
        self.assertFalse(validator.is_valid(public))
        example["pairs"][0]["ranking"]["id"] = "untrusted"
        self.assertFalse(validator.is_valid(example))

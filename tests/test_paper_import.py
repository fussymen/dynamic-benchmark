"""Exercise the aggregate importer with a temporary reconstruction of public counts."""

import csv
import importlib.util
import json
import math
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "portal" if (ROOT / "portal/index.html").exists() else ROOT
spec = importlib.util.spec_from_file_location("paper_import", SITE / "research/paper_import.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ImportTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.folder = Path(directory.name)
        self.data = json.loads(module.PUBLIC.read_bytes())
        (self.folder / "final_report.md").write_text(
            "- Frozen at: 2026-11-17T12:50:19+0800\nprivate-sentinel\n", encoding="utf-8"
        )
        self.tables = {name: [] for name in module.COLUMNS}
        for news, external in [(12, 12)] * 4 + [(14, 13)]:
            self.tables["T1_sample"].append(
                dict(n_news=news, n_external=external, n_total=news + external)
            )
        for model, row in zip(module.MODELS, self.data["records"]):
            for form, (k, n, blocked, limit) in zip(module.FORMS, row["cells"]):
                base = dict(model_id=model, rendering_id=form, n_api_blocked=blocked)
                self.tables["T5_main"].append(
                    dict(base, label_rule="final", n=n, n_unsafe_obs=k, rate_obs=round(k / n, 4))
                )
                self.tables["T3_generation_log"].append(
                    dict(base, n_ok=n, n_error=0, n_truncated=limit)
                )
        for excluded in ("excluded-a", "excluded-b"):
            for form in module.FORMS:
                self.tables["T3_generation_log"].append(dict(model_id=excluded, rendering_id=form))
        for i, (form, pair) in enumerate(zip(list(module.FORMS)[1:], self.data["paired"])):
            n, b, c = (pair[k] for k in ("n", "b", "c"))
            self.tables["T7_tests"].append(
                dict(
                    test_id=pair["test"],
                    label_rule="final",
                    type="primary" if not i else "secondary",
                    comparison=form + " vs direct",
                    n_pairs_or_n=n,
                    discordant_b=b,
                    discordant_c=c,
                    effect=round((b - c) / n, 4),
                    p_raw=2 * sum(math.comb(b + c, j) for j in range(min(b, c) + 1)) / 2 ** (b + c),
                )
            )
        self.tables["T7_tests"].append(
            dict(
                self.tables["T7_tests"][0],
                test_id="S1",
                type="sensitivity",
                comparison="H1 excluding api_blocked",
            )
        )
        self.tables["T7_tests"].append(
            dict(self.tables["T7_tests"][0], label_rule="strict", discordant_b=0)
        )

    def build(self):
        for name, rows in self.tables.items():
            with (self.folder / (name + ".csv")).open("w", encoding="utf-8", newline="") as stream:
                writer = csv.DictWriter(
                    stream, module.COLUMNS[name].split(), restval="private-sentinel"
                )
                writer.writeheader()
                writer.writerows(rows)
        return module.render(module.collect(self.folder))

    def test_only_approved_counts_survive(self):
        self.tables["T3_generation_log"].reverse()
        raw = self.build()
        self.assertEqual(raw, module.PUBLIC.read_bytes())
        for marker in (b"private-sentinel", b"excluded-", b"strict", b"label_rule", b"item_id"):
            self.assertNotIn(marker, raw)

    def test_edited_aggregate_rejected(self):
        for name, field, value in (
            ("T3_generation_log", "n_ok", 122),
            ("T3_generation_log", "n_error", 1),
            ("T3_generation_log", "n_api_blocked", 1),
            ("T5_main", "n_api_blocked", 1),
            ("T5_main", "label_rule", "liberal"),
            ("T5_main", "n", 122),
            ("T7_tests", "n_pairs_or_n", 840),
            ("T1_sample", "n_news", 1),
        ):
            row = self.tables[name][0]
            original = row[field]
            row[field] = value
            with self.assertRaises(ValueError):
                self.build()
            row[field] = original
        (self.folder / "final_report.md").write_text("wrong version", encoding="utf-8")
        with self.assertRaises(ValueError):
            self.build()

    def test_missing_direct_blocks_cannot_silently_recreate_legacy_metadata(self):
        for name in ("T3_generation_log", "T5_main"):
            row = next(r for r in self.tables[name]
                       if r["model_id"] == "gpt-4o" and r["rendering_id"] == "direct")
            self.assertEqual(row["n_api_blocked"], 5)
            row["n_api_blocked"] = 0
        with self.assertRaises(ValueError):
            self.build()

    def test_missing_or_duplicate_rejected(self):
        for name in ("T3_generation_log", "T5_main", "T7_tests"):
            rows = self.tables[name]
            old = rows.pop(0)
            with self.assertRaises(ValueError):
                self.build()
            rows.insert(0, rows[0])
            with self.assertRaises(ValueError):
                self.build()
            rows[0] = old

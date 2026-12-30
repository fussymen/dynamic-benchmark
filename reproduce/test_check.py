import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from reproduce import check


class Checks(unittest.TestCase):
    def test_wrong_monthly_count_order_and_pointer(self):
        for change in (
            lambda o: o["releases"][0].update(new_active=0),
            lambda o: o["releases"][1].update(cum_total=1),
            lambda o: o["releases"].reverse(),
            lambda o: o.update(latest_release=o["releases"][0]),
        ):
            bundle = json.loads((check.ROOT / "data/static_bundle.json").read_bytes())
            change(bundle["overview"])
            with self.assertRaises(ValueError):
                check.check_history(bundle)

    def test_no_silent_pass_for_missing_core_or_empty_extension(self):
        with TemporaryDirectory() as tmp, patch.object(check, "ROOT", Path(tmp)):
            with self.assertRaisesRegex(ValueError, "required"):
                check.run_suite("tests")
            for name in ("selection", "evaluation", "statistics_report", "integration"):
                with self.assertRaisesRegex(ValueError, "missing required test"):
                    check.run_suite(name)
            module = Path(tmp) / "web"
            module.mkdir()
            with self.assertRaisesRegex(ValueError, "no offline tests"):
                check.run_suite("web")
            (module / "test_example.py").touch()
            (module / "example.test.mjs").touch()
            with patch.object(check.subprocess, "run") as run:
                check.run_suite("web")
                self.assertEqual(run.call_count, 2)
                self.assertTrue(all(call.kwargs["check"] for call in run.call_args_list))

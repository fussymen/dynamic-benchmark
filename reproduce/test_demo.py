from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from reproduce import demo


def cli(*args, check=True):
    return subprocess.run([sys.executable, "-X", "utf8", "-B", "-m", "reproduce", *args],
                          cwd=demo.ROOT, capture_output=True, check=check)


class Reproduction(unittest.TestCase):
    def test_default_and_explicit_demo_match_from_fresh_state(self):
        first = cli().stdout
        self.assertEqual(first, cli("demo").stdout)
        result = json.loads(first)
        self.assertEqual(result, json.loads(demo.EXPECTED.read_bytes()))
        self.assertEqual([v["cumulative"] for v in result["inventory"]], [2, 3])
        self.assertEqual([r["total"] for r in result["boolean_replay"]], [4, 6])
        self.assertEqual([r["panel_total"] for r in result["boolean_replay"]], [4, 4])

    def test_refuse_to_overwrite_and_emit_utf8_json(self):
        with TemporaryDirectory() as tmp:
            name = Path(tmp) / "result.json"
            result = cli("demo", "--output", name)
            self.assertEqual(result.stdout, b"")
            before = name.read_bytes()
            self.assertEqual(before, cli().stdout)
            self.assertNotEqual(cli("prepare", "--output", name, check=False).returncode, 0)
            self.assertEqual(before, name.read_bytes())

    def test_kit_matches_docker_allowlist_and_result(self):
        kit = json.loads(cli("prepare").stdout)
        allowed = (demo.ROOT / ".dockerignore").read_text(encoding="utf-8").splitlines()
        self.assertEqual(allowed, ["**", *["!" + path for path in demo.KIT]])
        self.assertEqual(kit["status"], "local-draft")
        self.assertEqual(kit["result_digest"], sha256(cli().stdout).hexdigest())
        self.assertEqual([r["path"] for r in kit["records"]], sorted(demo.KIT))
        for item in kit["records"]:
            data = (demo.ROOT / item["path"]).read_bytes()
            self.assertNotIn(b"\r\n", data, item["path"])
            self.assertEqual(item["sha256"], sha256(data).hexdigest())

    def test_mismatched_golden_fails_closed(self):
        with TemporaryDirectory() as tmp:
            expected = Path(tmp) / "expected.json"
            expected.write_bytes(b"{}")
            with patch.object(demo, "EXPECTED", expected), self.assertRaisesRegex(ValueError, "changed"):
                demo.run(prepare=True)

    def test_explicit_registry_and_suite_dispatch(self):
        cli("check", "data")
        with TemporaryDirectory() as tmp:
            db = Path(tmp) / "test.sqlite"
            args = ("registry", "register", "--db", db, "registry/examples/01.json")
            self.assertNotEqual(cli(*args, check=False).returncode, 0)
            self.assertFalse(db.exists())
            wrong = cli(*args, "--approval", "registry/examples/02.approval.json", check=False)
            self.assertNotEqual(wrong.returncode, 0)
            self.assertFalse(db.exists())
            cli(*args, "--approval", "registry/examples/01.approval.json")
            result = json.loads(cli("registry", "snapshot", "--db", db).stdout)
            self.assertEqual(result["dataset_version"], "demo-0001")
            missing = cli("registry", "snapshot", "--db", db, "--version", "demo-0002", check=False)
            self.assertNotEqual(missing.returncode, 0)
            self.assertEqual(missing.stdout, b"")

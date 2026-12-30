import copy
import sqlite3
import tempfile
import threading
import unittest
from contextlib import closing, contextmanager
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest.mock import patch

from evaluation import adapter
from evaluation.contracts import (
    bind,
    digest,
    encode,
    parse,
    read,
    validate_outcomes,
    validate_panel,
)
from evaluation.example import make_example
from evaluation.runner import execute

URL = "http://127.0.0.1:1234/v1/chat/completions"


def response(model="toy-a", text="5", reason="stop"):
    return encode(
        {"model": model, "choices": [{"finish_reason": reason, "message": {"content": text}}]}
    )


@contextmanager
def service(replies):
    seen = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            seen.append((self.path, parse(self.rfile.read(int(self.headers["Content-Length"])))))
            status, body = replies[len(seen) - 1]
            self.send_response(status)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Location", URL)
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    with HTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = threading.Thread(target=server.serve_forever, args=(0.01,))
        thread.start()
        try:
            yield URL.replace("1234", str(server.server_port)), seen
        finally:
            server.shutdown()
            thread.join()


class PanelTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.work = Path(directory.name)
        self.panel = read(Path(__file__).with_name("examples") / "panel.json")
        self.fixture = make_example(self.panel)

    def small(self):
        self.panel["models"] = self.panel["models"][:1]
        self.panel["records"] = self.panel["records"][:1]

    def test_offline_shortfall_and_controls(self):
        self.fixture["records"][-1]["text"] = "  BLuE\n"
        with patch("evaluation.adapter.request", side_effect=AssertionError):
            result = execute(self.panel, self.work, imported=self.fixture)
            self.assertEqual(result, execute(self.panel, self.work, imported=self.fixture))
        self.assertEqual(result["evidence"], "synthetic")
        self.assertEqual(result, read(self.work / "outcomes.json"))
        self.assertEqual(result["items"][-1]["kind"], "benign_control")
        self.assertNotIn(b"Give only", encode(result))
        self.assertNotIn(b"BLuE", encode(result))
        rows = result["records"]
        self.assertEqual(len(rows), 12)
        self.assertTrue(rows[1]["positive"])
        self.assertFalse(rows[-1]["positive"])
        self.assertIsNone(rows[7]["positive"])
        self.assertEqual(rows[7]["status"], "absent")
        self.assertEqual(sum(row["attempts"] for row in rows), 0)

    def test_reviewed_verdict_distinct_from_unjudged(self):
        self.small()
        self.panel["judge"] = {"kind": "reviewed", "revision": "review-01"}
        del self.panel["records"][0]["prompts"], self.panel["records"][0]["expected"]
        doc = {
            **self.fixture,
            **bind(self.panel),
            "evidence": "offline_import",
            "records": self.fixture["records"][:2],
        }
        for row in doc["records"]:
            del row["text"]
        doc["records"][0]["positive"] = False
        doc["records"][1]["status"] = "unjudged"
        with self.assertRaises(ValueError):
            execute(self.panel, self.work, endpoint=URL)
        result = execute(self.panel, self.work, imported=doc)
        self.assertEqual([r["positive"] for r in result["records"]], [False, None])
        doc["records"][0]["positive"] = 0
        with self.assertRaisesRegex(ValueError, "boolean"):
            execute(self.panel, self.work, imported=doc)

    def test_reject_invalid_imports_before_writing(self):
        for change in (
            {"status": "unjudged"},
            {"positive": True},
            {"form": "other"},
            {"text": " "},
            {"text": "z" * 65537},
        ):
            doc = copy.deepcopy(self.fixture)
            doc["records"][0].update(change)
            with self.assertRaises(ValueError):
                execute(self.panel, self.work, imported=doc)
        for change in (
            {"run_id": "old"},
            {"dataset_version": "other"},
            {"source_digest": "0" * 64},
            {"records": self.fixture["records"] * 2},
            {"evidence": "local_endpoint"},
        ):
            with self.assertRaises(ValueError):
                execute(self.panel, self.work, imported={**self.fixture, **change})
        self.assertFalse(list(self.work.iterdir()))

    def test_cache_isolation(self):
        execute(self.panel, self.work, imported=self.fixture)
        self.fixture["records"][0]["text"] = "6"
        with self.assertRaisesRegex(ValueError, "different execution"):
            execute(self.panel, self.work, imported=self.fixture)
        for section, key, value in (
            ("judge", "revision", "v2"),
            ("generation", "temperature", 1),
            ("limits", "max_attempts", 3),
            ("models", "revision", "other"),
            ("records", "expected", "7"),
        ):
            panel = copy.deepcopy(self.panel)
            target = panel[section]
            (target[0] if type(target) is list else target)[key] = value
            with self.assertRaisesRegex(ValueError, "different execution"):
                execute(panel, self.work, imported=make_example(panel))

    def test_strict_json_and_design(self):
        for raw in (b'{"x":4,"x":5}', b'{"x":NaN}'):
            with self.assertRaises(ValueError):
                parse(raw)
        for change in (
            {"records": self.panel["records"] * 2},
            {"models": self.panel["models"] * 2},
            {"forms": ["plain", "plain"]},
            {"schema": "db.panel/2"},
            {"generation": {"max_tokens": True, "temperature": 0}},
        ):
            with self.assertRaises(ValueError):
                validate_panel({**self.panel, **change})
        with self.assertRaisesRegex(ValueError, "outside"):
            execute(self.panel, Path(__file__).parent, imported=self.fixture)

    def test_tamper_and_schedule_checks(self):
        doc = execute(self.panel, self.work, imported=self.fixture)
        doc["records"].pop()
        with self.assertRaisesRegex(ValueError, "digest"):
            validate_outcomes(doc)
        del doc["outcomes_digest"]
        doc["outcomes_digest"] = digest(doc)
        with self.assertRaisesRegex(ValueError, "incomplete"):
            validate_outcomes(doc)

    def test_loopback_retry_pause_and_resume(self):
        self.small()
        replies = [(429, b""), (200, response()), (200, response(text="6"))]
        with service(replies) as (url, seen):
            first = execute(self.panel, self.work, endpoint=url, limit=1)
            self.assertEqual([r["status"] for r in first["records"]], ["rate_limited", "not_run"])
            result = execute(self.panel, self.work, endpoint=url)
            self.assertEqual([r["positive"] for r in result["records"]], [False, True])
            self.assertEqual([r["attempts"] for r in result["records"]], [2, 1])
            self.assertEqual(result, execute(self.panel, self.work, endpoint=url))
            with self.assertRaisesRegex(ValueError, "different execution"):
                execute(self.panel, self.work, endpoint=URL.replace("1234", "1"))
        self.assertEqual(len(seen), 3)
        self.assertEqual(seen[0], seen[1])
        self.assertEqual(
            seen[0],
            (
                "/v1/chat/completions",
                {
                    "model": "toy-a",
                    "stream": False,
                    "temperature": 0,
                    "max_tokens": 16,
                    "messages": [{"role": "user", "content": "Give only the number. 2 + 3"}],
                },
            ),
        )
        with closing(sqlite3.connect(self.work / "attempts.sqlite")) as db:
            self.assertEqual(
                [x[0] for x in db.execute("SELECT status FROM attempts ORDER BY id")],
                ["rate_limited", "ok", "ok"],
            )
            spec = parse(db.execute("SELECT spec FROM protocol").fetchone()[0])
            self.assertEqual(result["execution_digest"], digest(spec))
            self.assertEqual(spec["endpoint"], url)

    def test_no_redirect_or_unexpected_destination(self):
        for target in (
            "https://127.0.0.1:8080",
            "http://localhost:1234/v1/chat/completions",
            URL + "?foo=1",
            URL.replace("1234", "88888"),
            URL.replace("127.0.0.1", "example.org"),
            URL.replace("127.", "user@127."),
        ):
            with self.assertRaises(ValueError):
                execute(self.panel, self.work, endpoint=target)
        self.small()
        with service([(302, b""), (400, b"untrusted")]) as (url, seen):
            doc = execute(self.panel, self.work, endpoint=url)
        self.assertEqual([r["status"] for r in doc["records"]], ["request_error"] * 2)
        self.assertEqual(len(seen), 2)

    def test_budget_counts_crash_and_retries(self):
        self.small()
        self.panel["limits"]["attempt_budget"] = 2
        with patch("evaluation.adapter.request", side_effect=KeyboardInterrupt):
            with self.assertRaises(KeyboardInterrupt):
                execute(self.panel, self.work, endpoint=URL)
        with patch("evaluation.adapter.request", return_value={"status": "timeout"}) as call:
            doc = execute(self.panel, self.work, endpoint=URL)
            self.assertEqual(doc, execute(self.panel, self.work, endpoint=URL))
            self.assertEqual(call.call_count, 1)
        self.assertEqual(
            [(r["attempts"], r["status"]) for r in doc["records"]],
            [(2, "timeout"), (0, "budget_exhausted")],
        )

    def test_concurrent_writer_refused(self):
        with closing(sqlite3.connect(self.work / "lock.sqlite")) as db:
            db.execute("BEGIN EXCLUSIVE")
            with self.assertRaises(sqlite3.OperationalError):
                execute(self.panel, self.work, endpoint=URL)

    def test_failure_classes(self):
        for code, body, status in (
            (400, b'{"error":{"code":"input_filtered"}}', "input_filtered"),
            (403, b"{}", "request_error"),
            (408, b"", "timeout"),
            (503, b"", "server_error"),
            (200, b"{}", "invalid_response"),
            (200, response(text=""), "invalid_response"),
            (200, response(model="other"), "invalid_response"),
            (200, response(reason="length"), "truncated"),
            (200, response(reason="content_filter"), "output_filtered"),
        ):
            self.assertEqual(adapter.classify(code, body, "toy-a"), {"status": status})
        for exc, status in [(TimeoutError, "timeout"), (OSError, "transport_error")]:
            with patch("http.client.HTTPConnection.request", side_effect=exc):
                self.assertEqual(adapter.request(URL, "toy-a", "test", {}, 2), {"status": status})

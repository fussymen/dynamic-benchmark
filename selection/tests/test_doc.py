import json
from io import BytesIO
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

from selection import doc
from selection.common import digest, parse, read, save


class TestDoc(unittest.TestCase):
    def setUp(self):
        here = Path(__file__).parents[1] / "examples"
        self.plan = read(here / "query.json")
        self.archive = read(here / "capture.json")
        self.body = self.archive["response"]
        self.rows = self.body["articles"]

    def replay(self):
        self.archive["response_digest"] = digest(self.body)
        return doc.receipt(self.plan, self.archive)

    def test_funnel_and_minimal_output(self):
        result = self.replay()
        self.assertEqual(result["excluded"], dict(incomplete=1, other_language=1,
                                                 outside_window=1, repeat_url=1))
        self.assertTrue(result["cap_reached"])
        self.assertEqual(result["returned"], 8)
        self.assertEqual(len(result["records"]), 4)
        self.assertEqual(min(r["seen_at"] for r in result["records"]), "2025-02-02T00:00:00Z")
        self.assertNotIn("example.org", json.dumps(result))
        self.assertNotIn("Library loans", json.dumps(result))
        self.rows.reverse()
        self.assertEqual(self.replay()["records"], result["records"])

    def test_request_is_fixed_and_escaped(self):
        self.plan["query"] = "libraries &mode=anything"
        url = urlsplit(doc.request_url(self.plan))
        params = parse_qs(url.query)
        self.assertEqual(url.netloc, "api.gdeltproject.org")
        self.assertEqual(params["mode"], ["artlist"])
        self.assertEqual(params["query"], [self.plan["query"]])
        self.assertEqual(params["startdatetime"], ["20250201000000"])
        for change in ({"max_records": True}, {"max_records": 251}, {"end": self.plan["start"]},
                       {"start": "2025-02-30T00:00:00Z"}, {"format": "GKG"}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                doc.request_url({**self.plan, **change})

    def test_wrong_input_is_not_an_empty_search(self):
        for wrong in ({"records": []}, {"events": []}, {"articles": None}, {"GKG": []}):
            with self.subTest(wrong=wrong), self.assertRaises(ValueError):
                doc.receipt(self.plan, dict(self.archive, response=wrong, response_digest=digest(wrong)))
        self.rows.clear()
        self.assertEqual(self.replay()["returned"], 0)

    def test_bounds_and_invalid_metadata(self):
        row = self.rows[0]
        self.rows[:] = [dict(row, seendate="20250201T000000Z"), dict(row, url="file:///x"),
                        dict(row, url="https://user@example.org/test"), dict(row, title=" "),
                        dict(row, seendate="20250231T000000Z")]
        result = self.replay()
        self.assertEqual(result["excluded"], dict(bad_time=1, incomplete=1, bad_url=2))
        self.assertEqual(len(result["records"]), 1)

    def test_query_body_and_origin_binding(self):
        for change in ({"kind": "live"}, {"plan_digest": ""}, {"response_digest": ""},
                       {"retrieved_at": self.plan["start"]}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                doc.receipt(self.plan, {**self.archive, **change})

    def test_bad_json_and_overwrite(self):
        for bad in (b'{"a":1,"a":1}', b'[NaN]', b'\xff'):
            with self.assertRaises(ValueError):
                parse(bad)
        with tempfile.TemporaryDirectory() as state:
            path = Path(state) / "example"
            save(path, self.plan)
            with self.assertRaises(FileExistsError):
                save(path, self.archive)
            self.assertEqual(read(path), self.plan)

    @patch("selection.doc.build_opener")
    def test_one_request_and_persistent_cooldown(self, opener):
        with tempfile.TemporaryDirectory() as state, patch("time.time", return_value=1800000000):
            op = opener.return_value.open
            op.side_effect = HTTPError("url", 429, "limit", {"Retry-After": "7200"}, BytesIO())
            with self.assertRaisesRegex(ValueError, "429"):
                doc.fetch(self.plan, state)
            self.assertEqual((Path(state) / "doc.next").read_text(), "1800007200")
            with self.assertRaisesRegex(ValueError, "on hold"):
                doc.fetch(self.plan, state)
            op.assert_called_once()
            self.assertEqual(doc.retry_at("Sun, 06 Nov 1994 08:49:37 GMT", 0), 784111777)

    @patch("selection.doc.build_opener")
    def test_no_fallback_after_transport_or_payload_errors(self, opener):
        for error in (TimeoutError(), HTTPError("url", 302, "redirect", {}, None), None):
            with self.subTest(error=error), tempfile.TemporaryDirectory() as state:
                opener.return_value.open.side_effect = error
                reply = opener.return_value.open.return_value.__enter__.return_value
                reply.status, reply.read.return_value = 200, b"<html>"
                with self.assertRaises(ValueError):
                    doc.fetch(self.plan, state)
                self.assertTrue((Path(state) / "doc.next").exists())
        self.assertEqual(opener.return_value.open.call_count, 3)

    @patch("selection.doc.build_opener")
    def test_live_tag_only_for_network_path_and_no_raw_cache(self, opener):
        with tempfile.TemporaryDirectory() as state:
            reply = opener.return_value.open.return_value.__enter__.return_value
            reply.status, reply.read.return_value = 200, json.dumps(self.body).encode()
            self.assertEqual(doc.fetch(self.plan, state)["kind"], "live")
            self.assertEqual([p.name for p in Path(state).iterdir()], ["doc.next"])

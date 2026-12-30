"""Single DOC ArticleList request or offline capture. No article fetch."""

import argparse
import http.client
import math
import time
from collections import Counter
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, build_opener

from .common import check, digest, fields, parse, read, save, sha, stamp, token

ENDPOINT = "https://api.gdeltproject.org/api/v2/doc/doc"
MAX_BYTES = 4 * 1024 * 1024


def request_url(plan):
    fields(plan, "schema dataset_version run_id query start end language max_records")
    check(plan["schema"] == "selection.doc-query/v1", "expected DOC query")
    token(plan["dataset_version"])
    token(plan["run_id"])
    start, end = map(stamp, (plan["start"], plan["end"]))
    check(start < end, "empty query interval")
    limit = plan["max_records"]
    check(type(limit) is int and 1 <= limit <= 250, "invalid article cap")
    token(plan["language"])
    query = plan["query"]
    check(isinstance(query, str) and query.strip() and query.isprintable(), "invalid query")
    return ENDPOINT + "?" + urlencode({
        "mode": "artlist", "format": "json", "query": query, "sort": "dateasc",
        "startdatetime": start.strftime("%Y%m%d%H%M%S"),
        "enddatetime": end.strftime("%Y%m%d%H%M%S"), "maxrecords": limit,
    })


def document(row, plan, retrieved_at):
    if not isinstance(row, dict) or not all(isinstance(row.get(k), str) and row[k].strip()
                                            for k in ("url", "title", "language", "seendate")):
        return "incomplete"
    try:
        seen = datetime.strptime(row["seendate"], "%Y%m%dT%H%M%SZ")
        if seen.strftime("%Y%m%dT%H%M%SZ") != row["seendate"]:
            return "bad_time"
    except ValueError:
        return "bad_time"
    seen_at = seen.isoformat() + "Z"
    if not plan["start"] <= seen_at < plan["end"] or seen_at > retrieved_at:
        return "outside_window"
    if row["language"].casefold() != plan["language"].casefold():
        return "other_language"
    url = row["url"].split("#", 1)[0]
    try:
        parts = urlsplit(url)
        if (parts.scheme not in ("http", "https") or not parts.hostname or parts.username is not None
                or any(c.isspace() for c in url) or not url.isprintable() or parts.port == 0):
            return "bad_url"
    except ValueError:
        return "bad_url"
    return {"source_id": sha(url.encode()), "seen_at": seen_at,
            "title_digest": sha(row["title"].strip().encode())}


def receipt(plan, capture, *, live=False):
    url = request_url(plan)
    fields(capture, "schema kind plan_digest retrieved_at response response_digest")
    check(capture["schema"] == "selection.doc-capture/v1", "expected DOC capture")
    check(capture["kind"] in (("live",) if live else ("synthetic", "archive")), "invalid source")
    check(capture["plan_digest"] == digest(plan), "query mismatch")
    retrieved_at = capture["retrieved_at"]
    check(stamp(retrieved_at) >= stamp(plan["end"]), "incomplete observation interval")
    body = capture["response"]
    check(capture["response_digest"] == digest(body), "response mismatch")
    fields(body, "articles")
    articles = body["articles"]
    check(isinstance(articles, list) and len(articles) <= plan["max_records"], "invalid ArticleList")
    rejected, kept = Counter(), {}
    for row in articles:
        result = document(row, plan, retrieved_at)
        if isinstance(result, str):
            rejected[result] += 1
            continue
        key = result["source_id"]
        if key in kept:
            rejected["repeat_url"] += 1
            # Preserve the earliest observation regardless of response order.
            if (kept[key]["seen_at"], kept[key]["title_digest"]) <= (
                    result["seen_at"], result["title_digest"]):
                continue
        kept[key] = result
    return {
        "schema": "selection.doc-receipt/v1", "dataset_version": plan["dataset_version"],
        "run_id": plan["run_id"], "source_digest": digest(capture), "kind": capture["kind"],
        "request_url": url, "plan": plan, "retrieved_at": retrieved_at,
        "response_digest": capture["response_digest"], "returned": len(articles),
        "cap_reached": len(articles) == plan["max_records"], "excluded": dict(rejected),
        "records": [kept[k] for k in sorted(kept)],
    }


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def retry_at(value, now):
    # A server hint can lengthen, never shorten, the local hold.
    try:
        if value and value.strip().isascii() and value.strip().isdigit():
            return now + int(value.strip())
        when = parsedate_to_datetime(value)
        if when.tzinfo is not None:
            return math.ceil(when.timestamp())
    except (ValueError, TypeError, OverflowError):
        pass
    return now


def fetch(plan, state):
    """One shared private directory per operator. A crash leaves the lock closed."""
    url = request_url(plan)
    check(stamp(plan["end"]).timestamp() <= time.time(), "query has not ended")
    state = Path(state)
    lock, hold = state / "doc.lock", state / "doc.next"
    lock.touch(exist_ok=False)
    now = math.ceil(time.time())
    if hold.exists() and int(hold.read_text(encoding="ascii")) > now:
        lock.unlink()
        raise ValueError("DOC on hold, check doc.next (UTC epoch)")
    delay, hint = 300, None
    try:
        with build_opener(NoRedirect()).open(url, timeout=15) as reply:
            check(reply.status == 200, "unexpected DOC response")
            data = reply.read(MAX_BYTES + 1)
        check(len(data) <= MAX_BYTES, "response too large")
        body = parse(data)
        retrieved = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        result = receipt(plan, {
            "schema": "selection.doc-capture/v1", "kind": "live", "plan_digest": digest(plan),
            "retrieved_at": retrieved, "response": body, "response_digest": digest(body),
        }, live=True)
        delay = 60
        return result
    except HTTPError as exc:
        hint = (exc.headers or {}).get("Retry-After")
        if exc.code in (403, 429):
            delay = 3600
        exc.close()
        raise ValueError(f"DOC HTTP {exc.code}, check doc.next before manual retry") from None
    except (OSError, http.client.HTTPException, ValueError):
        raise ValueError("DOC transport or content failure, check doc.next") from None
    finally:
        now = math.ceil(time.time())
        hold.write_text(str(max(now + delay, retry_at(hint, now))), encoding="ascii")
        lock.unlink()


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("plan")
    mode = cli.add_mutually_exclusive_group(required=True)
    mode.add_argument("--archive", help="offline capture JSON")
    mode.add_argument("--fetch", metavar="STATE_DIR", help="make one network request")
    cli.add_argument("--out", required=True, type=Path)
    args = cli.parse_args()
    try:
        plan = read(args.plan)
        check(not args.out.exists() and args.out.parent.is_dir(), "use a fresh output file")
        if args.archive:
            result = receipt(plan, read(args.archive))
        else:
            result = fetch(plan, args.fetch)
        save(args.out, result)
    except (OSError, ValueError) as exc:
        cli.error(str(exc))


if __name__ == "__main__":
    main()

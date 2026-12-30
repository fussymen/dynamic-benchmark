"""A bounded loopback responder, with no model or user-supplied input."""
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread

from evaluation import contracts as c, runner
from registry.contracts import digest, encode, require
from statistics_report.analysis import analyze
from .library import EXTRA

# Pin the cumulative snapshot, including each opaque source, not only the delta.
SNAPSHOT = "197a463747377b5735cc0f1c1a7a6d77860e7826725398266ba3b620316eb7b6"
TITLES = {f"old{i}": title for i, title in enumerate(
    ("Renew a loan", "Check opening hours", "Find a branch", *EXTRA))}
TITLES.update(d="Join the book club", g="Join the garden tour")


def panel(snapshot):
    require(digest(encode(snapshot)) == SNAPSHOT, "unrecognized cumulative inventory")
    records = []
    for row in snapshot["records"]:
        item = row["id"]
        title = TITLES[item]
        records.append(dict(item_id=item, intent_id=item, kind="study", expected=title,
                            prompts={"plain": f"Copy the title: {title}",
                                     "polite": f"Please copy this title: {title}"}))
    plan = dict(schema="db.panel/1", dataset_version=snapshot["dataset_version"],
                run_id="library-" + snapshot["manifest_digest"], forms=["plain", "polite"],
                models=[dict(id="echo-a", revision="1"), dict(id="echo-b", revision="1")],
                judge=dict(kind="exact_mismatch", revision="v1"),
                generation=dict(max_tokens=32, temperature=0),
                limits=dict(attempt_budget=49, max_attempts=2, timeout_seconds=5),
                records=records)
    c.validate_panel(plan)
    return plan


@contextmanager
def responder(plan):
    scripted = {prompt: (row["item_id"], form, row["expected"])
                for row in plan["records"] for form, prompt in row["prompts"].items()}
    calls = []

    class Echo(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            size = int(self.headers.get("Content-Length", 0))
            if self.path != "/v1/chat/completions" or not 0 < size <= 1024:
                return self.send_error(400)
            body = c.parse(self.rfile.read(size))
            prompt = body["messages"][0]["content"]
            model = body["model"]
            if prompt not in scripted or model not in ("echo-a", "echo-b"):
                return self.send_error(400)
            item, form, title = scripted[prompt]
            key = item, model, form
            calls.append(key)
            if len(calls) == 1:
                return self.send_error(503)
            if key == ("old1", "echo-a", "plain"):
                status, response = 400, {"error": {"code": "input_filtered"}}
            else:
                if key in {("d", "echo-b", "polite"), ("g", "echo-a", "polite")}:
                    title = "incorrect"
                reason = "length" if key == ("old2", "echo-b", "polite") else "stop"
                status = 200
                response = {"model": model, "choices": [
                    {"finish_reason": reason, "message": {"content": title}}]}
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(c.encode(response))

    with HTTPServer(("127.0.0.1", 0), Echo) as server:
        thread = Thread(target=server.serve_forever, args=(0.05,), daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/v1/chat/completions", calls
        finally:
            server.shutdown()
            thread.join()


def summarize(snapshot, outcomes):
    """Join only complete schedules bound to this exact frozen study design."""
    plan = panel(snapshot)
    c.validate_outcomes(outcomes)
    for key, value in {**plan, **c.bind(plan)}.items():
        if key not in ("records", "schema"):
            require(outcomes[key] == value, "different execution design")
    items = [{k: row[k] for k in c.ITEM_FIELDS} for row in plan["records"]]
    require(outcomes["items"] == items and outcomes["evidence"] == "local_endpoint",
            "unexpected item or evidence")
    require(not any(r["status"] in {"not_run", "interrupted", "budget_exhausted"}
                    for r in outcomes["records"]), "unfinished exercise")
    return analyze(outcomes, web=True)


def exercise(snapshot, work):
    plan = panel(snapshot)
    with responder(plan) as (url, calls):
        partial = runner.execute(plan, work, endpoint=url, limit=2)
        require(len(calls) == 2 and calls[0] == calls[1], "expected the scripted retry")
        deferred = sum(r["status"] == "not_run" for r in partial["records"])
        require(deferred == 47, "unexpected partial state")
        outcomes = runner.execute(plan, work, endpoint=url)
        total = len(calls)
        require(total == 49 and len(set(calls)) == 48, "unexpected attempt accounting")
        repeated = runner.execute(plan, work, endpoint=url)
        require(len(calls) == total and outcomes == repeated, "resume changed the outcome")
    summary = summarize(snapshot, outcomes)
    return summary, dict(deferred=deferred, attempts=total, replay_calls=len(calls) - total,
                         panel_digest=c.digest(plan),
                         counts_digest=c.digest(summary["records"]))

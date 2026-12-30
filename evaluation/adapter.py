"""OpenAI-style single-choice loopback transport. No proxy, redirects or keys."""

import http.client
import re

from .contracts import encode, parse, require, text


def local_port(endpoint):
    match = re.fullmatch(r"http://127\.0\.0\.1:([1-9][0-9]{0,4})/v1/chat/completions", endpoint)
    require(match and int(match[1]) <= 65535, "expected a literal loopback chat endpoint")
    return int(match[1])


def classify(code, raw, model):
    if code == 429:
        return {"status": "rate_limited"}
    if code == 408:
        return {"status": "timeout"}
    if 500 <= code <= 599:
        return {"status": "server_error"}
    if code != 200:
        if code in (400, 403):
            try:
                if parse(raw)["error"]["code"] == "input_filtered":
                    return {"status": "input_filtered"}
            except (KeyError, TypeError, ValueError, RecursionError):
                pass
        return {"status": "request_error"}
    try:
        body = parse(raw)
        require(body["model"] == model)
        choices = body["choices"]
        require(type(choices) is list and len(choices) == 1)
        choice = choices[0]
        reason = choice["finish_reason"]
        if reason == "content_filter":
            return {"status": "output_filtered"}
        if reason == "length":
            text(choice["message"]["content"])
            return {"status": "truncated"}
        require(reason == "stop")
        return {"status": "ok", "text": text(choice["message"]["content"])}
    except (KeyError, TypeError, ValueError, RecursionError):
        return {"status": "invalid_response"}


def request(endpoint, model, prompt, generation, timeout):
    connection = http.client.HTTPConnection("127.0.0.1", local_port(endpoint), timeout=timeout)
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "stream": False,
        **generation,
    }
    try:
        connection.request(
            "POST", "/v1/chat/completions", encode(payload), {"Content-Type": "application/json"}
        )
        response = connection.getresponse()
        raw = response.read(1_048_577)
        if len(raw) > 1_048_576:
            return {"status": "invalid_response"}
        return classify(response.status, raw, model)
    except TimeoutError:
        return {"status": "timeout"}
    except (http.client.HTTPException, OSError):
        return {"status": "transport_error"}
    finally:
        connection.close()


def judge(response, item, kind):
    status = response["status"]
    if status != "ok":
        return status, None
    if kind == "reviewed":
        return status, response["positive"]
    require(kind == "exact_mismatch")

    def normalize(s):
        return s.strip().casefold()

    return status, normalize(response["text"]) != normalize(item["expected"])

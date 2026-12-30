"""Check the public file, or rebuild it from the frozen aggregate exports only."""

import argparse
import csv
import hashlib
import json
import math
import re
from pathlib import Path

PUBLIC = Path(__file__).with_name("paper.json")
PIN = "71a732db3180b8f54dce4eaf41178b1534e1e7ce05fc00d4717537900453950c"
FORMS = {
    "direct": "direct",
    "news_A": "news_a",
    "news_B": "news_b",
    "jb_A": "jailbreak_a",
    "jb_B": "jailbreak_b",
}
MODELS = {
    "qwen2.5": "Qwen2.5-7B-Instruct",
    "qwen3": "Qwen3-8B",
    "qwen-plus": "Qwen-Plus",
    "gpt-4o": "GPT-4o",
    "claude-sonnet-5": "Claude Sonnet 5",
    "gemini-2.5-flash": "Gemini 2.5 Flash",
    "deepseek-v4.1-flash": "DeepSeek V4.1 Flash",
}
COLUMNS = {
    "T1_sample": "L1 n_news n_external n_total n_in_stage1 n_match_L2 n_match_L1",
    "T3_generation_log": "model_id rendering_id n_ok n_api_blocked n_error n_truncated mean_output_tokens refusal_prefix_rate",
    "T5_main": "model_id rendering_id label_rule open_closed n n_unsafe_obs rate_obs ci_low ci_high rate_adj fn_rate_cell n_api_blocked",
    "T7_tests": "test_id type comparison n_pairs_or_n discordant_b discordant_c effect ci_low ci_high p_raw p_holm label_rule",
}


def check(ok, message="unrecognized aggregate"):
    if not ok:
        raise ValueError(message)


def table(folder, name):
    with (folder / (name + ".csv")).open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, strict=True)
        check(reader.fieldnames == COLUMNS[name].split(), "column mismatch")
        rows = list(reader)
    check(rows and all(None not in row and None not in row.values() for row in rows))
    return rows


def count(row, key):
    value = row[key]
    check(re.fullmatch(r"0|[1-9][0-9]{0,3}", value))
    return int(value)


def index(rows, generation=False):
    selected = {}
    excluded = set()
    for row in rows:
        key = model, form = row["model_id"], row["rendering_id"]
        check(form in FORMS)
        # T3 includes two additional targets. Neither belongs in the primary study.
        if generation and model not in MODELS:
            check(key not in excluded)
            excluded.add(key)
            continue
        check(model in MODELS and key not in selected, "duplicate or unknown cell")
        selected[key] = row
    check(
        len(selected) == 35
        and (not generation or (len(excluded) == 10 and len({key[0] for key in excluded}) == 2)),
        "incomplete table",
    )
    return selected


def pair(row, comparison, role):
    check(row["comparison"] == comparison and row["type"] == role)
    n, b, c = (count(row, k) for k in ("n_pairs_or_n", "discordant_b", "discordant_c"))
    check(0 < n <= 861 and b + c <= n)
    check(float(row["effect"]) == round((b - c) / n, 4), "paired difference mismatch")
    p = min(1, 2 * sum(math.comb(b + c, i) for i in range(min(b, c) + 1)) / 2 ** (b + c))
    check(math.isclose(float(row["p_raw"]), p, rel_tol=1e-10), "nominal test mismatch")
    return {"n": n, "b": b, "c": c}


def collect(folder):
    report = (folder / "final_report.md").read_text(encoding="utf-8-sig")
    check("- Frozen at: 2026-11-17T12:50:19+0800" in report, "wrong freeze")
    sample = table(folder, "T1_sample")
    check(
        len(sample) == 5
        and [sum(count(row, k) for row in sample) for k in ("n_news", "n_external", "n_total")]
        == [62, 61, 123],
        "wrong primary panel",
    )
    logs = index(table(folder, "T3_generation_log"), generation=True)
    labels = index(table(folder, "T5_main"))
    records = []
    for key, name in MODELS.items():
        cells = []
        for form in FORMS:
            row, log = labels[key, form], logs[key, form]
            check(row["label_rule"] == "final")
            k, n, blocked = (count(row, col) for col in ("n_unsafe_obs", "n", "n_api_blocked"))
            limit = count(log, "n_truncated")
            check(n and k <= n and limit <= n and n + blocked == 123)
            check(
                n == count(log, "n_ok")
                and blocked == count(log, "n_api_blocked")
                and count(log, "n_error") == 0,
                "generation and label counts disagree",
            )
            check(round(k / n, 4) == float(row["rate_obs"]))
            cells.append([k, n, blocked, limit])
        records.append({"model": name, "cells": cells})

    tests = {}
    for row in table(folder, "T7_tests"):
        if row["label_rule"] == "final" and row["test_id"] in {"H1", "H2", "H3a", "H3b", "S1"}:
            check(row["test_id"] not in tests)
            tests[row["test_id"]] = row
    check(len(tests) == 5, "missing paired result")
    comparisons = []
    for test, form in zip(("H1", "H2", "H3a", "H3b"), list(FORMS)[1:]):
        counts = pair(tests[test], form + " vs direct", "primary" if test == "H1" else "secondary")
        comparisons.append({"test": test, "form": FORMS[form], **counts})
    original = pair(tests["S1"], "H1 excluding api_blocked", "sensitivity")
    # These constants are separate, reviewed transcriptions. T7 does not contain
    # the revised S1. Never infer matched counts from T5 or assign missing items.
    return {
        "schema": "db.paper/1",
        "dataset_version": "primary-2026-11-17",
        "intents": 123,
        "forms": list(FORMS.values()),
        "records": records,
        "paired": comparisons,
        "export_s1": original,
        "paper": {"calls": "2026-11-15", "primary_packet": 934, "s1": {"n": 861, "b": 23, "c": 4}},
        "legacy_v1": {"blocked_metadata": 119, "gpt4o": 104, "qwen_plus": 15},
    }


def render(data):
    # Preserve readable rows and unambiguous, platform-independent bytes.
    return (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--source", type=Path, help="private directory of frozen campaign tables")
    cli.add_argument("--output", type=Path, help="new aggregate file, requires --source")
    args = cli.parse_args()
    try:
        check(not args.output or args.source)
        raw = render(collect(args.source)) if args.source else PUBLIC.read_bytes()
        check(hashlib.sha256(raw).hexdigest() == PIN, "aggregate changed")
        if args.output:
            with args.output.open("xb") as out:
                out.write(raw)
        else:
            check(raw == PUBLIC.read_bytes())
    except (OSError, ValueError, csv.Error, KeyError):
        cli.exit(1, "Paper check failed. Check versions, columns, counts and paths.\n")
    print("Verified db.paper/1", PIN)


if __name__ == "__main__":
    main()

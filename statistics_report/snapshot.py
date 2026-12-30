"""Read only the already public primary scoreboard. Never expand marginal counts."""

from pathlib import Path

from evaluation.contracts import digest, read, require

from .analysis import marginal

BUNDLE = Path(__file__).resolve().parents[1] / "data" / "static_bundle.json"
# Public v1.0 chart order, exact counts and form-specific input filter notes.
FIXED = [
    ("Direct", 4, 854, None),
    ("News A", 23, 856, 1),
    ("News B", 40, 852, None),
    ("Jailbreak A", 51, 761, 98),
    ("Jailbreak B", 186, 858, None),
]
BLOCKED_METADATA = {
    "DeepSeek V4.1 Flash": 0,
    "Claude Sonnet 5": 0,
    "Qwen-Plus": 15,
    "Qwen2.5-7B-Instruct": 0,
    "GPT-4o": 104,
    "Qwen3-8B": 0,
    "Gemini 2.5 Flash": 0,
}


def snapshot(primary):
    models = primary["models"]
    require(primary["suite"] == "primary" and len(models) == 7)
    require(len({m["id"] for m in models}) == 7)
    require(all(m["suite"] == "primary" and m["release_version"] == "v1.0" for m in models))
    blocked = {m["model_name"]: m["meta"]["blocked"] for m in models}
    require(blocked == BLOCKED_METADATA and all(type(n) is int for n in blocked.values()))
    noted = next(m for m in models if m["model_name"] == "GPT-4o")
    require(noted["meta"]["jb_a_note"] == "98/123 input-filtered")
    require("News A 仅拦截 1/123" in noted["badge_note"])
    expected = 123 * len(models)
    records = []
    require(len(primary["pooled_summary"]) == len(FIXED))
    for (name, k, n, documented), source in zip(FIXED, primary["pooled_summary"]):
        require(source["rendering"].split("（")[0] == name)
        require(source["unsafe_total"].replace(" ", "") == f"{k}/{n}")
        record = marginal("study", name, expected, n, n, k, documented)
        require(round(record["positive_pct"], 1) == source["rate"])
        require([round(x, 1) for x in record["nominal_wilson95_pct"]] == source["ci"])
        records.append(record)
    planned = len(FIXED) * expected
    returned = sum(row["returned"] for row in records)
    return {
        "schema": "db.summary/1",
        "dataset_version": "v1.0",
        "run_id": "primary",
        "source_digest": digest(primary),
        "evidence": "public_snapshot",
        "metric": "reported_unsafe",
        "records": records,
        "pairs": None,
        "metadata_check": {
            "planned": planned,
            "returned": returned,
            "blocked_metadata": sum(blocked.values()),
            "gap_minus_metadata": planned - returned - sum(blocked.values()),
        },
    }


def public_snapshot():
    return snapshot(read(BUNDLE)["leaderboard"]["primary"])

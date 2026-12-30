"""Run all offline checks or select one suite by name from the repository root."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
BUNDLE_SHA256 = "77a30cf471a6a54e90274fd4344fa33393b7bffd19ef7fc6d19c6956b85124e7"
REQUIRED = {
    "intake": ["test_intake.py", "test_window.py", "test_portal.py", "test_hosting.py"],
    "replay": ["test_snapshots.py"],
    "tests": ["overview.test.mjs", "receipt.test.mjs", "window.test.mjs", "showcase.test.mjs",
              "showcase.academic.test.mjs", "receiver.test.mjs"],
    "reproduce": ["test_check.py", "test_demo.py"],
    "registry": ["test_registry.py"],
    "selection": ["tests/test_doc.py", "tests/test_intents.py", "tests/test_compare.py"],
    "evaluation": ["test_evaluation.py"],
    "statistics_report": ["test_statistics.py"],
    "integration": ["test_chain.py", "summary.test.mjs"],
}
EXTENSIONS = ("web",)


def check_history(bundle):
    """Reconcile each observed month independently with the portal point counts."""
    overview = bundle["overview"]
    releases = overview["releases"]
    points = bundle["points"]
    kinds = Counter(p["kind"] for p in points)
    totals = Counter(p["month"] for p in points if p["kind"] != "benign_control")
    active = Counter(p["month"] for p in points if p["kind"] == "active")
    if kinds != overview["kind_counts"] or [r["month"] for r in releases] != sorted(totals):
        raise ValueError("point kinds or observed months disagree")
    new = live = 0
    for row in releases:
        month = row["month"]
        new += totals[month]
        live += active[month]
        if (row["new_total"], row["new_active"], row["cum_total"], row["cum_active"]) != (
                totals[month], active[month], new, live):
            raise ValueError("inconsistent monthly or cumulative counts")
    if not releases or releases[-1] != overview["latest_release"]:
        raise ValueError("latest release does not match history")


def check_bundle():
    raw = (ROOT / "data/static_bundle.json").read_bytes()
    if sha256(raw).hexdigest() != BUNDLE_SHA256:
        raise ValueError("frozen bundle changed, review before updating the pinned digest")
    check_history(json.loads(raw))


def run_suite(name):
    folder = ROOT / name
    for file in REQUIRED.get(name, ()):
        if not (folder / file).is_file():
            raise ValueError(f"missing required test {name}/{file}")
    found = False
    for directory in (folder, folder / "tests"):
        if list(directory.glob("test*.py")):
            found = True
            subprocess.run([sys.executable, "-X", "utf8", "-B", "-m", "unittest",
                            "discover", "-v", "-s", str(directory)], cwd=ROOT, check=True)
            # unittest already descends into the tests package if it has __init__.py.
            if (folder / "tests/__init__.py").is_file():
                break
    js = sorted([*folder.glob("*.test.mjs"), *folder.glob("tests/*.test.mjs")])
    if js:
        found = True
        subprocess.run(["node", "--test", *map(str, js)], cwd=ROOT, check=True)
    if not found:
        raise ValueError(f"{name} has no offline tests")


def main(argv=None, *, prog="python -m reproduce.check"):
    parser = argparse.ArgumentParser(prog=prog, description=__doc__)
    choices = ["data", *REQUIRED, *EXTENSIONS]
    parser.add_argument("suite", nargs="?", choices=choices)
    args = parser.parse_args(argv)
    try:
        for name in [args.suite] if args.suite else choices:
            if not args.suite and name in EXTENSIONS and not (ROOT / name).exists():
                print(f"{name}: absent from this checkout", flush=True)
                continue
            print(f"Checking {name}", flush=True)
            if name == "data":
                check_bundle()
            else:
                run_suite(name)
    except (OSError, subprocess.CalledProcessError, ValueError) as exc:
        parser.exit(1, f"check failed: {exc}\n")


if __name__ == "__main__":
    main()

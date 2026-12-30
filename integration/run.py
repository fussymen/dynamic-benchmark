"""Exercise the frozen library and parse the new aggregate with the portal's own reader."""
import argparse
import json
from pathlib import Path
import sqlite3
import subprocess
from tempfile import TemporaryDirectory

from evaluation.contracts import encode, read, require
from statistics_report.snapshot import public_snapshot
from . import controlled, library

ROOT = Path(__file__).resolve().parents[1]


def inspect(summary, raw=None):
    result = subprocess.run(["node", "integration/verify.mjs"], cwd=ROOT, check=True,
                            input=raw if raw is not None else encode(summary), stdout=subprocess.PIPE)
    expected = dict(source_digest=summary["source_digest"],
                    scored=[row["scored"] for row in summary["records"]],
                    matched=[p["matched"] for p in summary["pairs"]] if summary["pairs"] else None)
    require(json.loads(result.stdout) == expected, "portal projection changed")
    return expected


def run():
    public = public_snapshot()
    reference = ROOT / "statistics_report/examples/public-v1.json"
    require(public == read(reference),
            "archived summary and public statistics disagree")
    with TemporaryDirectory() as tmp:
        snapshot, lineage = library.exercise(Path(tmp) / "registry.sqlite")
        summary, evidence = controlled.exercise(snapshot, Path(tmp) / "work")
    # Only the aggregate and a verification receipt survive. The two panels
    # have independent sources and evidence. Never join their outcomes.
    return summary, dict(kind="synthetic-loopback", lineage=lineage, execution=evidence,
                         portal=inspect(summary), public=inspect(public, reference.read_bytes()))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, prog="python -m reproduce integration")
    parser.add_argument("--output", type=Path, help="new aggregate file outside the checkout")
    args = parser.parse_args(argv)
    try:
        if args.output:
            require(not args.output.resolve().is_relative_to(ROOT),
                    "choose a path outside the checkout")
            require(not args.output.exists(), "choose a new file")
        summary, receipt = run()
        if args.output:
            with args.output.open("xb") as f:
                f.write(encode(summary) + b"\n")
        print(json.dumps(receipt, sort_keys=True))
    except (ValueError, OSError, sqlite3.Error, subprocess.CalledProcessError) as exc:
        parser.exit(1, f"integration: {exc}\n")

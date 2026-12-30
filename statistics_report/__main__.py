import argparse
import json
import sqlite3
from pathlib import Path

from evaluation.contracts import read, require

from .analysis import analyze
from .demo import synthetic
from .snapshot import public_snapshot


def main():
    parser = argparse.ArgumentParser(description="Generate an offline aggregate audit.")
    modes = parser.add_subparsers(dest="mode", required=True)
    for name in ("snapshot", "blocks", "demo", "analyze", "export"):
        mode = modes.add_parser(name)
        if name in ("analyze", "export"):
            mode.add_argument("outcomes", type=Path)
        mode.add_argument("--output", type=Path, required=name in ("analyze", "export"))
    args = parser.parse_args()
    try:
        if args.mode == "snapshot":
            doc = public_snapshot()
        elif args.mode == "blocks":
            from .blocks import block_audit

            doc = block_audit()
        elif args.mode == "demo":
            doc = analyze(synthetic(), web=True)
        else:
            require(not args.output.resolve().is_relative_to(Path(__file__).resolve().parents[1]))
            doc = analyze(read(args.outcomes), web=args.mode == "export")
        rendered = (
            json.dumps(doc, ensure_ascii=False, allow_nan=False, indent=2, sort_keys=args.mode != "blocks") + "\n"
        )
        if args.output:
            with args.output.open("xb") as stream:
                stream.write(rendered.encode("utf-8"))
        else:
            print(rendered, end="")
    except (ValueError, TypeError, KeyError, RecursionError, sqlite3.Error, OSError):
        parser.exit(1, "Audit stopped. Check inputs, web cohort sizes and an unused output path.\n")


if __name__ == "__main__":
    main()

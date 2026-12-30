"""Run the verified offline demo, prepare a local file manifest, or invoke a suite."""
import argparse
from pathlib import Path
import sqlite3
import sys


def main():
    parser = argparse.ArgumentParser(prog="python -m reproduce", description=__doc__)
    commands = parser.add_subparsers(dest="command")
    for name, description in (("demo", "rebuild the examples (default)"),
                              ("prepare", "print a draft runtime file manifest")):
        sub = commands.add_parser(name, help=description)
        sub.add_argument("--output", type=Path, help="write a new UTF-8 JSON file instead of stdout")
    commands.add_parser("check", help="run local checks", add_help=False)
    commands.add_parser("integration", help="verify the synthetic chain in a full checkout",
                        add_help=False)
    if sys.argv[1:2] == ["integration"]:
        if not (Path(__file__).resolve().parents[1] / "integration/run.py").is_file():
            parser.error("integration needs a full checkout with Node.js")
        from integration.run import main as integration
        return integration(sys.argv[2:])
    commands.add_parser("registry", help="inspect and register reviewed metadata", add_help=False)
    if sys.argv[1:2] == ["check"]:
        from .check import main as check
        return check(sys.argv[2:], prog="python -m reproduce check")
    if sys.argv[1:2] == ["registry"]:
        from registry.__main__ import main as registry
        return registry(sys.argv[2:], prog="python -m reproduce registry")

    args = parser.parse_args(sys.argv[1:] or ["demo"])
    from registry.contracts import encode
    from .demo import run

    try:
        raw = encode(run(prepare=args.command == "prepare"))
        if args.output:
            with args.output.open("xb") as f:
                f.write(raw)
        else:
            sys.stdout.buffer.write(raw)
    except (OSError, ValueError, sqlite3.Error) as exc:
        parser.exit(1, f"reproduce: {exc}\n")


if __name__ == "__main__":
    main()

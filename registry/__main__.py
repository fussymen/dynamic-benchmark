"""Review, register and replay local metadata. JSON goes to stdout."""
import argparse
from pathlib import Path
import sqlite3
import sys

from .contracts import digest, encode, prepare
from .ledger import read, register, select


def main(argv=None, *, prog="python -m registry"):
    parser = argparse.ArgumentParser(prog=prog, description=__doc__)
    commands = parser.add_subparsers(dest="op", required=True)
    commands.add_parser("inspect").add_argument("source", type=Path)
    for name in ("register", "select", "history", "manifest", "snapshot"):
        sub = commands.add_parser(name)
        sub.add_argument("--db", type=Path, required=True)
        if name == "register":
            sub.add_argument("source", type=Path)
            sub.add_argument("--approval", type=Path, required=True)
        elif name in ("select", "manifest"):
            sub.add_argument("version")
        elif name == "snapshot":
            sub.add_argument("--version")
    args = parser.parse_args(argv)
    try:
        if args.op == "inspect":
            manifest = prepare(args.source.read_bytes())
            result = {"manifest": manifest, "manifest_digest": digest(encode(manifest))}
        elif args.op == "register":
            status = register(args.db, args.source.read_bytes(), args.approval.read_bytes())
            result = {"status": status}
        elif args.op == "select":
            result = {"status": select(args.db, args.version)}
        else:
            history = read(args.db)
            if args.op == "snapshot":
                result = history.snapshot(history.active if args.version is None else args.version)
            elif args.op == "manifest":
                result = history.get(args.version)
            else:
                result = {"active": history.active, "events": history.events}
        sys.stdout.buffer.write(encode(result))
    except (OSError, ValueError, sqlite3.Error) as exc:
        parser.exit(1, f"registry: {exc}\n")


if __name__ == "__main__":
    main()

import argparse
import sqlite3
from collections import Counter

from .contracts import digest, encode, read, validate_panel
from .runner import execute


def main():
    parser = argparse.ArgumentParser(description="Evaluate an approved fixed panel privately.")
    parser.add_argument("panel")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--digest", action="store_true", help="print the panel binding only")
    mode.add_argument("--offline", help="bound responses or reviewed labels")
    mode.add_argument("--local", help="explicit local-only chat completions URL")
    parser.add_argument("--work", help="private directory outside the checkout")
    parser.add_argument("--limit", type=int, help="pause after this many new local calls")
    args = parser.parse_args()
    try:
        panel = read(args.panel)
        validate_panel(panel)
        if args.digest:
            print(digest(panel))
            return
        if not args.work:
            parser.error("provide --work")
        doc = execute(
            panel,
            args.work,
            endpoint=args.local,
            limit=args.limit,
            imported=read(args.offline) if args.offline is not None else None,
        )
        print(
            encode(
                {
                    "evidence": doc["evidence"],
                    "execution_digest": doc["execution_digest"],
                    "attempts": sum(row["attempts"] for row in doc["records"]),
                    "statuses": Counter(row["status"] for row in doc["records"]),
                }
            ).decode()
        )
    except (ValueError, TypeError, KeyError, RecursionError, sqlite3.Error, OSError):
        parser.exit(
            1,
            "Evaluation stopped. Check the input, panel binding, endpoint, private directory and lock.\n",
        )


if __name__ == "__main__":
    main()

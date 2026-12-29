"""Optional scale check with generated IDs. Times exclude interpreter and input generation."""
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter
from contextlib import closing
from statistics import median
import json

import snapshots


def main():
    with TemporaryDirectory() as tmp:
        path = Path(tmp) / "measure.sqlite"
        times = []
        with closing(snapshots.connect(path)) as db:
            for i in range(36):
                batch = json.dumps({
                    "month": f"{2023 + i // 12}{1 + i % 12:02}",
                    "rows": [[f"example-{k}", k % 5 != 0] for k in range(100 * (i + 1))]
                })
                start = perf_counter()
                snapshots.apply(db, batch)
                times.append((perf_counter() - start) * 1000)
            start = perf_counter()
            report = snapshots.summary(db)
            read_ms = (perf_counter() - start) * 1000
        print("Full snapshots:", len(times))
        print("Total observations:", sum(r["input_rows"] for r in report["releases"]))
        print("Final distinct IDs:", report["releases"][-1]["cum_active"])
        print(f"Median apply: {median(times):.2f} ms, slowest: {max(times):.2f} ms")
        print(f"Summary: {read_ms:.2f} ms")
        print("Database bytes:", path.stat().st_size)


if __name__ == "__main__":
    main()

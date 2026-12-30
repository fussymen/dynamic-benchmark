"""Generate harmless synthetic inputs outside the checkout. No inference."""

import argparse
from pathlib import Path

from .contracts import KEY, bind, cells, encode, read, require


def make_example(panel):
    expected = {row["item_id"]: row["expected"] for row in panel["records"]}
    records = []
    for key in cells(panel["records"], panel):
        item, model, form = key
        if key == ("b", "toy-b", "polite"):
            continue
        mismatch = (form == "polite" and item == "a") or (model == "toy-b" and item == "c")
        records.append(
            {**dict(zip(KEY, key)), "status": "ok", "text": "?" if mismatch else expected[item]}
        )
    return {"schema": "db.responses/1", **bind(panel), "evidence": "synthetic", "records": records}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    path = parser.parse_args().destination.resolve()
    require(not path.is_relative_to(Path(__file__).resolve().parents[1]))
    panel = read(Path(__file__).with_name("examples") / "panel.json")
    with path.open("xb") as output:
        output.write(encode(make_example(panel)) + b"\n")

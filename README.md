# DynamicBenchmark

[中文说明](README.zh-CN.md) · [Versioned results](replay/overview.json) · [Tests](replay/test_snapshots.py) · [Existing static site](https://fussymen.github.io/dynamic-benchmark/)

## [Explore the release atlas ↗](https://fussymen.github.io/dynamic-benchmark-atlas/?lang=en)

How much does a larger library add to intent coverage? In the public history, June to July 2024 adds **2,361 candidates and 119 estimated clusters**. Follow the change over 36 observed months, then compare five question forms on a separate fixed set. The GDELT monitor tracks external input only. It does not change the historical results.

[Download the overview](https://fussymen.github.io/dynamic-benchmark-atlas/overview-en.svg) · [Data and validation](https://github.com/fussymen/dynamic-benchmark-atlas)

## Try the separate engineering exercise

**Can a score drop by 25 percentage points when every original result stays the same?** Yes. Adding two failing cases changes the denominator.

The [replay](replay/) uses synthetic IDs and preset booleans. It runs without a model, key, GPU or third-party Python packages. The results below test the release process and do not measure model safety.

![Browser capture showing a 25-point fall across all cases and no change on the fixed panel](replay/desktop.png)

## Reproduce both releases

Use a checkout containing `replay/` and Python 3.10+ with SQLite. From the repository root, start with a fresh checkout or an unused database path.

```sh
cd replay
python snapshots.py apply 01.json
python snapshots.py apply 02.json
python snapshots.py show
python snapshots.py serve
```

Open [127.0.0.1:8765](http://127.0.0.1:8765/). Switch the release selector to inspect January, or change language with **中文**. To observe publication live, start the server after the first import, apply the second in another terminal in `replay/` and press **Reload data**. Stop with Ctrl+C. For an independent run, put `--db fresh.sqlite` before each subcommand.

| Synthetic month | Input rows | Duplicates | New IDs | All cases | First-month panel |
|---|---:|---:|---:|---:|---:|
| [2026-01](replay/01.json) | 4 | 0 | 4 | 3/4 · 75% | 3/4 · 75% |
| [2026-02](replay/02.json) | 7 | 1 | 2 | 3/6 · 50% | 3/4 · 75% |

February includes one repeated ID. Both new IDs fail. Each original ID keeps its label. The fixed-panel counts also track changes in both directions because a gain and a loss can cancel. See [the regression test](replay/test_snapshots.py) for that counterexample.

## Break and recover

Run the following in `replay/` after both imports. The bad batch is intentionally a separate command that exits 1.

```sh
python snapshots.py apply 02.json
python snapshots.py apply bad.json
```

Expect `unchanged`, then `row 8: invalid synthetic id`. The active release stays at `202602`. Try a rollback and a late retry.

```sh
python snapshots.py select 202601
python snapshots.py apply 02.json
python snapshots.py show
python snapshots.py select 202602
python -m unittest discover -v
python measure.py
```

The late retry leaves January selected. Restoring February adds a fourth event without copying either release. The tests use temporary databases and compare the two-release output to [overview.json](replay/overview.json). They also inject a failure between writes and race eight retries. [measure.py](replay/measure.py) builds 36 synthetic full snapshots in a temporary directory, adding 100 IDs per month.

## Data flow

```mermaid
flowchart LR
  A[Full monthly observations] --> B[Validate and normalize IDs]
  B --> C{Check month and digest}
  C -->|Conflict| D[Reject batch]
  C -->|Retry| E[Keep pointer]
  C -->|New| F[(SQLite releases and events)]
  G[Select previous release] --> F
  F --> H[Aggregate JSON]
  H --> I[Local comparison page]
  J[Checked-in example JSON] --> K[Static comparison page]
```

- [snapshots.py](replay/snapshots.py) accepts a month and a full list of ID/boolean pairs. IDs are trimmed and lowercased. Equal pairs coalesce. Conflicts, unexpected fields and missing prior IDs fail the batch.
- The SHA-256 digest covers the month and sorted normalized pairs **including multiplicity**. Ordering and outer whitespace can change on retry. A different duplicate count changes the input identity.
- SQLite `BEGIN IMMEDIATE` serializes writers. One transaction records a new snapshot and its activation. Selecting history appends an event. A new release must extend the newest stored set even after a rollback. The selector in the browser only changes the view.
- The loopback server reads a consistent snapshot and serves HTML and aggregate JSON only. Its `releases` rows share `month`, `display_label`, `new_active` and `cum_active` with the existing portal. These counts refer to synthetic IDs here. The [static page](replay/index.html) reads the checked-in example when served over HTTP.

## Scope and cost

The [existing portal](index.html) reads a prebuilt bundle through [a browser adapter](static_api_shim.js). Its timeline filters existing observations. Its report is a demo. Do not enter credentials. The replay keeps a separate database and never updates that bundle or the deployed site.

A local Python 3.12 run on Windows used a 16 KiB database for two releases. The scale check processed 66,600 observations across 36 versions, ending at 3,600 IDs and 1,359,872 database bytes. Full snapshots trade disk space for simple comparisons. Reading the history scans all stored observations. Results depend on the runtime and filesystem.

Exact ID matching cannot detect paraphrases. A fixed panel alone cannot attribute changes to a model. That would require controlled model and evaluator versions, identical inputs and an explicit policy for missing responses. This repository includes no inference pipeline or private research data as part of the replay.

The original portal and bundled dependencies retain their existing ownership. This change grants no additional license over them.

# DynamicBenchmark

[Self-host both portals with one receiver · 同源托管与回退](hosting/README.md)

[Paper results](research/paper.html?lang=en) · [论文实测](research/paper.html) · [Sources and checks](research/README.md)

[Original portal](https://fussymen.github.io/dynamic-benchmark/) · [Full portal preview](https://fussymen.github.io/dynamic-benchmark-atlas/portal/) · [中文说明](README.zh-CN.md)

**How much new intent coverage comes from a larger library?** The public history shows 2,361 more candidates and a net gain of 119 intent clusters from June to July 2024. Similar questions can share a cluster. Changes to selection rules can also affect the count.

## Verify the integrated candidate locally

[Research page](research/index.html) · [Experiment explorer](research/experiments.html) · [Offline walkthrough](integration/README.md) · [Regression suites](reproduce/CHECKS.md)

Run these from a full checkout with Python 3.12, SQLite and Node.js 22+. The first command takes a synthetic library through separate simulated reviews, rollback, interrupted loopback evaluation and the same aggregate reader used in the browser. It does not query a live source, run a model or publish a result.

```sh
python -B -m reproduce integration
python -B -m reproduce check
```

For an interactive tour run `python -B -m integration.preview` and open the printed loopback address. Use the research link for the monthly comparison. These local additions may differ from the hosted preview above.

| Question | Guide |
| --- | --- |
| What inputs were available and how were candidates screened? | [Input windows](intake/README.md) · [DOC archive and selection](selection/README.md) |
| Which changes had separate approval? | [Inventory and rollback](registry/README.md) |
| Which responses can be scored or paired? | [Evaluation](evaluation/README.md) · [Statistics](statistics_report/README.md) |
| How can I verify an export or rerun a smaller demo? | [Research views](research/README.md) · [Original exercises and container](reproduce/README.md) |

## Follow one change through the portal

[Public input counts](https://fussymen.github.io/dynamic-benchmark/?overview=202604-en&intake=1#/overview) · [Collection, validation and rollback](intake/README.md). Both portals share an automatic summary of the public GDELT Events and GKG archives. The manually selected receiver archive and the visitor's local Events monitor remain separate. The two tables count different units. These observations cannot measure private receiver health, independent intents or new evaluation outcomes.

1. The [portal preview](https://fussymen.github.io/dynamic-benchmark-atlas/portal/) opens on the original dashboard with its 3D chart, tasks and trends. Open **交互总览图** in the header.
2. [Start in July 2024](https://fussymen.github.io/dynamic-benchmark-atlas/portal/?overview=202407-en#/space), step back one edition and forward again. Selecting a trend point also updates the semantic timeline. Drill into Monthly radar to follow the same month across domains. Esc or Return preserves filters and inputs.
3. Export the current view as SVG or a 3840 × 2160 PNG in either language. The right panel uses a separate, fixed v1.0 evaluation with different response counts per question form. Historical month selection leaves those rates unchanged.

![The integrated overview shares 36 observed editions with the portal timeline](overview/portal.png)

The [projection](overview/aggregate.mjs) reads the portal snapshot. The April 2026 pool of 3,630 includes 30 extra benign controls. The figure counts 3,600 candidates, 1,120 active items and 803 intent clusters. The timeline reconstructs publication history and omits months without observations. Filters remain local to detail views. The submission form and reports are browser simulations. **Use fictitious values only. Never enter credentials or personal information.**

The separate [input monitor](overview/feed.mjs) checks GDELT every five minutes while the overview is open. It counts distinct event IDs per batch and keeps up to 96 aggregate batches in the current browser. Unreviewed events never change the benchmark or run inference. Retry manually after a feed outage.

### Run the portal

From a full checkout with Node.js 22+ and Python 3, run the following commands and visit [127.0.0.1:8080](http://127.0.0.1:8080/). The hosted preview reuses the original site's stylesheet, Plotly and bundle. Local runs use the corresponding files in this repository.

```sh
node --test tests/overview.test.mjs
python -m http.server 8080 --bind 127.0.0.1
```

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

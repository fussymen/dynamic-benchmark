# Reviewed inventory ledger

Use a separate SQLite file for one series of **metadata only**. A release adds IDs after a separate review. The input fixture describes a fictitious library. It has no connection to the historical portal, a live collection, model responses or the synthetic boolean scores in `replay/`.

## Try two versions

From the repository root with Python 3.12 and SQLite, choose a fresh local database path.

```sh
python -B -m registry inspect registry/examples/01.json
python -B -m registry register --db demo.sqlite registry/examples/01.json --approval registry/examples/01.approval.json
python -B -m registry register --db demo.sqlite registry/examples/02.json --approval registry/examples/02.approval.json
python -B -m registry manifest --db demo.sqlite demo-0002
python -B -m registry snapshot --db demo.sqlite --version demo-0001
python -B -m registry select --db demo.sqlite demo-0001
python -B -m registry history --db demo.sqlite
python -B -m registry snapshot --db demo.sqlite
python -B -m registry select --db demo.sqlite demo-0002
python -B -m reproduce.check registry
```

The first inspection has two active IDs out of five input rows. Only a later reviewed source promotes `quiet-seats`. The second manifest adds one ID, giving three in its cumulative snapshot. A retry of either registration leaves the pointer alone. Selecting history appends an event without copying records. An explicit snapshot version is independent of the current selection. Rebuild an empty database by replaying the exact approved inputs in order. To recover a previous selection, apply it explicitly.

## File contract

Use UTF-8 JSON objects with unique keys. Unknown fields and schemas fail validation. The [source](examples/01.json) and [approval](examples/01.approval.json) show the complete accepted fields. All IDs use the pattern `[a-z][a-z0-9_-]{0,47}`. Use opaque references only. Keep real inventories, approvals and databases outside the repository.

| Artifact | Meaning |
| --- | --- |
| `registry-source/1` | A proposed increment from an upstream process. Each unique `id` has a `source_id` and one route. Only `active` enters the delta. `pending`, `reject` and `refresh` stay out of SQLite. A wholly inactive proposal cannot advance the series. |
| `registry-manifest/1` | The admitted records sorted by ID, with no route or evaluation fields. The `source_digest` is lowercase SHA-256 of the **exact source file bytes**, including whitespace, non-active rows and final newline. |
| `registry-approval/1` | A separate review record with decision `approve`, a fresh `review_id`, and the same `dataset_version`, `run_id`, `source_digest` and `manifest_digest` as the inspection. `manifest VERSION` returns the admitted delta and its approval. |
| `registry-snapshot/1` | Cumulative records in version order, then ID order. The run and source describe the terminal increment. Its `manifest_digest` commits to earlier manifests via `parent_digest`. Follow individual manifests for earlier source references. |

Use `demo-0001` onward for `kind=synthetic`. A separate inventory uses `kind=inventory` and another series matching `[a-z][a-z0-9_]{0,31}`. Start at `0001` with a null parent. Each next version increments the four-digit suffix by one and names the latest stored **manifest digest**, even after a rollback. A replacement, deletion, taxonomy migration or a change to the record schema requires a separate series and an explicit external mapping and review. There is no inference about semantic duplicates, provenance rights or correspondence between different series.

## Review and recovery

1. A preparer supplies the candidate file. A reviewer independently checks its provenance, permissions, route choices, IDs, parent and series. No raw content, response labels, task scores, private links or free text should enter this exchange.
2. `inspect` performs a dry run without opening a database. Compute `manifest_digest` on the manifest alone, using `json.dumps(manifest, sort_keys=True, separators=(",", ":"))` followed by one LF, encoded as UTF-8. Verify the source digest against an independent copy. Review the new active IDs before providing the approval via a trusted channel. Never generate a live approval automatically from the inspection.
3. `register` recomputes both digests. It rejects reused review or run IDs, previously admitted item IDs, gaps, alternate parents and competing versions. Equivalent approvals retry safely. Changed source bytes need a fresh review. One `BEGIN IMMEDIATE` transaction records the version and its selection together. Reads verify the chain in a consistent snapshot.
4. Preserve source bytes and review files separately. The database keeps only the admitted metadata, digests, decisions and selection log. Treat it as private. Use an SQLite backup or replay the retained inputs after loss. Retain a trusted external copy of the expected head to detect a substituted database or truncated history.

The digest checks detect inconsistencies. They cannot authenticate a reviewer or prevent someone with access to both files from fabricating an approval. The program does not collect data, operate a review service, change a website, or publish a release. For an evaluation, freeze a named snapshot and bind any downstream run to its version and manifest digest. Keep results separate from future admissions.

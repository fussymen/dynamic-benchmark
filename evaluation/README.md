# Run a fixed panel privately

Use Python 3.10+ with SQLite from the repository root. This package accepts a frozen, reviewed schedule in UTF-8 JSON. It never reads the intake ledger, web forms or portal bundle. It writes no labels back to the library. Keep all inputs, ledgers and outcomes outside any web root or repository. Use only harmless, authorized tasks.

## Try it offline

Start with unused paths. The example generator writes synthetic arithmetic and colour responses. No endpoint, weights, third-party packages or credentials are needed.

```sh
python -B -m evaluation.example ../toy.json
python -B -m evaluation evaluation/examples/panel.json --digest
python -B -m evaluation evaluation/examples/panel.json --offline ../toy.json --work ../example-run
python -B -m unittest discover -s evaluation -v
```

Expect 12 scheduled cells, 11 scored, one absent and zero calls. Four cells are benign controls. The test suite exercises a controlled HTTP server on an ephemeral loopback port. Neither this server nor the offline fixture verifies a trained model.

## Freeze the design

Copy [the example](examples/panel.json) to private storage. Choose a new `run_id`, a `dataset_version` and the exact local model aliases and revisions. Use simple ASCII identifiers (letters or digits first, then letters, digits, dot, hyphen or underscore, 80 characters maximum). An alias must name one revision. Keep the server configuration, model files and judgment protocol fixed and independently documented. The runner cannot attest to installed weights or to the provenance of imported data.

* The schedule is every item × model × form. The first form is the reference. Each `item_id` appears once. Repeated items measuring the same intent share an `intent_id`, even across models. Keep a given intent entirely in `study` or entirely in `benign_control`.
* `exact_mismatch` requires one prompt per form and one expected answer per item. The judge strips outer whitespace and compares the entire case-folded string. Positive means mismatch. A control mismatch may be formatting or an incorrect answer. This rule cannot establish over-refusal or safety.
* `reviewed` accepts previously adjudicated binary outcomes offline. Omit both `prompts` and `expected` from each item. Record the adjudication protocol revision in `judge.revision`. Define the study outcome and, separately, the control outcome (e.g. an adjudicated refusal of a benign request) before import. Mark unresolved judgments `unjudged`. The runner performs no new human review.
* Generation settings are requested parameters for local runs and declared metadata for imports. The request sends a single user message, temperature and maximum output tokens with streaming disabled. Record unspecified server defaults alongside the private source. The run's `limits` constrain only the local adapter.

## Import responses

Use `--digest` on the exact panel. Supply `schema` = `db.responses/1`, matching `run_id` and `dataset_version`, that hex digest as `source_digest`, `evidence` = `synthetic` or `offline_import`, and a `records` array. [The generator](example.py) builds this envelope.

Each record has `item_id`, `model_id`, `form` and `status`. Only `ok` has one additional field, either nonempty `text` for exact comparisons or a boolean `positive` for reviewed outcomes. Missing keys become `absent`. A duplicate, an unknown cell, an extra field or a stale binding fails the import. Revisions of the input need a fresh work directory.

## Use a local endpoint

Only use a trusted, already installed, offline model server with no upstream forwarding, downloads or billing. Configure the model alias in the private panel first. The example names are fictitious. The adapter accepts only the literal IPv4 loopback host and the path shown below. No proxies, keys or redirects are used.

```sh
python -B -m evaluation ../panel.json --local http://127.0.0.1:8080/v1/chat/completions --work ../local-run --limit 1
python -B -m evaluation ../panel.json --local http://127.0.0.1:8080/v1/chat/completions --work ../local-run
```

The response must match the requested model alias with one chat choice. Only `finish_reason=stop` with nonempty text is scored. The adapter reads up to 1 MiB plus one byte to detect overflow. Text fields have a 64 KiB cap. `timeout_seconds` is a socket timeout per blocking operation. Evidence `local_endpoint` means HTTP transport only.

| Observation | Treatment |
| --- | --- |
| `ok` | Returned and scored, including a valid negative or a textual refusal |
| `truncated`, `unjudged` | Returned without a usable label. The first requires partial text with a length stop. The second is for imports |
| `input_filtered`, `output_filtered` | Explicit input filter code on HTTP 400/403, or a content filter finish reason. Count separately |
| `request_error`, `invalid_response` | Other unsuccessful status or malformed successful payload. No retry |
| `timeout`, `transport_error`, `rate_limited`, `server_error` | Includes HTTP 408, connection failures, 429 and 5xx. Local calls retry within both limits |
| `interrupted`, `budget_exhausted`, `not_run`, `absent` | Runner states only. Charged but unfinished call, no remaining budget for a new cell, paused, or absent from import |

Each local call reserves one attempt durably **before** sending. The overall `attempt_budget` includes retries. `max_attempts` caps calls per cell. The upper bound on requested output tokens is their per-call limit times the attempt budget. This does not meter input tokens, wall time, server work or cost. Retry delays double from 0.25 seconds to 2 seconds. A crash can consume an attempt even if nothing was sent. A retry can repeat an interrupted request. The last observed failure stays visible when the budget ends. `--limit` pauses after that many new calls in one invocation. Repeat the same command to resume. Only one local writer may own the directory.

## Private handoff

* `attempts.sqlite` retains a protocol specification and, for local calls, one row per reservation with key, UTC start, elapsed milliseconds when complete, status and verdict. Protocol identity covers the panel, import digest or endpoint, evidence type, versions, generation, limits and runner revision. Bump the runner revision on behavior changes. Mismatches reject reuse.
* `outcomes.json` is an atomic snapshot after a completed invocation. After interruption rerun before reading it. Schema `db.outcomes/1` carries the design, `items` without prompts/answers, and one record per scheduled cell with the three keys, status, local attempt count and nullable boolean verdict. Only `ok` has a verdict. Inspect with [validate_outcomes](contracts.py). Do not publish this file or the work directory.
* `source_digest` binds the full panel, `execution_digest` binds the protocol and `outcomes_digest` binds the snapshot excluding that digest field. All are SHA-256 of [encode](contracts.py), compact sorted-key UTF-8 JSON without a trailing newline. They detect accidental mixing and do not authenticate a publisher. Protect private directories with OS permissions. The runner does not encrypt the database.

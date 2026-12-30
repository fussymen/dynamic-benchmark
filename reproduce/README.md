# One-command offline reproduction

From the checkout root use Python 3.12 with SQLite. The demo needs no package install, network, key, model or server.

```sh
python -B -m reproduce
```

It creates two temporary databases, checks the results against [expected.json](expected.json) and [the original replay](../replay/overview.json), then removes both databases. An unexpected result exits nonzero. JSON on stdout is UTF-8 with sorted keys, compact separators and a final LF. Its expected SHA-256 is `6a31876ce828bab4e3d53a8671da86d323f4eacd3eb47d7995cb865cdc6aae47`.

| Independent example | First version | Second version | Check |
| --- | --- | --- | --- |
| Synthetic library inventory | 2 admitted IDs | 1 new, 3 total | Roll back, retry the second version and verify the first snapshot digest |
| Preset boolean replay | 3 of 4 pass | 3 of 6 pass | The same 3 of 4 pass on the original panel |

These examples use unrelated IDs and denominators. They demonstrate registration and replay mechanics. They do not estimate model quality. The portal's historical rates count outcomes among returns. A paired comparison needs matched returns for the same items and targets. Never infer it by subtracting rounded rates.

## Commands

```sh
python -B -m reproduce demo --output demo-result.json
python -B -m reproduce prepare --output runtime-draft.json
python -B -m reproduce registry inspect registry/examples/01.json
python -B -m reproduce check registry
python -B -m reproduce check
```

`--output` writes new files exclusively, including on Windows shells that transcode stdout. Omit it to print JSON. For manual registration, rollback, recovery and the JSON handoff see the [ledger guide](../registry/README.md). For all host checks use a full checkout and Node.js 22+ in addition to Python. See [independent suites and CI](CHECKS.md). A fresh environment can use `python -m venv --without-pip .venv` and then `.venv/bin/python` on Linux or `.venv\Scripts\python.exe` on Windows.

## Minimal container

The draft hashes the actual bytes in the runtime. Its text inputs are pinned to LF for Windows and Linux checkouts. A locally edited file or line-ending conversion changes the draft digest even when the example output is unchanged. Compare drafts from the same revision.

The Docker build context allows only the named runtime, test and example files. The image contains no portal bundle or private database. The base is pinned by digest. Building requires access to it or a cached copy. The following commands run the demo as a non-root user without networking.

```sh
docker build --network=none -t offline-demo .
docker run --rm --network=none --read-only --tmpfs /tmp:rw,noexec,nosuid,size=32m --cap-drop=ALL --security-opt=no-new-privileges offline-demo
```

Append `prepare`, `registry inspect registry/examples/01.json` or `check registry` to the run command for those entry points. Only the registry test suite is included in this small image. Use the full host checkout to test collection, portal and other extensions. CI checks both demo and draft JSON byte for byte across the host and container.

## Prepare for review

1. Start with a clean checkout at a recorded commit. Run the full checks and rebuild the example twice. Preserve the commit ID, runtime versions and logs outside the checkout. A skipped or missing remote check still needs verification.
2. Run `prepare`. It verifies the demo, then emits `reproduce-kit/1` with status `local-draft`, the sorted allowlist of runtime file paths and exact byte hashes, and the digest of the compact demo output. `source_digest` covers the compact JSON list of file records with one LF. Checkout line endings may affect file hashes. The manifest covers kit files only. Review the pinned base image, build configuration and commit separately.
3. Compare the allowlist and checksums to an independently trusted copy. Review provenance, licensing, privacy, approval records, expected output and any changed denominator. Keep the public examples synthetic. Exclude raw inputs, private ledgers and real approvals. Never convert a replay score or intake count into an inventory decision.
4. Record any approval separately. These commands produce no release, tag, upload or deployment. Reproduce an older kit from its own recorded commit and expected file. To recover an older inventory from the same series, use its explicit snapshot version.

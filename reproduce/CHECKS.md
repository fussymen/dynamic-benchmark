# Offline regression

From the checkout root with Python 3.12 (including SQLite) and Node.js 22+ run

```sh
python -X utf8 -B -m reproduce.check
```

Append one suite name to run it in isolation. The required suites are `data` (frozen static bundle SHA-256 and monthly point counts), `intake`, `replay`, `tests` (portal, fixed panel, receipt and quality window), `registry` and `reproduce`. Review changes to the bundle and expected values together. Never regenerate the expected digest as part of a passing check. The replay HTTP test uses loopback. Tests use fixtures, temporary storage and built-in libraries.

Each of `selection/`, `evaluation/`, `statistics_report/` and `web/` joins automatically when present. Put Python unittest files named `test*.py` or Node files named `*.test.mjs` directly in that directory or its `tests/` subdirectory. Portal extensions can use `tests/*.test.mjs` at the root. Use absolute package imports from the checkout. Keep tests offline and independent of secrets. An explicitly requested missing module or an installed directory without a test entry fails. A module absent from a stacked branch is identified in the full log.

The PR workflow also covers feature-branch targets. Each PR checks its own merge tree. Parallel branches without the workflow in their merge tree still need local checks and a later integrated run. No push, deployment, production connection or publication step is configured. The job uses read-only checkout, no persisted credentials and no package cache. Runtime setup needs GitHub access. A missing check, disabled Actions or approval still pending is not a passing result.

The final CI step builds the [minimal demo image](README.md), compares both JSON outputs byte for byte against the same checkout and runs the registry tests with networking disabled. The base image must already be cached or available for Docker to pull.

# Offline regression

From the checkout root with Python 3.12 (including SQLite) and Node.js 22+ run

```sh
python -B -m reproduce check
```

Append one suite name to run it in isolation. A complete checkout requires `data` (frozen static bundle SHA-256 and monthly point counts), `intake`, `replay`, `tests` (portal and research views), `registry`, `reproduce`, `selection`, `evaluation`, `statistics_report` and `integration`. Missing suite files fail. The six portal routes and two research pages are covered under `tests`. The optional directory named `web` is a separate extension point. Review data changes separately from expected values.

Install the test-only schema validator with `python -m pip install --only-binary=:all: --require-hashes -r integration/schema-check.txt` in an isolated Python 3.12 environment on Linux x86-64 or Windows AMD64. Without it, one optional schema test reports a skip. CI requires it. The tests use fixture files, temporary storage and loopback. Dependency setup can require network access. The runtime and the integrated command use built-in modules.

The full run includes `node --test tests/showcase.academic.test.mjs`. CI also runs that file explicitly with `DB_PUBLIC_SUMMARY` set to the same checkout's `statistics_report/examples/public-v1.json`. A missing reference fails the suite. The browser step runs the existing Chrome tests with pinned test-only packages and a newly generated synthetic aggregate. See [the handoff](../integration/README.md) for local commands and scope.

The PR workflow also covers feature-branch targets. Each PR checks its own merge tree. Parallel branches without the workflow in their merge tree still need local checks and a later integrated run. No push, deployment, production connection or publication step is configured. The job uses read-only checkout, no persisted credentials and no package cache. Runtime setup needs GitHub access. A missing check, disabled Actions or approval still pending is not a passing result.

The final CI step builds the [minimal demo image](README.md), compares both JSON outputs byte for byte against the same checkout and runs the registry tests with networking disabled. The base image must already be cached or available for Docker to pull.

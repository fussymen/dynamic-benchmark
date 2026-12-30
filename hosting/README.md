# One receiver for the portal and Atlas

This optional build serves both projects on loopback. It preserves the root paths used by GitHub Pages, including the Atlas portal's references to the main stylesheet, Plotly and static JSON. It needs Python 3.11+ and an existing [receiver](../intake/README.md). The reader has no GitHub access, database connection, model client, or route to submit a job.

## Data flow and limits

1. The installed receiver retains its timer, source requests, backoff, deduplication and private SQLite ledger.
2. A successful receiver service run starts a short exporter. A separate six-minute timer can repair a missed export or reveal a new gap during an outage. Neither task in this directory fetches data. The exporter uses the receiver identity with a read-only filesystem view of the ledger, SQLite `mode=ro` and `query_only`, and one transaction. A failed export retries after 45 seconds with a systemd burst limit.
3. The exporter outputs at most eight quarter-hour intervals. Events and GKG have separate row counts, distinct IDs, skipped rows, UTC modification and first receipt times, and whole-source-file digests. Only the counts and digests leave the receiver. No item identifier, text, fingerprint, candidate status, log or exception detail is copied. A batch label may be ahead of the wall clock. Incomplete and contested slots remain gaps. When the window has no complete pair, an older uncontested pair can appear in `fallback`. The archive and the paper's DOC, intent, review, and score calculations are independent.
4. The exporter validates the fixed schema and canonical bytes, then replaces each file atomically. No-op checks leave `asOf` unchanged. A backup retains the prior verified publication, except on first publication or quarantine, when both files can contain the same safe view. Missing or damaged files are repaired on a subsequent successful export. SHA-256 checks consistency. Origin authentication requires a trusted transport.
5. The web reader binds IPv4 loopback only. It preloads only allowlisted assets with matching digests, validates each JSON response again, and returns an empty 503 on invalid output. The dynamic service account has no ledger access. Both controls read the same-origin `/counts/latest.json` with `/counts/previous.json` as backup. A failed pair of reads retains an already verified view or shows an unavailable state. A view refreshes every five minutes while open. A publication or the older file modification time beyond 45 minutes triggers a stale notice.

The fixed schema is `gdelt-ledger-window/1`. Unmodified Pages entries continue to use the independent `gdelt-actions/1` channel and browser monitor. Neither schema is accepted as the other. A query argument cannot select a provider. The displayed download contains the canonical `data` object plus one LF. Its SHA-256 equals the envelope's `sha256` field.

## Build from a reviewed pair of Git commits

Use clean checkouts of this tree and the [Atlas companion](https://github.com/fussymen/dynamic-benchmark-atlas), with Node 22+ for tests. The examples assume sibling directories named `main` and `atlas`. Use an empty output path. Save the exact commit IDs and manifest hash in your private deployment record.

```sh
cd main
git rev-parse HEAD
git -C ../atlas rev-parse HEAD
python3 -B -m reproduce check
DB_PORTAL_SOURCE="$PWD/data/static_bundle.json" DB_PUBLIC_SUMMARY="$PWD/statistics_report/examples/public-v1.json" \
  node --test ../atlas/tests/*.test.mjs
grep -q localLedger ../atlas/app.mjs
for module in automatic.mjs automatic-view.mjs portal.mjs
do
  cmp "overview/$module" "../atlas/portal/overview/$module" || exit 1
done
python3 -B hosting/build.py . ../atlas ../release
```

The output contains `site.json` and `site/` only. The builder normalizes text line endings and adds a static marker to three entry documents. No service scripts, tests, configuration, or source checkouts belong under the served root. Keep the manifest outside it. Verify the transferred hash independently before installing. Use approved file transfer or the host's managed console. The host does not need a repository token or checkout.

## Install on a dedicated Linux host with systemd

The supplied units are example paths for a pre-existing `db-intake.service`, `db-intake.timer` and account. Inspect your installation first. Verify the installed receiver version and schema match this revision. Back up its configuration and use SQLite's online backup API for a consistent private copy. Keep backups off the served tree. Check that the loopback port and all new names are unused. Stop on a collision. Do not replace the receiver or its timer. Do not expose the Python reader directly to the internet.

Stage the following files as root in a new versioned directory. In this example `SRC` is a reviewed staging directory containing only the listed code and units. `TREE` contains the output from the build above. The separate service account cannot modify the release. Run the following once on a clean installation.

```sh
set -eu
: "$SRC" "$TREE"
test -n "$SRC"
test -n "$TREE"
systemctl is-active --quiet db-intake.timer
test -z "$(ss -H -ltn '( sport = :18762 )')"
prefix=/opt/db-portal
release="$prefix/releases/v1"
units=/etc/systemd/system
hook="$units/db-intake.service.d/80-db-portal.conf"
for path in "$prefix" "$hook" "$units/db-portal.service" "$units/db-portal-export.service" "$units/db-portal-export.timer" /var/lib/db-portal-public
do
  test ! -e "$path" && test ! -L "$path" || exit 1
done
umask 022
install -d -m0755 "$release/hosting" "$release/intake"
cp -R "$TREE/site" "$release/site"
install -m0644 "$TREE/site.json" "$release/"
install -m0644 "$SRC"/hosting/build.py "$SRC"/hosting/server.py "$SRC"/hosting/verify.py "$release/hosting/"
install -m0644 "$SRC"/intake/intake.py "$SRC"/intake/automatic.py "$SRC"/intake/export_portal.py "$release/intake/"
chmod -R u=rwX,go=rX "$release"
ln -s releases/v1 "$prefix/current"
install -m0644 "$SRC"/hosting/db-portal*.service "$SRC"/hosting/db-portal-export.timer "$units/"
mkdir -p "$units/db-intake.service.d"
systemd-analyze verify db-portal-export.service db-portal-export.timer db-portal.service
systemctl daemon-reload
systemctl start db-portal-export.service
test -s /var/lib/db-portal-public/latest.json
install -m0644 "$SRC/hosting/80-db-portal.conf" "$hook"
systemctl daemon-reload
systemctl enable --now db-portal-export.timer db-portal.service
```

After the reader starts, run `python3 -B /opt/db-portal/current/hosting/verify.py /opt/db-portal/current`. It checks the complete static tree, the loopback routes, the two envelopes and denied paths. Check `systemctl show db-intake.service -p OnSuccess` and compare the next publication with the previous one. If the source is late, inspect the two timers and the exporter result first. Do not advance ingestion clocks manually. An intentionally unchanged publication may be healthy until its age or source times cross the stale threshold.

| Relative path | Expected result |
| --- | --- |
| `/` | Redirect to the main site with query preserved |
| `/dynamic-benchmark/?overview=202604-zh&intake=1#/overview` | Checked automatic window and separate archived receipts |
| `/dynamic-benchmark-atlas/` | Interactive atlas and Events subset, with link to both tables |
| `/dynamic-benchmark-atlas/portal/research/paper.html?lang=en` | Static study totals and downloads |
| `/counts/latest.json` and `/counts/previous.json` | Checked JSON with no-store cache policy |

## Upgrade and rollback

Stage future revisions beside the active release and recheck the hashes. When the installed units and schema remain compatible, replace `current` atomically and restart only `db-portal.service`. For rollback, point `current` to the previous validated tree and restart the reader again. Restore any changed unit files first. Never revert the live ledger to undo a frontend change.

To remove a first installation, remove only the named hook, reload systemd, then stop the new units. Keep any other drop-ins and all receiver state. Commands assume the paths above were newly created by this installation.

```sh
rm /etc/systemd/system/db-intake.service.d/80-db-portal.conf
systemctl daemon-reload
systemctl disable --now db-portal-export.timer db-portal.service
systemctl stop db-portal-export.service
systemctl is-active db-intake.timer
```

## Public handoff

Keep both Pages sites available. Only publish through a separately approved HTTPS reverse proxy with the required domain permissions and regulatory approvals. Route both path prefixes and the two exact count endpoints without caching JSON. Keep the upstream on loopback. Confirm TLS, DNS, both language routes, exports and at least two independent updates. The receipt digest check requires a secure browser context.

A later reviewed migration can make the backup workflow fetch only the authenticated public HTTPS counts, validate this exact schema and freshness, and mirror them under their original provenance on an isolated data ref. Test the backup readers in parallel before retiring the redundant source fetch and browser monitor. Do not relabel server data as Actions output or use a write token on the host. This build changes no shared schedule, data ref or publication setting.

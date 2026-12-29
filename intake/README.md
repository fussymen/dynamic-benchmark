# Private GDELT intake and a static portal receipt

The receiver runs independently of the six-page portal. It makes outbound HTTPS requests only, with standard TLS verification, no redirects, no user accounts on the source and no model calls. No web server or publishing credentials are needed on the receiver. Closing the browser only stops the separate, original browser monitor.

## What is measured

* [The GDELT Project](https://www.gdeltproject.org/) publishes a [quarter-hour index](https://data.gdeltproject.org/gdeltv2/lastupdate.txt). Keep the project credit and link when sharing the aggregates. Files are read only from that HTTPS origin. A batch label can lead the wall clock. Source modification, label and first receipt are separate UTC timestamps.
* [Events 2.0](https://data.gdeltproject.org/documentation/GDELT-Event_Codebook-V2.0.pdf) counts distinct GLOBALEVENTID values within each 61-field export. DATEADDED must match the batch. This is the same counting unit as the existing browser monitor.
* [GKG 2.1](https://data.gdeltproject.org/documentation/GDELT-Global_Knowledge_Graph_Codebook-V2.1.pdf) checks the record ID prefix, clock and 27 fields. It counts exact web document identifiers in collection 1 with an HTTP(S) prefix. Other rows are counted separately. No article requests, article text, person names, links or locations are stored. Different URLs can describe one story.
* The two counts overlap conceptually. Never add them or treat them as intents, coverage gains or scores. Neither file is a DOC article search or a reproduction of a research corpus. The official data access terms do not grant rights to redistribute the publishers' articles.
* A small **private** review queue takes up to eight identifiers carrying the EDUCATION theme per GKG batch, ordered by SHA-256. The low budget is for maintenance and checks of source quality. It does not estimate prevalence. Only a digest and the first processed batch reference persist. Exact repeats across batches use one slot. Reviewers can re-read a source file, check its stored digest and reproduce the selection without storing articles locally. If the source changes or disappears, the digest alone cannot reconstruct a record.
* No semantic routing, new questions, inference, automated admission or scoring occurs. No table links into the historical release or fixed evaluation. The existing primary v1.0 panel uses returned responses per form. Changing months or replacing a receipt never changes the panel. The separate SQLite replay uses synthetic results only.

## Operation

Use an isolated working directory on Linux with Python 3.11+ and systemd. Review the unit files before installation. Create a dedicated **system** user and group named `db-intake` with no login shell. Install the Python file read-only for that user at `/opt/db-intake/intake.py` and both units into `/etc/systemd/system`, owned by root. Do not replace an existing deployment without a backup. Verify the units, load the timer, then run one collection.

```sh
systemd-analyze verify /etc/systemd/system/db-intake.{service,timer}
systemctl daemon-reload
systemctl enable --now db-intake.timer
systemctl start db-intake.service
systemctl list-timers db-intake.timer
cd /var/lib/db-intake
runuser -u db-intake -- python3 -I -B /opt/db-intake/intake.py report
```

The oneshot normally returns to inactive. A successful exit can still contain deferred jobs. Check queue age, last receipt per table, conflicts and the rotating local log. Stop the timer and service before an offline database copy. Protect both the backup and the state directory. The timer persists across boots and checks every five minutes. The first run plans the latest available batch plus one previous slot per table. Subsequent runs fill every intervening quarter-hour, planning at most 96 new slots per table per tick. The schedule favors a recent job plus an older gap per table, with bounded runtimes. A permanently missing file stays visible with backoff. A fresh manifest supplies a size and publisher MD5 transport checksum for the indexed file. Gaps without that entry rely on verified HTTPS, ZIP member, bounds, CRC, row validation and recorded SHA-256. A repeat checks the stored digest without replacing a row.

Only a successful transaction adds a batch, its private review references and removes its job. Index and file failures use persisted retries from five minutes to six hours. HTTP 429 blocks requests to the source for at least one hour and honors longer Retry-After values up to 30 days. A changed known index entry marks a conflict and excludes that pair from export. An already selected public receipt requires a separate manual withdrawal. The system is single-writer. Use `repeat` only for diagnostics with the timer idle. SQLite uses at most 131072 pages with a 2 GiB free-space guard. Logs are capped at four 256 KiB files. Stop and archive before the cap. Units bound memory to 256 MiB and CPU to half of one core.

## Publish or roll back one aggregate

The only export is `receipt`, which selects the latest complete, conflict-free pair for this schema. Run it as the service user in the state directory. Compare the compact JSON line and its SHA-256 **including the final LF** through your authorized management channel. Only copy the JSON line to an operator-controlled location outside Git, with no BOM or additional output. Never copy logs, databases or accounts into a web repository.

On the operator machine with Node.js 22+, review the count and timestamp fields and use a clean branch. Replace the two command arguments with the local file and independently checked hex digest.

```sh
node intake/select.mjs /path/to/receipt.json EXPECTED_SHA256
node --test tests/*.test.mjs
python -B -m unittest discover -s intake -v
python -B -m unittest discover -s replay -v
```

Review the content-addressed JSON file and `overview/receipts/index.json` diff before publication. The index keeps eight selections. For rollback, run the same command with a prior verified file and the hash in its filename. Withdraw a suspect file from the fallback list as well. Pin a reviewed Git revision for publication. The browser verifies SHA-256 and an exact schema before rendering, falling back only to other selected receipts with a warning. This guards against corruption, not replacement of both the code and data by a compromised publisher. No automatic publication or continuous remote health signal is implied.

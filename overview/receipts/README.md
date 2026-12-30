# Input receipts

`quality.json` is the reviewed window envelope. Its SHA-256 covers the compact report object plus one LF, as downloaded from the portal. Each complete pair inside has the same format as a single receipt. The latest complete pair must match the first verified index entry. Null means missing or unverified, never zero.

Data source for every file in this directory: [The GDELT Project](https://www.gdeltproject.org/). Retain this credit and link when sharing the aggregates.

Each single receipt contains counts derived from a pair of Events and GKG archives from [the public index](https://data.gdeltproject.org/gdeltv2/lastupdate.txt). File hashes identify the source archives. A single receipt's filename is the SHA-256 of its compact JSON with final LF. Input counts are separate from the benchmark.

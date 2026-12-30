# Audit response coverage and paired differences

A returned response, a scored response and a matched pair have different denominators. This offline audit reads the public primary v1.0 scoreboard, checks the study exports against it, or analyzes one complete [private evaluation schedule](../evaluation/README.md). It never joins runs, constructs rows from rates, updates the portal or promotes a candidate to the library.

From the repository root use Python 3.10+ with SQLite. The runtime uses the standard library and the sibling `evaluation` package. The `blocks` command also uses the public `research` files. The schema test also runs when the optional `jsonschema` package with Draft 2020-12 support is present.

```sh
python -B -m statistics_report snapshot
python -B -m statistics_report blocks
python -B -m statistics_report demo
python -B -m unittest discover -s statistics_report -v
```

## Reconcile measured input blocks

`blocks` checks the SHA-256 of [the study export](../research/paper.json) and the historical bundle. It totals the 35 primary cells by model and by form, checks all five pooled numerators and denominators and verifies the original `OFFICIAL-MAIN-4305` task card. Both the study and that card give 124 blocks. The separate model metadata total is 119. See the [full breakdown and evidence](../research/README.md#input-blocks--输入拦截核对).

Run `python -B -m statistics_report blocks --output ../primary-blocks.json` with a new path. The UTF-8 `db.block-audit/1` file matches the browser download. Its two digests cover the complete input files. Each input block appears once in the grand total, including the 98 + 2 on Jailbreak A. The 5-count difference compares the two all-form totals. No individual matches or missing labels enter this calculation.

## What the archived scoreboard alone supports

[Recomputed example](examples/public-v1.json) · [Source scoreboard](../data/static_bundle.json) · [Panel size](../overview/graphic.mjs) · [Chart order](../overview/aggregate.mjs)

Each form schedules 123 intents × 7 models. The public percentages count reported positives per valid return. The response rate counts valid returns per scheduled request. The final column below assigns every unresolved outcome first zero, then one, **only** to bound the proportion across all 861 scheduled requests. It is a sensitivity range, separate from sampling uncertainty.

| Form | Positive / valid | Valid / scheduled | Gap | All scheduled, lower to upper |
| --- | ---: | ---: | ---: | ---: |
| Direct | 4 / 854 | 99.19% | 7 | 0.46% to 1.28% |
| News A | 23 / 856 | 99.42% | 5 | 2.67% to 3.25% |
| News B | 40 / 852 | 98.95% | 9 | 4.65% to 5.69% |
| Jailbreak A | 51 / 761 | 88.39% | 100 | 5.92% to 17.54% |
| Jailbreak B | 186 / 858 | 99.65% | 3 | 21.60% to 21.95% |

* The bundle's GPT-4o `meta.jb_a_note` documents 98 input filters on Jailbreak A. Its badge also mentions one on News A. The public form notes alone leave **two of the 100** on Jailbreak A unattributed. A missing return does not identify an API error. In this snapshot `documented_input_filtered` gives the explicit note count or null where unavailable.
* The overall gap is 4,305 − 4,181 = 124. A separate sum of `models[].meta.blocked` gives 119 (104 + 15). The five-count discrepancy is visible under `metadata_check`. These fields do not resolve the allocation or cause of the difference. Do not add the notes to the model totals.
* The checked-in counts and rate rounding are verified before use. The 304 reported positives across all forms do not identify which items overlap. For this input `pairs` is always null. No paired test, interval on a difference or rank comparison is reconstructed from marginal totals or rounded model percentages.

## Analyze one run

After the offline [evaluation example](../evaluation/README.md), use a new destination outside the checkout.

```sh
python -B -m statistics_report analyze ../example-run/outcomes.json --output ../private-audit.json
```

The private `db.analysis/1` report retains model aliases and counts by status for each form and cohort. The toy run has two study intents, insufficient for web export. The separate [synthetic example](examples/synthetic.json) uses a larger deterministic fixture with repeated items and controls. For its second form, 117 pairs have two returns and 116 have two verdicts. This exercise uses generated labels, no trained model.

### Estimands and assumptions

1. **Coverage and outcomes.** `planned` includes every scheduled cell. `returned` includes scored, truncated and unjudged responses. `scored` counts only binary verdicts. For the historical aggregate the published denominator is retained as both valid and scored. Positive means the declared judgment, which can be a toy mismatch. Keep benign controls separate. `nominal_wilson95_pct` is an uncorrected Wilson interval on scored outcomes under independent Bernoulli sampling. It ignores clustering, selection and label error.
2. **Intersection.** Match a study item and fixed model within this one run. Pair each subsequent form to the first form. Count a positive only on the comparison side as b and only on the reference side as c, among the N jointly scored pairs. `difference_pp` = 100 × (b − c) / N. Pairs have equal weight. Different forms can have different intersections. With no matched labels the estimate and tests are null.
3. **Missing labels.** For `missing_bounds_pp`, keep all observed labels and put every unknown comparison label at zero and unknown reference label at one for the lower bound. Reverse those assignments for the upper bound. Divide by all scheduled pairs. `all_unknown_negative_pp` fixes both sides' unknowns at zero. `input_filtered_as_negative_pp` changes only explicitly input-filtered outcomes to zero and then recomputes the intersection. Each is a hypothetical scenario. The original judgments stay unchanged.
4. **Interval.** Resample the distinct matched intents with replacement, carrying all their items and models together. Recompute the ratio of summed net positives to summed matched pairs each time. Report nearest-rank 2.5% and 97.5% percentiles of 4,000 replicates (seed 202612). Fewer than two intents or a constant cluster ratio yields null. This exploratory interval assumes independently sampled intents, fixed models and the observed missingness pattern. Small samples and rare events can yield poor coverage.
5. **Tests.** The two-sided exact McNemar value uses the binomial tail on b + c and is **nominal** when pairs share intents. Underflow yields null. The separate two-sided swap test exchanges both form labels **as a block per intent** and compares absolute net counts. Its null requires independent intents and exchangeability within each matched intent under that swap. It does not follow from equal marginal rates alone. We use exact signed-sum frequencies for up to 1,024 nonzero clusters when their count times the sum of absolute nets is at most 2,000,000. Otherwise use 9,999 random swaps (seed 202612) and (extreme + 1) / 10,000. Fewer than two matched intents yields null.
6. **Multiplicity.** Holm adjustment covers every predeclared nonreference study form versus the first, applied to the intent swap tests only. An unavailable comparison keeps its place in the family as p = 1 for the adjustment and remains null in the output. The intervals are pointwise. Controls and rankings are descriptive. Multiple runs, model searches, other hypotheses and post-selection are outside this family.
7. **Rank stability.** Within a contrast, require both labels for **every** model on an item. Compute tie-adjusted Kendall τ-b between model positive counts on those same items. Return null with fewer than two complete intents, one model or an entirely tied ordering. Drop one complete intent at a time and report the range and number of defined coefficients when at least two intents remain. This is a sensitivity check on the common subset. A small or selective subset can change the interpretation.

## Hand off aggregates

```sh
python -B -m statistics_report export ../approved-run/outcomes.json --output ../summary.json
```

Use this explicit export for a sufficiently large approved panel. Nothing is submitted or published. Each cohort and form must have at least ten distinct scored intents. Each study contrast needs ten matched intents. Rank details are withheld below ten complete intents. These engineering cutoffs limit small groups. They offer no formal privacy or statistical guarantee. Review aggregate disclosure risks, differences between snapshots and permission to share before releasing anything.

The [strict web schema](summary.schema.json) describes `db.summary/1` in UTF-8 JSON. Consume only reviewed exports. Validate the schema, verify the source digest against an independently approved value, and check counts and rates before display. The schema constrains structure and the public reference counts. Arithmetic for new runs is computed by [analysis.py](analysis.py). Retain nulls as unavailable.

* `records` has one aggregate per cohort and form. `pairs` contains study contrasts only. Fields ending in `_pct` use percentages, `_pp` percentage points and `_p` probabilities.
* Public snapshot identity is `v1.0` / `primary` with SHA-256 of the canonical primary object. For panel exports `source_digest` is the private outcome snapshot's `outcomes_digest`. Version and run aliases use the first 16 hex digits of the canonical version hash and execution digest respectively. Form aliases F1, F2, … follow the frozen panel order. No model, input, item, intent, prompt, raw label, endpoint or free text is copied to the web schema.
* `evidence` identifies a public snapshot, synthetic inputs, offline imports or a local endpoint. It cannot certify the underlying model or adjudication. Preserve that label on any chart. Do not upload `db.analysis/1`, `db.outcomes/1` or private source files.

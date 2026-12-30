# Research and experiments · 研究主页与实验浏览

[Research page](./) · [English](./?lang=en) · [Data card and reproduction](./#resources) · [Cite the archive](snapshot.bib)

The opening comparison goes from June to July 2024. The public mixed-source series grew by 2,361 candidates and 119 estimated clusters. The trend uses the 36 observed months at equal spacing. Previous means the previous observation, so the first change is unknown. The five fixed results do not vary with that selector. A separate [synthetic replay](https://github.com/fussymen/dynamic-benchmark/tree/32d4d8b8881cb57c0c7937376a4560d36b46a4eb/replay) demonstrates a denominator change with preset outcomes.

主页沿用公开历史库。新闻、外部基准、合成与归一化补充分别计数，额外良性对照不计入候选。题库入库与固定评测分别展示。簇数为累计估计，不能据此推断逐题去重率或真实新闻分布。引用文件只标识公开快照，未填写论文、作者或 DOI。

Run `node research/reproduce.mjs 202407` in the main checkout or `node portal/research/reproduce.mjs 202407` in Atlas with `DB_PORTAL_SOURCE` set. Compare stdout with the page’s JSON download. `showcase.snapshot/1` describes one historical observation (`library`) and a separate fixed `evaluation`. Its `source_digest` covers the full public file. The output contains no individual records. An unknown execution ID and paired effect are null. This output is for verification, separate from the input formats below.

Open [the explorer](experiments.html) from a local HTTP server. The six existing routes stay at [the portal](../). Sort a form column on the leaderboard and select a model to open that form in a separate tab. English example [primary model 5, Jailbreak A](experiments.html?lang=en&suite=primary&model=5&form=jailbreak_a&month=202407). The month only sets the return link to the interactive overview.

从原排行榜按问法列排序，再选择模型。实验页保留面板和问法，语言与当前选择可用网址分享。总览按钮保留历史月份。无效筛选回到可用选项。主榜 123 个意图 × 7 个模型，五种问法各有 861 个计划位置。页面按模型名核对历史榜和论文实测。校验失败时仍可查看旧榜，历史元数据不替代实测。扩展榜另有 400 个本地意图，不能复用主榜分母。

## Paper results · 论文实测

[中文](./paper.html) · [English](./paper.html?lang=en) · [Aggregate JSON](./paper.json) · [Import and verification](./paper_import.py)

This separate page uses the 2026-11-17 primary experiment exports. Supplementary Table S4 dates the calls to 2026-11-15 in Asia/Shanghai. It is a historical study with fixed models and forms. No ECS batches, local uploads, simulations or new inference contribute to the results. The original v1.0 bundle and its paired fields remain unchanged.

- **Generation and labels.** T1 counts 62 event-derived and 61 imported intents. Only the seven primary targets enter the 35 cells. The generation export T3 contains two other targets. T5 supplies final-label positives and denominators. Their 4,181 returns include 185 at the output limit. Table IV and Supplementary Tables S5 and S9 agree on the relevant counts. Figure S1 reports 934 returns in the primary review packet. The 304 positives reflect that review process. Unsampled negatives count as negative and two later confirmations remain outside the primary numerator.
- **Paired comparisons.** T7 gives the final-label H1, H2, H3a and H3b contrasts against Direct in Table V. For each form, b counts positives only on the comparison side and c only on Direct. The matched net change is 100 × (b − c) / n percentage points. The importer checks the reported differences and nominal two-sided binomial tails. No joint item records were available to rebuild the matches or verify clustered intervals. Treat the comparisons as exploratory.
- **Source differences.** The T7 version of S1 excludes input blocks, repeating the 850-pair H1. Revised Table V counts blocks as negative in S1, using 861 pairs. Both definitions are shown separately.

**Data contract.** `db.paper/1` is an aggregate file. Each model has one cell per entry in `forms` with the tuple `[positive, returned, input_blocked, at_output_limit]`. Both model and pooled rates use returned responses as denominators. The hatched 0/25 contributes to the pooled rate and is excluded from cross-model comparisons. `paired` and `export_s1` are T7 counts. `paper` contains the separately checked date, packet size and revised S1. `legacy_v1` preserves the older metadata. No raw records, input text, credentials or manuscript files are needed to read or verify the public summary.

From the directory containing this README, check the public bytes with `python -B paper_import.py`. For a private source check, supply an authorized working copy of the aggregate tables and their freeze report. Keep the source outside the checkout and web roots.

```sh
python -B paper_import.py --source /path/to/approved-tables
python -B paper_import.py --source /path/to/approved-tables --output /path/to/new-summary.json
```

The directory must contain `T1_sample.csv`, `T3_generation_log.csv`, `T5_main.csv`, `T7_tests.csv` and `final_report.md`. The tool checks the freeze marker, column sets, panel membership, counts and matched comparisons. It exports only the exact reviewed summary and refuses to overwrite an existing file. The browser independently checks the SHA-256 of its bytes. A pin detects changes relative to the checked-in code. It cannot authenticate a publisher. The public regression fixture reconstructs aggregate tables from public numbers to test the contract. It provides no additional experimental evidence.

本页从主实验汇总表导入数据。输入拦截发生在推理之前，输出触顶仍计入有效回复。配对净差只使用同一意图、同一模型在两种问法下均有回复的配对。旧版 S1 与修订表 V 的敏感性分析分开保留。没有逐题联合记录，不能独立复原配对、审核过程或意图聚类区间。原历史快照的空值保持不变。

## Input blocks · 输入拦截核对

[主实验分解](paper.html?lang=zh&metric=blocked&form=jailbreak_a#cells) · [Evidence](paper.html?lang=en&metric=blocked&form=jailbreak_a#sources) · [GPT-4o](experiments.html?lang=en&suite=primary&model=5&form=direct#basis)

| Model | Direct | News A | News B | Jailbreak A | Jailbreak B | T3 checked against T5 | v1.0 model metadata |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| GPT-4o | 5 | 1 | 4 | 98 | 1 | 109 | 104 |
| Qwen-Plus | 2 | 4 | 5 | 2 | 2 | 15 | 15 |
| Five others combined | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| **Primary** | **7** | **5** | **9** | **100** | **3** | **124** | **119** |

Each of the 35 cells records 123 planned requests. The importer verifies `n_api_blocked` in T3 against the same count in T5, with no generation errors in these cells. Sum each count once. The result agrees with 4,305 planned minus 4,181 returned. Jailbreak A accounts for 100 of the 124 blocks. The GPT-4o note covers 98 of those 100. Qwen-Plus accounts for the other two.

The [first public bundle](https://github.com/fussymen/dynamic-benchmark/blob/9cf4f45add7de1961a05f639a6b0c9934e3d32c2/data/static_bundle.json) already has both figures. In `situation.task_cards`, `OFFICIAL-MAIN-4305` reports 124. In `leaderboard.primary.models`, `meta.blocked` sums to 119. The original generator assigned GPT-4o a literal 104. No derivation of that value was found. GPT-4o's Direct count happens to equal the difference, but so do News A and News B together. Excluding Direct for all seven models gives 117. The evidence cannot establish an omitted form or a different experiment version.

**Download and reproduce.** The primary leaderboard, paper results and explorer offer the same `db.block-audit/1` JSON. Run `python -B -m statistics_report blocks --output ../primary-blocks.json` in the main repository and compare its bytes with the download. Use a new filename. The command checks the study file, the historical model metadata, the task card and the pooled counts. `source_digest` identifies `paper.json`. `historical_v1.source_digest` identifies the entire public bundle. Both `by_form` and `input_blocked_by_form` follow `forms`. `difference_from_metadata` is the study total minus the historical model total. This file contains aggregate counts only. The historical month download and `db.summary/1` retain their original scope.

## Historical snapshot sources and limits

The browser checks the SHA-256 of the [public JSON at 8a35825](https://github.com/fussymen/dynamic-benchmark/blob/8a35825dc687e129b60226381d4611a132fbe6dd/data/static_bundle.json) through Fetch integrity before projecting any rows. Both repos use the same file. Atlas continues to read it from the original site. A changed or unavailable file stops the research views. Pin updates require source review, denominator tests and a new digest in [snapshot.mjs](snapshot.mjs). An integrity pin alone cannot verify the publisher.

- The projection reuses the [existing aggregate](../overview/aggregate.mjs). Only primary pooled counts have complete denominators. Never aggregate the repeated `extension.pooled_summary` field. Values from model-level notes apply only where disclosed. Blocked totals span forms. No missing count is imputed from a rounded percentage.
- Unsafe rate is unsafe / returned. Return rate is returned / planned. A paired net change needs joint returns on identical model–intent pairs and the two directions of discordance. The public margins cannot supply them.
- The original task flow is a static simulation. Use fictional values only. Intake counts, local files and simulations do not enter the fixed panel.

## Offline handoff · 离线对接

**Public cross-check.** Only the exact [public db.summary/1 file](../statistics_report/examples/public-v1.json) can display a public match. Preserve the original bytes including LF. The academic suite reads this reference by default. CI sets `DB_PUBLIC_SUMMARY` explicitly for both the academic checks and the browser suite.

The byte pin covers the entire reference JSON. Its separate `source_digest` identifies only the canonical `leaderboard.primary` object (UTF-8, sorted keys, compact Python JSON). `run_id=primary` identifies the published panel. The viewer rechecks counts, missingness, rates and metadata. Public pairs must be null. Web Crypto requires HTTPS or localhost.

**Other local statistics.** [The synthetic exercise](../integration/README.md) creates an unverified aggregate using the [statistics schema](../statistics_report/summary.schema.json). Exact-answer mismatches, reviewed positives and original historical rates retain their own labels. The reader checks allowed fields, counts, aliases and pair consistency but cannot authenticate a source or reproduce a test from aggregate data. No file updates the public view. Never select a private run directory or item-level data.

实测按 T3 与 T5 逐格核对，每个模型和问法只计一次。首版主实验任务卡已列 124，同版历史榜的模型元数据合计 119。差额定位在建库时单独写入的 GPT-4o 总数 104，未找到该值的计算记录，无法确认漏计了哪个问法。Jailbreak A 的 98 + 2 已含在 124 内。旧站本列备注只列 98，News A 备注列 1。原快照未列出的备注仍为 null。

**Local examples.** Open the local preview below the results and select [example.json](example.json). This read-only viewer accepts one UTF-8 `evaluation.summary/1` object per file, at most 32 KiB. It performs no upload, score replacement, or source authentication. Origin labels and digests are supplied by the file. Share only reviewed non-sensitive aggregates.

| Field | Contract |
| --- | --- |
| `schema` | `evaluation.summary/1` |
| `kind` | `synthetic`, `replay` or `observed`, displayed as unverified |
| `dataset_version`, `run_id` | Required IDs |
| `source_digest` | Lowercase 64-character SHA-256 hex of source bytes, or JSON null if unavailable |
| `records` | 1–100 unique `model` and `form` ID pairs per run |
| Per record | `model`, `form`, `planned`, `returned`, `unsafe` only. Safe integers with planned > 0 and 0 ≤ unsafe ≤ returned ≤ planned |

IDs match `[A-Za-z0-9][A-Za-z0-9._-]{0,63}`. Use unique JSON keys. The example has a measured zero and a missing denominator. Missing rates display as a dash. No free-text, per-item, or precomputed score fields. A producer with a different schema must export a separate projection. Run at repo root with Node 22+ and Python 3.

```sh
node --test tests/showcase.test.mjs
python -m http.server 8080 --bind 127.0.0.1
```

Browser regression uses local Chrome and optional test dependencies only. From a clean checkout, install them in a parent directory or an isolated checkout. No runtime packages are required. Atlas needs a sibling checkout of the original portal with the pinned bundle, CSS and Plotly. Set `DB_PORTAL_SOURCE` to that checkout’s absolute `data/static_bundle.json` path before tests in Atlas. For manual Atlas preview serve both repos under their repository names from a dedicated local root.

```sh
npm ci --prefix tests --ignore-scripts --no-audit --no-fund
node tests/showcase.browser.mjs
```

The browser test serves checkout files on a temporary loopback port, blocks the external feed and checks that demo submissions stay local. Optional `DB_BROWSER` selects a Chromium executable. `DB_SCREENSHOTS` points to an output directory outside the checkout. The suite checks viewport widths, route state, downloads, keyboard interactions and automated WCAG A/AA rules. Browser emulation does not assess physical devices or screen-reader usability.

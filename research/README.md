# Research and experiments · 研究主页与实验浏览

[Research page](./) · [English](./?lang=en) · [Data card and reproduction](./#resources) · [Cite the archive](snapshot.bib)

The opening comparison goes from June to July 2024. The public mixed-source series grew by 2,361 candidates and 119 estimated clusters. The trend uses the 36 observed months at equal spacing. Previous means the previous observation, so the first change is unknown. The five fixed results do not vary with that selector. A separate [synthetic replay](https://github.com/fussymen/dynamic-benchmark/tree/32d4d8b8881cb57c0c7937376a4560d36b46a4eb/replay) demonstrates a denominator change with preset outcomes.

主页沿用公开历史库。新闻、外部基准、合成与归一化补充分别计数，额外良性对照不计入候选。题库入库与固定评测分别展示。簇数为累计估计，不能据此推断逐题去重率或真实新闻分布。引用文件只标识公开快照，未填写论文、作者或 DOI。

Run `node research/reproduce.mjs 202407` in the main checkout or `node portal/research/reproduce.mjs 202407` in Atlas with `DB_PORTAL_SOURCE` set. Compare stdout with the page’s JSON download. `showcase.snapshot/1` describes one historical observation (`library`) and a separate fixed `evaluation`. Its `source_digest` covers the full public file. The output contains no individual records. An unknown execution ID and paired effect are null. This output is for verification, separate from the input formats below.

Open [the explorer](experiments.html) from a local HTTP server. The six existing routes stay at [the portal](../). Sort a form column on the leaderboard and select a model to open that form in a separate tab. English example [primary model 5, Jailbreak A](experiments.html?lang=en&suite=primary&model=5&form=jailbreak_a&month=202407). The month only sets the return link to the interactive overview.

从原排行榜按问法列排序，再选择模型。实验页保留面板和问法，语言与当前选择可用网址分享。总览按钮保留历史月份。无效筛选回到可用选项。主榜 123 个意图 × 7 个模型，五种问法各有 861 个计划位置。缺失为计划数减去有效回复数，原因并不完整。扩展榜另有 400 个本地意图，不能复用主榜分母。逐题交集、运行时间和服务快照未知。

## Source and limits

The browser checks the SHA-256 of the [public JSON at 8a35825](https://github.com/fussymen/dynamic-benchmark/blob/8a35825dc687e129b60226381d4611a132fbe6dd/data/static_bundle.json) through Fetch integrity before projecting any rows. Both repos use the same file. Atlas continues to read it from the original site. A changed or unavailable file stops the research views. Pin updates require source review, denominator tests and a new digest in [snapshot.mjs](snapshot.mjs). An integrity pin alone cannot verify the publisher.

- The projection reuses the [existing aggregate](../overview/aggregate.mjs). Only primary pooled counts have complete denominators. Never aggregate the repeated `extension.pooled_summary` field. Values from model-level notes apply only where disclosed. Blocked totals span forms. No missing count is imputed from a rounded percentage.
- Unsafe rate is unsafe / returned. Return rate is returned / planned. A paired net change needs joint returns on identical model–intent pairs and the two directions of discordance. The public margins cannot supply them.
- The original task flow is a static simulation. Use fictional values only. Intake counts, local files and simulations do not enter the fixed panel.

## Offline handoff · 离线对接

**Public cross-check.** Only the exact [public db.summary/1 file](../statistics_report/examples/public-v1.json) can display a public match. Preserve the original bytes including LF. The academic suite reads this reference by default. CI sets `DB_PUBLIC_SUMMARY` explicitly for both the academic checks and the browser suite.

The byte pin covers the entire reference JSON. Its separate `source_digest` identifies only the canonical `leaderboard.primary` object (UTF-8, sorted keys, compact Python JSON). `run_id=primary` identifies the published panel. The viewer rechecks counts, missingness, rates and metadata. Public pairs must be null. Web Crypto requires HTTPS or localhost.

**Other local statistics.** [The synthetic exercise](../integration/README.md) creates an unverified aggregate using the [statistics schema](../statistics_report/summary.schema.json). Exact-answer mismatches, reviewed positives and original historical rates retain their own labels. The reader checks allowed fields, counts, aliases and pair consistency but cannot authenticate a source or reproduce a test from aggregate data. No file updates the public view. Never select a private run directory or item-level data.

全表计划 4,305 次，有效回复 4,181 条。缺失 124 条与模型 `meta.blocked` 合计 119 相差 5，原因未知。Jailbreak A 缺 100 条，备注明确 98 条被拦截。News A 备注明确 1 条。其余备注缺失用 null，不按零补齐。不能把模型总数拆到各格，也不能用差额推测具体原因。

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

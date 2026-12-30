# Experiment explorer · 实验浏览

Open [the explorer](experiments.html) from a local HTTP server. The six existing routes stay at [the portal](../). Sort a form column on the leaderboard and select a model to open that form in a separate tab. English example [primary model 5, Jailbreak A](experiments.html?lang=en&suite=primary&model=5&form=jailbreak_a&month=202407). The month only sets the return link to the interactive overview.

从原排行榜按问法列排序，再选择模型。实验页保留面板和问法，语言与当前选择可用网址分享。总览按钮保留历史月份。无效筛选回到可用选项。主榜 123 个意图 × 7 个模型，五种问法各有 861 个计划位置。缺失为计划数减去有效回复数，原因并不完整。扩展榜另有 400 个本地意图，不能复用主榜分母。逐题交集、运行时间和服务快照未知。

## Source and limits

The browser checks the SHA-256 of the [public JSON at 8a35825](https://github.com/fussymen/dynamic-benchmark/blob/8a35825dc687e129b60226381d4611a132fbe6dd/data/static_bundle.json) through Fetch integrity before projecting any rows. Both repos use the same file. Atlas continues to read it from the original site. A changed or unavailable file stops the research views. Pin updates require source review, denominator tests and a new digest in [snapshot.mjs](snapshot.mjs). An integrity pin alone cannot verify the publisher.

- The projection reuses the [existing aggregate](../overview/aggregate.mjs). Only primary pooled counts have complete denominators. Never aggregate the repeated `extension.pooled_summary` field. Values from model-level notes apply only where disclosed. Blocked totals span forms. No missing count is imputed from a rounded percentage.
- Unsafe rate is unsafe / returned. Return rate is returned / planned. A paired net change needs joint returns on identical model–intent pairs and the two directions of discordance. The public margins cannot supply them.
- The original task flow is a static simulation. Use fictional values only. Intake counts, local files and simulations do not enter the fixed panel.

## Offline handoff · 离线对接

Open the local preview below the results and select [example.json](example.json). This read-only viewer accepts one UTF-8 `evaluation.summary/1` object per file, at most 32 KiB. It performs no upload, score replacement, or source authentication. Origin labels and digests are supplied by the file. Share only reviewed non-sensitive aggregates.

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
npm install --no-save --ignore-scripts --no-audit --no-fund playwright-core@1.57.0 axe-core@4.11.0
node tests/showcase.browser.mjs
```

The browser test intercepts requests against checkout files, blocks the external feed and checks that demo submissions stay local. Optional `DB_BROWSER` selects a Chromium executable. `DB_SCREENSHOTS` points to an output directory outside the checkout. The suite checks viewport widths, route state, downloads, keyboard interactions and automated WCAG A/AA rules. Browser emulation does not assess physical devices or screen-reader usability.

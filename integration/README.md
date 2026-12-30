# Follow a synthetic change from selection to an offline export

Run in a full checkout with Python 3.12 (SQLite) and Node.js 22+. The command uses standard libraries, temporary files and a loopback HTTP fixture. No live query, account, weights, GPU or external service is needed.

```sh
python -B -m reproduce integration
```

The receipt on stdout describes the input, selected versions, attempts and the counts returned by the actual browser parser. For a file to inspect, use an unused path outside the checkout. In a second terminal the optional preview can serve the pages on a random local port.

```sh
python -B -m reproduce integration --output ../library-summary.json
python -B -m integration.preview
```

Open the printed address. Expand the local preview, select the generated file, then try [the exact public file](../statistics_report/examples/public-v1.json). The first is an **unverified synthetic exercise** with a real loopback transport. The second must match the frozen public bytes and five primary margins. Files stay in the browser. Stop the server with Ctrl+C. It serves portal assets on loopback only and blocks external feed requests. Use a clean checkout without private files.

## What to expect

| Stage | Check |
| --- | --- |
| [Document screening](library.py) | Read only the built-in synthetic DOC archive. Use the existing 18 toy candidates and 3 prior tasks. Add 7 distinct prior library tasks with orthogonal coordinates before scoring, yielding 10 references. Existing vectors are zero-padded in both spaces. This fixture has its own frozen encoders and review. |
| [Simulated review](fixtures/screening.json) | Review five decisions against the exact audit. Only two distinct activities are proposed. Thirteen remain unreviewed. The 10 active routes alone cannot authorize entry. Objective labels and later outcomes are never inputs. |
| [Registration](../registry/README.md) | Map library-v0 and library-v1 to demo-0001 and demo-0002. Registry source IDs carry 40 hex characters of a source digest with collision checking. Run IDs bind the prior list or proposal. Two separate, prewritten mock decisions cover exact registry source and manifest bytes. Replay version two after rollback and require the active pointer to remain on version one. Re-select version two and compare all 12 items. |
| [Control panel](controlled.py) | Bind the cumulative snapshot and latest manifest to a new execution. Two scripted responders copy titles in two forms for the 12 distinct tasks. No trained model participates. Labels are derived from exact mismatches only after registration. |
| [Resume](../evaluation/README.md) | The first response is a temporary error. Pause after two attempts, leaving 47 slots, then reopen the same ledger. There are 49 attempts for 48 slots. A repeat adds none. The temporary database and all item-level results are discarded. |
| [Statistics](../statistics_report/README.md) | F1 has 23 returns, 23 scored and 0 mismatches. F2 has 24 returns, 23 scored and 2 mismatches. A documented input filter and a truncated answer have different meanings. There are 23 joint returns, 22 joint scores and 12 matched intents. The export uses the original minimum group thresholds. |
| [Browser reader](../research/evaluation.mjs) | Validate the aggregate and independently check the frozen reference. A single matched denominator applies only to its own comparison. Keep the historical paired effect unavailable. No export or local preview publishes a result. |

The synthetic service binds an ephemeral port. Execution identifiers and the outcome digest cover the transport and can change on a fresh run. Compare proposal, manifest, panel and marginal-count digests and the actual pairs across runs. A digest checks content, not a reviewer's identity. These mock approvals are test inputs only. No general approval generator or live ingestion path is provided.

## Full verification

```sh
python -B -m reproduce check
python -B -m reproduce check integration
node --test tests/showcase.academic.test.mjs
```

The last two commands repeat parts of the first. See [CI setup](../reproduce/CHECKS.md) for the optional JSON Schema dependency and [the research guide](../research/README.md) for the Chrome suite. The original `python -B -m reproduce` and the minimal container keep their two independent examples. The complete cross-module run needs the full checkout.

## 中文速查

在仓库根目录运行第一条命令即可核验全链路。需要手动查看时，按第二组命令导出到仓库外并启动仅本机可见的预览。在「本地预览评测汇总 JSON」里先选择生成文件，再选择原始公开汇总。前者标记本地未核验，后者必须通过整份文件和五列分母核对。本机回环服务只按脚本回显图书馆标题，不会访问外部模型。模拟复核与版本登记决定各自独立，未审核条目、实测标签和公开主榜互不回写。真实材料需要单独授权、审批和发布审查。

# 从 DOC 记录到离线候选

仅使用 Python 3.10+ 标准库。在仓库根目录运行，下例的输出文件须为新路径，放在仓库外。无网络也能重放。代码不更新采集服务、门户、正式版本、评测面板或得分。

## 1 · 固定检索和筛选

```sh
python -m selection.doc selection/examples/query.json --archive selection/examples/capture.json --out ../docs.json
python -m unittest discover -s selection/tests -v
```

[合成查询](examples/query.json)和[构造的 ArticleList](examples/capture.json)只用 example.org 的图书馆例子。8 行保留 4 个文档标识，另有重复、语言不符、字段缺失、窗外各 1 行。达到上限会标记 `cap_reached`。未达上限也不能证明召回完整。

- 只读 [The GDELT Project](https://www.gdeltproject.org/) 的 [DOC 2.0 ArticleList](https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/) 格式。固定 HTTPS 端点、JSON、DateAsc、绝对起止 UTC、上限 1–250。语言在本地过滤，位于服务端截断之后。保留完整检索式与实际请求 URL，**只能填写可向服务公开的检索条件**。查询版本、抽样和过滤条件都是本例选择，无法据此还原历史检索式或文章清单。老窗口请使用有权处理的本地存档，不假定服务仍可回查。
- `selection.doc-capture/v1` 是离线封装。用真实存档时指定 `kind=archive`，如实记录获取时刻 `retrieved_at`、原始 `response`、`plan_digest` 与 `response_digest`。分别对查询 JSON 和响应 JSON 调用 `selection.common.digest`。所有 JSON 为无 BOM 的 UTF-8，摘要为 Python 按键排序、无多余空白、直接输出 Unicode、无末尾换行的 JSON 的 SHA-256 小写十六进制。拒绝重名键、摘要不符、获取早于结束时刻及不支持的顶层结构。摘要便于复查一致性，不能认证来源或证明历史上确实执行了查询。
- `selection.doc-receipt/v1` 的 `source_digest` 覆盖整个 capture。检查非空标题和语言、HTTP(S) 地址、`seendate` 在本地半开区间 `[start, end)`。本地规则不能补回服务端未返回的边界记录。仅去掉 URL 片段，保留查询串，对 UTF-8 地址取 SHA-256 做 `source_id`。重复时取最早观测，同刻取较小的标题摘要。相同 URL 的内容更新可能被折叠，转载和别名仍可能漏掉。**这些计数只涉及文档**。不能将 Events、GKG、门户快照或空错误页当作 DOC。
- `seen_at` 只代表 DOC 元数据中的观测时间。入池前还需私下核实来源许可、发布时间、主题、标题与摘要，核对分类和单一目标，保留独立复核记录。离线重放要按当时真正已知的时间切分，不能把今天首次取回的旧文档回填到当年的参考集。没有文章正文抓取、自动标注或模型推理。私有查询、原始记录、摘要指纹和下游清单均须留在受控环境，转用 GDELT 数据须保留来源和链接。

### 可选的单次联网

确认查询和使用权限后才运行。将 `query.json` 换成新的可用时间窗，所有请求串行复用同一台机器同一个私有状态目录。以下命令不会在测试中执行。

```sh
python -m selection.doc ../query.json --fetch ../private-state --out ../receipt.json
```

状态目录须已存在。每次显式调用最多请求一次，超时 15 秒，响应上限 4 MiB，不跟随重定向。无自动翻页、重试或其他来源替代。成功只写收据，不缓存原文。需要逐字重放时另用合法存档。HTTP 403/429 至少暂停一小时，其他错误至少五分钟，成功至少一分钟，取与服务端 Retry-After 较晚者。`doc.next` 是允许下次人工检查的 UTC 秒数，并非自动恢复许可。先解决权限和服务限制，勿更换目录规避暂停。中断残留 `doc.lock` 时保持停止，核查无并发请求且已满足服务限制后人工恢复。以上仅为本地保护，不能协调多机请求。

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

## 2 · 本月候选与独立意图

接上面的合成收据，以下命令生成新目录及 UTF-8 JSON。向量是特意设计的低维数值，涵盖相似表述、阈值等号和明显错配。没有训练或调用编码器。模拟决定只绑定随附例子。

```sh
python -m selection.demo ../docs.json ../library
python -m selection.intents ../library/pool.json --docs ../docs.json --out ../library/audit.json
python -m selection.calibration ../library/pairs.json --out ../library/pair-report.json
python -m selection.intents ../library/pool.json --docs ../docs.json --reviews selection/examples/review.json --out ../library/proposed.json
```

[图书馆样例](demo.py)用 4 个文档产生 18 条构造记录。4 条未通过筛选，14 条可计分，只有 13 个规范化字符串。对照含 3 条记录的旧版，新增 12 个字符串、7 个估计簇。新颖度分流给出 10 条 active、3 条 refresh 和 1 条 reject。两种空间可能给出不同答案。例如 k 的意图与旧条目相近，联合向量却相距很远。5 条模拟人工决定最终仅提议 d 和 g。不得外推到真实数据。

### 输入合同

- `selection.pool/v1` 使用 `dataset_version` 指向拟议新版本，另列 `base_version`、`run_id`、`month`（UTC YYYY-MM）、`kind`（synthetic 或 reviewed）、`taxonomy`（二级类别 ID 到领域 ID）、两个固定表示版本 `seed_encoder`、`joint_encoder` 和 `encoder_frozen_at`。实际复核须固化编码器、映射和训练截止时间。提供方须核对训练数据及变体血缘，元数据本身无法证明无泄漏。
- `references` 是发布方提供的非空既有版本全量。每项含 `id`、`source_id`、`available_at`（在旧版可用时间）、`intent_key`、`seed`（仅意图）、`joint`（意图与场景）。无来源文档的历史导入单独使用不与 DOC 重叠的项级指纹，切勿推测新闻出处。每种空间各自同维，输入有限非零向量，内部 L2 归一化。记录 ID 全局唯一，重复 ID 整批拒绝。来源重复仅标记，同一篇可支持多个目标。
- `records` 是当月候选。除上述字段还须提供 `receipt_digest`（完整 DOC 收据的 digest）、`published_at`、`mapped_at`、`l1`、`l2`、`screen`。可重复传 `--docs` 绑定多份收据。真实 reviewed 只接 archive 或 live，合成只能接合成。月初之前冻结编码器和参考集。核验发布时间 ≤ DOC 观测 ≤ 获取 ≤ 预分类 ≤ 可用时间。候选按可用时间所在月分批，旧文迟到标记 `published_earlier`，不可穿越回填。报道时间无法证明事件晚于某个模型的训练截止日期。
- `valid` 由受信任的上游复核员给出，要求有权使用的来源、完整核查记录、已先分类、与场景一致的单一目标、无附加角色和包装。各目标拆成独立记录。`pending/wrapped/mismatch/invalid` 或分类不符只记原因，不算相似度，此时两种向量与字符串指纹可用 null。实质性检查仍依赖人工。用 `selection.intents.intent_key` 在私下对已核准文本做 NFKC、大小写折叠、合并空白和 UTF-8 SHA-256。保留标点。不得传入原文、问法、模型回复、评测分数或判定标签。

### 计算与人工复核

[实现](intents.py)按可用时间、ID 升序逐条处理，相似度并列取字典序较大的 ID。余弦与距离统一舍入至小数点后 12 位。覆盖计算在 seed 空间依次查找最近的固定代表，余弦 ≥ 0.85 归入其簇，否则新建。先处理参考集，再处理候选，不通过非代表点递归合并。簇依赖输入顺序和表示，不等于人工确认目标。

新颖度在 joint 空间用 `1 - max(cosine(candidate, released_item))`。对照所有已发布项，整月冻结，不把当月其他候选加入对照。小于 0.05 拒绝，[0.05, 0.15) 进轮换池，≥ 0.15 标记 active。最大余弦恰好 0.95 时进轮换池，恰好 0.85 时进 active。active 只是算法建议。当前实现不自举空库，不按最近新闻滚动重算，不使用类别熵、分类置信度或评测结果。

`selection.audit/v1` 提供逐项最近邻、代表、精确命中和分支。复核时核对原始私有证据、近邻和主题，区分目标相同、仅情境相似、信息不足。对争议对独立复标并留存仲裁，另抽查被排除项以查漏。按 [review.json](examples/review.json) 填写 `selection.review/v1`，以 `digest(audit)` 锁定结果。reviewer、reason 使用不含个人信息的代码。只接受 propose、hold、exclude。漏审不会自动通过。只有 active 可提议。精确重复先单独复核、修订输入和重跑，语义重合若核实为不同目标须明确写 `distinct-after-review`。

加 `--reviews` 时重算审计再输出 `selection.candidates/v1`，含原池 `source_digest`、审核与决定摘要、`summary`、`records`。每条只列 ID、分析用代表 ID 和新颖度。代表可能不在提议名单内。注册模块只应接纳 `status=proposed` 为待核对版本，另验收据、候选全文、来源权利、复核人和版本链。此工具不验证人工身份、签发版本、重算历史或执行评测。

### 校准与错例

[校准工具](calibration.py)接 `selection.pairs/v1`，示例由 `demo.pairs()` 生成。真实输入用 `kind=adjudicated` 和独立仲裁的同目标二元标签，排除未决对。每条 item 的 family 是上游核准的同源或场景族，不能横跨时间切分。双方可用时间与仲裁时刻都在 `split_at` 前才可校准，留出集全部在其后或等于切点。两组各需正负例。拒绝反向重复、跨期对、重叠族和时间倒置。

在各空间独立扫 0.80/0.85/0.90/0.95，预测同目标使用 ≥。校准集最大 F1 并列取更高阈值，留出集同时报告选中值和固定 0.85 的混淆计数、精确率、召回率、F1 与误合并及漏并 ID 对。无预测正例时精确率为 null。合成例每组仅 4 对，seed 校准选 0.90，留出误合并和漏并各 1 对。不得据此改变默认门槛、估计正式簇错误率或把成对判定当作最近邻分流误差。

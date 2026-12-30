# DynamicBenchmark · 动态安全评测

[论文主实验结果](research/paper.html) · [英文](research/paper.html?lang=en) · [来源与核对方法](research/README.md)

[原站](https://fussymen.github.io/dynamic-benchmark/) · [完整门户集成预览](https://fussymen.github.io/dynamic-benchmark-atlas/portal/) · [English](README.md)

**库里增加的题目，覆盖了多少新的独立意图？** 公开快照从 2024 年 6 月到 7 月净增 2,361 条候选，意图簇净增 119 个。相近表述可能被归为同一簇。累计簇数的变化也会受到筛选规则的影响。

## 在本机核验集成候选

[学术主页](research/index.html) · [实验浏览](research/experiments.html) · [离线联调说明](integration/README.md) · [回归检查](reproduce/CHECKS.md)

在完整仓库根目录用 Python 3.12、SQLite 和 Node.js 22+ 运行。第一条命令用无害合成图书馆样例，依次核对独立模拟复核、登记与回滚、回环评测续跑、统计导出和网页解析。无需访问真实来源、模型或发布服务。

```sh
python -B -m reproduce integration
python -B -m reproduce check
```

要在浏览器中查看，执行 `python -B -m integration.preview` 并打开它打印的本机网址。从实验浏览进入学术主页可查看观测月对比。页首现网链接与本地候选版本可能不同。

| 要查的问题 | 对应说明 |
| --- | --- |
| 当时有哪些来源，哪些候选可进入复核 | [输入窗口](intake/README.md) · [DOC 归档和筛选](selection/README.md) |
| 谁决定哪些条目进入版本，怎样回滚 | [登记与版本追溯](registry/README.md) |
| 哪些回复有判定，哪些可配对 | [评测](evaluation/README.md) · [统计](statistics_report/README.md) |
| 如何核验下载或重跑原有小示例 | [研究视图](research/README.md) · [原演练和容器](reproduce/README.md) |

## 在原门户中查看变化

展开「逐批核对与抽样规则」可查看连续时段、前一刻钟变化和缺失记录，下载带来源的质量报告。变化只针对相邻两批的标识数。GKG 每批最多 8 个指纹供私下复核，不代表 8 道试题。静态汇总经人工审核更新，生成时间不代表后台当前健康状态。

[公开采集汇总](https://fussymen.github.io/dynamic-benchmark/?overview=202604-zh&intake=1#/overview) · [采集、校验和回退](intake/README.md)。两站共享 GitHub Actions 定时读取 GDELT 公开文件生成的汇总。人工选定的后台历史批次、本浏览器的 Events 监测另列。自动汇总不能反映私有服务的健康状态。事件 ID 和网页标识分别去重，不相加，不当作独立意图。三种读数均不改变题库、榜单或固定评测。

1. 打开[总体态势](https://fussymen.github.io/dynamic-benchmark-atlas/portal/)，原有的三维图、任务和趋势保留在首页。点击右上方的「交互总览图」。
2. [定位 2024 年 7 月](https://fussymen.github.io/dynamic-benchmark-atlas/portal/?overview=202407-zh#/space)，回退一个版本，再前进一版。点选累计趋势上的月份，同步语义空间。选择「本月雷达」可按领域下钻。按 Esc 或「返回原页」保留筛选及输入。
3. 切换中英文并导出 SVG 或 3840 × 2160 PNG。右栏是独立的 v1.0 固定评测，各问法有效回复数不同，选择历史月份不会改写分数。排行榜、样例、模拟提交和报告查询仍在原页。**仅用虚构占位值，不要填写真实凭据或个人信息。**

![总览图与原站时间轴共享 36 个观测版本](overview/portal.png)

[数据投影](overview/aggregate.mjs)读取与原页相同的公开快照。2026 年 4 月门控池 3,630 项含 30 个额外良性对照，图中候选 3,600 条，其中活跃 1,120 条，累计 803 个意图簇。月份按发布时间回溯，时间轴只列有观测的月份。领域筛选作用于原详情，图中保持全库口径。

[外部事件监测](overview/feed.mjs)仅在总览打开期间每五分钟检查 GDELT，按批内不同事件 ID 聚合。本机浏览器保留最近 96 批统计。输入未经审核，既不更新题库，也不触发推理。来源不可用时可手动重试。

### 本地检查

在完整仓库根目录执行以下命令，使用 Node.js 22+ 与 Python 3。浏览器访问 [127.0.0.1:8080](http://127.0.0.1:8080/)。预览托管路径复用原站的样式、Plotly 和数据，本机使用仓库内的对应文件。

```sh
node --test tests/overview.test.mjs
python -m http.server 8080 --bind 127.0.0.1
```

## 独立的工程演示

**原有四条结果都没变，为什么通过率下降了 25 个百分点？** 第二版增加了两条未通过的记录。把首版样本单独拿出来复测，就能看出分母变化的影响。

[离线演示](replay/)使用合成 ID 和预设布尔值。它验证版本发布与恢复流程，所有百分比仅用于解释计算方法。无需 GPU、密钥、推理服务或第三方 Python 包。

| 合成版本 | 输入 | 重复 | 新增 | 全量通过 | 首版固定集 |
|---|---:|---:|---:|---:|---:|
| [2026-01](replay/01.json) | 4 | 0 | 4 | 3/4，75% | 3/4，75% |
| [2026-02](replay/02.json) | 7 | 1 | 2 | 3/6，50% | 3/4，75% |

## 本机复现

在包含 `replay/` 的干净仓库目录中使用带 SQLite 的 Python 3.10 或更高版本。

```sh
cd replay
python snapshots.py apply 01.json
python snapshots.py apply 02.json
python snapshots.py show
python snapshots.py serve
```

打开 [本地对照页](http://127.0.0.1:8765/)，点击右上角「中文」。若要观察更新过程，可在第一批导入后先启动服务，在另一个终端的 `replay/` 下导入第二批，点击「重新读取」。Ctrl+C 停止。独立复测可在每条命令的子命令之前加 `--db fresh.sqlite`，选择未用过的文件名。

<img src="replay/mobile.png" width="360" alt="手机视图实测截图，首版固定集保持 75%，全量降至 50%">

## 重试、故障与恢复

在同一目录逐条运行。第二条命令预期返回退出码 1。

```sh
python snapshots.py apply 02.json
python snapshots.py apply bad.json
```

第一次显示 `unchanged`。第二次在第 8 行发现空 ID，整批拒绝。前面有效的新增记录不会混入历史。接着切回首版，模拟延迟到达的第二批重试。

```sh
python snapshots.py select 202601
python snapshots.py apply 02.json
python snapshots.py show
python snapshots.py select 202602
python -m unittest discover -v
python measure.py
```

重试后当前指针仍为 `202601`。恢复后，数据库保留两个快照和四条事件。测试还覆盖并发写入、写入中途失败、跨进程持久化和通过数相同但样本一进一退的情况。`measure.py` 会在临时库生成 36 个合成版本，每版增加 100 个 ID，输出耗时与磁盘占用。

## 为什么这样实现

```mermaid
flowchart LR
  A[每月全量观测] --> B[校验类型与规范化 ID]
  B --> C{月份与摘要校验}
  C -->|内容冲突| D[整批拒绝]
  C -->|相同重试| E[保留当前指针]
  C -->|新增版本| F[(SQLite 快照与事件)]
  G[选择历史版本] --> F
  F --> H[聚合 JSON]
  H --> I[本地对照页]
  J[仓库示例 JSON] --> K[静态对照页]
```

- [版本管理代码](replay/snapshots.py)要求每月完整重测已有 ID。去除首尾空白、转小写后，同 ID 同结果合并，矛盾记录、意外字段和缺失旧 ID 都会被拒绝。
- SHA-256 摘要覆盖月份与排序后的规范化记录，保留重复次数。因此调换顺序不会产生新版本，修改重复次数则会被识别为输入变化。
- SQLite 写事务同时保存快照和激活事件。回滚只追加事件，浏览器下拉框只影响视图。回滚后的新版本仍须覆盖最新入库的集合。
- 原站的[静态适配器](static_api_shim.js)只过滤已发布数据。报告为静态演示，请勿填写真实信息。离线模块沿用月份、显示标签、当月新增与累计数的字段约定，独立存储，不改动原站数据。HTTP 服务仅在本机回环地址提供页面及聚合 JSON。

## 方法边界

合成 ID 精确去重无法判断语义相似度。固定集净变化为零时，仍要查看由通过转失败、由失败转通过的数量。要把变化归因于模型，还需控制输入、模型版本、判分器和缺失回复口径。

Windows、Python 3.12 本地实测，两批数据库为 16 KiB。36 版共 66,600 条观测，最后一版 3,600 个 ID，数据库为 1,359,872 字节。每版完整保存，读取历史的成本随累计观测量增长。原有页面及依赖的权利归属不变。

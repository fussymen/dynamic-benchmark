# DynamicBenchmark · 动态评测版本对照

[English](README.md) · [两版结果](replay/overview.json) · [测试源码](replay/test_snapshots.py) · [已有静态站](https://fussymen.github.io/dynamic-benchmark/)

## [查看交互总览 ↗](https://fussymen.github.io/dynamic-benchmark-atlas/?lang=zh)

题目变多了，独立意图增加了多少？公开库从 2024 年 6 月到 7 月新增 **2,361 条候选，意图簇净增 119 个**。沿时间轴查看 36 个观测版本，再比较另一组固定意图在五种问法下的结果。GDELT 监测仅展示外部输入量，不修改公开评测。

[下载矢量图](https://fussymen.github.io/dynamic-benchmark-atlas/overview-zh.svg) · [数据和核验代码](https://github.com/fussymen/dynamic-benchmark-atlas)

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

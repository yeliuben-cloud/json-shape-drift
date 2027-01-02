# ShapeDelta

**接口返回的数据每天都不同，哪些字段的结构真的变了？** 用两份 JSON 或 JSON Lines 样本，检查字段是否消失、金额是否开始以字符串返回、数组是否缺少可以判断的元素。

[下载单文件应用](https://github.com/yeliuben-cloud/json-shape-drift/releases/latest/download/ShapeDelta.html) · [源码与命令行工具](https://github.com/yeliuben-cloud/json-shape-drift/releases/download/v0.3.0/ShapeDelta-v0.3.0.zip) · [English](README.md) · [示例报告](examples/review.md)

![订单样本的七条变化，包括首次出现的空值、缺失的买家姓名和没有元素的商品数组](examples/field-map.svg)

在本地浏览器打开 HTML 即可使用。命令行需要 Node.js 20 或以上版本。两者都可以离线运行，无需注册或安装第三方依赖。

## 用订单示例试一次

打开下载的 HTML。页面已载入[之前的三笔订单](examples/before.json)和[之后的四笔订单](examples/after.json)。点击条目，查看两边的出现次数、缺失次数和类型分布。

- **`$.orders[].buyer`** 在新样本的四笔订单中都存在，其中一笔的值为 `null`。
- **`$.orders[].buyer.name`** 的出现比例是 **2/3**。三个买家对象中有一个缺少姓名字段。第四笔订单的买家为空，无法检查姓名。
- **`$.orders[].total`** 在两边都存在。之前全是数字，现在出现了一个字符串。
- **`$.orders[].items`** 在新样本中是四个空数组。需要补充非空样本，才能判断 `sku` 和 `qty` 是否消失。报告会把这些下级路径合并到一条提示里。

在两侧分别选择 **打开**、**粘贴**，也可以直接拖入文件。首次导入自己的样本会同时清除两份示例。用 **交换前后样本** 检查反向变化。搜索只影响页面显示，在 **导出报告** 中另选导出范围。

## 在两台机器上分别准备数据

1. 在第一台机器上打开一份样本，点击 **保存快照**。保留文件名的 `.shape.json` 后缀。
2. 分享前先检查字段名。快照只保存字段路径、类型和计数，省略具体标量值及原文件名。**对象的键名也可能包含私人数据**，例如用户姓名或账号标识符。
3. 在第二台机器上将快照与本地样本或另一份快照比较。分享结果时可以把字段路径替换为编号。请保留快照供将来比较。报告不能作为快照重新导入。

## 合并多批数据再比较

在 **之前** 一侧同时选择 [before.jsonl](examples/before.jsonl) 和 [after.jsonl](examples/after.jsonl)，再点 **保存快照**。合并后共 7 条订单，其中 6 条有买家对象，5 个对象有姓名。`$[].buyer.name` 的覆盖率为 **5/6**，买家为 null 的订单不计入分母。

```sh
node cli.cjs --profile examples/before.jsonl > first.shape.json
node cli.cjs --pool first.shape.json examples/after.jsonl > week.shape.json
node cli.cjs week.shape.json examples/after.jsonl --format markdown
```

每侧一次可选 2–32 份互不重叠的批次，支持 JSON 数组、JSON Lines 和以数组为根的 `.shape.json` 快照。单独比较仍支持普通对象。要合并 `{"orders":[...]}` 这样的外层对象，请先将 orders 数组单独作为样本。文件会逐个读取，每份上限 8 MiB，合计最多 32 MiB。合并结果和单份快照采用同样的值数量和路径限制。

工具按路径和类型累加各项出现次数，最外层数组只计一次，内层数组保留原有结构。每条记录按实际出现次数计数，**不会去重**。请确保每批只处理一次。任一批失败都不会输出半份快照。错误信息会标明批次位置，省略文件名和具体值。合并快照仍包含字段名。`--pool` 单独使用，允许一个 `-` 参数从标准输入读取 JSON 数组。

## 类型没变，空值却多了多少

分别打开 [mix-before.jsonl](examples/mix-before.jsonl) 和 [mix-after.jsonl](examples/mix-after.jsonl)。点**类型占比**，把阈值设为 60 个百分点，每侧最少出现 10 次。普通结构对比显示稳定，但 `score` 的空值从 1/10 增至 7/10，数值从 9/10 降至 3/10。这两项变动只计一个字段。

```sh
node cli.cjs examples/mix-before.jsonl examples/mix-after.jsonl --mix-pp 60 --min-present 10
node cli.cjs --demo --mix-pp 25 --min-present 3 --mask --format json
```

- 分母是该字段实际出现的次数，包含 null，忽略缺失。数组每个元素各算一次。
- 比较上升和下降，变化达到阈值即列出。阈值为 1 至 100 的整数，按未舍入的计数判断。从 5% 到 25% 是增加 20 个百分点。最少出现次数按每侧分别检查，默认为 1，上限 200,000。该指标描述样本，不能证明统计显著性。
- 使用完整报告，分别统计单侧字段、父级下已合并的路径和样本不足的字段。它们不参与占比比较。字段增删仍请查看普通结构报告。
- 可输出摘要、JSON 或 CSV。CSV 按达阈值的类型逐行列出。JSON 每个达阈值的字段一行，并附阈值和排除数量。支持 `--mask` 隐藏名称，不能与 `--only` 同用。此模式中 `--strict` 在有达阈值的字段或完全没有可比字段时返回 1。

## 命令行

在解压的源码目录内运行。报告输出到标准输出。重定向时请使用新文件名，以免覆盖已有文件。

```sh
node cli.cjs --demo
node cli.cjs examples/before.json examples/after.json --format markdown
node cli.cjs examples/before.jsonl examples/after.jsonl --mask --format csv
node cli.cjs --profile examples/before.json > baseline.shape.json
node cli.cjs baseline.shape.json examples/after.json --only review --format json
node cli.cjs --demo --format svg > report.svg
```

| 参数 | 用法 |
| --- | --- |
| `--format` | 默认是摘要 `summary`。`json` 包含类型明细，`csv` 包含计数和原因，`markdown` 生成审查表，`svg` 预览所选范围的前八行。 |
| `--only` | 默认 `changes` 代表全部发现。还可选 `all`、`review`、`evidence`、`added`、`changed`、`same`。汇总计数覆盖全部记录。 |
| `--mask` | 在报告里将路径替换为编号。编号基于这对样本，在筛选前分配。计数和类型仍然可见。 |
| `--strict` | 只要比较结果中存在需复核或样本不足的条目，即使被筛选掉，也返回 1。正常完成返回 0。参数及输入出错返回 2。 |
| `--profile` | 只读取一份样本并生成紧凑快照。匹配路径依赖字段名，因此快照不可隐藏名称。 |
| `--before-format`、`--after-format` | 指定 `json`、`jsonl` 或 `profile`。生成快照时用 `--before-format` 指定输入格式。 |

使用 `-` 从标准输入读取其中一份样本。默认把 `.jsonl` 和 `.ndjson` 当作 JSON Lines，把 `.shape.json` 当作快照，其他输入按 JSON 读取。JSON Lines 每个非空行须为一个完整的值，全部记录按一个顶层数组处理。随附的两个 JSON Lines 文件只包含各自的订单记录。

## 看懂比较结果

| 类别 | 含义 |
| --- | --- |
| 需复核 | 字段消失、开始缺失、首次出现空值，或出现新的非空类型。 |
| 样本不足 | 至少一边的数组没有可供检查的元素。两边全为空时也会提示。 |
| 新增 | 两边都见过直接父对象，新样本中首次观察到该字段。 |
| 其他变化 | 原有类型或空值未再出现，或者之前就偶尔缺失的字段出现比例变了。 |
| 稳定 | 观测类型集合和字段出现比例一致。 |

同一字段可能有多种变化。需复核的优先级高于样本不足。`$` 是根节点，`[]` 合并同一路径的全部数组元素。键名 `a.b` 会显示为 `$["a.b"]`，与嵌套路径 `$.a.b` 区分。字段出现比例的分母是所有**直接父对象**，数组成员只展示元素总数。

当一边没有可供比较的父对象时，下级路径会合并到最近的可见父行。JSON 报告用 `collapsed` 标注合并数量。具体值、元素顺序、类型频次或样本大小单独改变均不会触发提示。工具按路径汇总，不按 ID 逐条配对，也不单独推断联合类型中的各个分支。判断接口兼容性时，请结合约定和有代表性的样本复核。

## 限制与验证

UTF-8 输入每份最多 8 MiB、20 万个值（含容器）、1 万个不同路径、48 层路径。编码后的路径数组每条上限 1,024 字节，合计最多 2 MiB。同一对象内不接受重复键。命令行可用普通文件或管道输入。工具不向外部发送请求。**清空** 会移除页面中的比较结果，已下载的本地文件仍会保留。

```sh
node --test profile.test.cjs compare.test.cjs cli.test.cjs build.test.cjs pool.test.cjs mix.test.cjs
node build.cjs
```

构建结果位于 `dist/ShapeDelta.html`，脚本和样式都在文件中。使用同一标签的源码构建后，可与发布附件的 SHA-256 清单核对。

另见[设计说明与相关项目](design.md)和[版本记录](CHANGELOG.md)。

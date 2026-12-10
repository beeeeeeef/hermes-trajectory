# hermes-trajectory

[English](README.md) | 中文

一个只读的 Hermes Desktop 插件，把一次对话显示成按时间排列的账本：用户消息、助手回复和工具调用。

![Trajectory](docs/banner.png)

## 截图

| 时间线 | 工具详情 |
|---|---|
| ![时间线](docs/screenshots/ledger.png) | ![工具详情](docs/screenshots/tool-detail.png) |

| 计划块贴在列表顶端 |
|---|
| ![计划块](docs/screenshots/plan.png) |

## 显示内容

- **历史记录** —— 来自 `session.history` 的用户与助手文本，包括其中记录的工具调用。
- **实时细节** —— 插件运行期间，`tool.start` / `tool.complete` 提供工具参数、结果文本和耗时。网关发 `tool.progress` 时，运行中的行还会显示进度消息和百分比或 `3/12` 计数。
- **实时文本** —— `message.delta` / `reasoning.delta` 会把当前回复和思考流式渲染到底部一条虚线框里；delta 先缓冲、每个动画帧最多画一次，轮次结束时清空（结束后的行由 history 负责）。
- **子代理** —— 本轮把工作交给子代理时，底部单独一块按任务顺序列出：目标、模型、工具数、token、耗时，运行中显示 `●`、完成后显示 `✓`。子代理**不算条目**（一次 delegate 会产生几十帧，而时间线只留 100 条），所以该区块最多 20 行，下一轮开始时清空。
- **卡在批准** —— 工具需要批准时，本轮会安静地卡住。运行期间插件每 2 秒问一次 `approval.pending`，在面板顶部浮起一条横幅，显示正在等答案的命令；收到 `approval.cancelled` 立即清除。插件只展示队列，不代替你批准。
- **计划清单** —— agent 维护待办时，每次 `todo.updated` 快照会变成一块紧贴面板顶部的紧凑清单，浮在列表上方、不把条目往下挤：`✓` 完成、`◐` 进行中、`○` 待做、`✕` 取消，右上角给「完成/总数」。
- **如实标注缺失** —— Hermes 的展示历史里，历史工具行没有结果和耗时。插件会明确说明，而不是显示空内容或编造输出。

## 数据与隐私

| 来源 | 用途 |
|---|---|
| `session.history` | 消息和历史工具调用的元数据 |
| `tool.start` / `tool.complete` | 实时工具参数、结果、耗时 |
| `tool.progress` | 运行中工具行的实时进度（仅 MCP 进度通知） |
| `message.delta` / `reasoning.delta` | 当前轮次回复与思考的实时文本 |
| `subagent.start` / `subagent.spawn_requested` / `subagent.tool` / `subagent.progress` / `subagent.complete` | 子代理区块 |
| `todo.updated` | 时间线上方的计划块 |
| `approval.pending`（轮询） / `approval.cancelled` | 待批准横幅 |
| `message.start` / `message.complete` | 轮次活动状态与历史刷新触发 |

插件**不会**写文件、发起网络请求、读取数据库或保存凭据。条目只保存在内存中，每场会话最多保留最近 100 条。

## 已知限制

- 历史工具输出无法由本插件恢复。只有插件运行期间观察到的调用才带结果。
- 当网关在 `tool.complete` 中报告 `is_error: true` 时，实时工具会标记为 **failed**。仅仅是看起来像报错的文本不会被判定为失败。历史工具行通常没有结果或失败标记，因此无法标记失败。
- 工具结果在内存中最多保留 2,000 个字符，插件重载后会丢失。
- 只有会上报进度的工具（主要是 MCP 调用）才发 `tool.progress`，且要求用户打开了工具进度显示设置。没收到进度的行只显示 `Running…`。Desktop 发送的 `tool.generating` 载荷只有工具名、没有调用 id，本插件无法把它挂到具体行上。
- 流式文本不算条目：只在内存里，最多 20,000 个字符，不写入历史。`reasoning.delta` 仅在会话打开「显示思考」时才有；关闭时只流式显示回复。
- 子代理只在轮次运行期间出现，区块最多 20 行。已完成的子代理会保留到下一轮开始，方便你先看完结果再让它消失。
- 批准是队列而不是事件：网关只推 `approval.cancelled`，所以队列由插件自己问 `approval.pending`。横幅最多滞后一次轮询，且只显示前 20 条。
- 计划清单只来自实时事件：只有插件在运行时发生 todo 工具调用才会出现，也不从历史里恢复。`revision` 更旧的快照会被丢弃；更新的空快照会清空该块。
- 插件只在内容进入 `session.history` 后显示；它不会把空的 `message.start` 载荷当作你的提问。
- 不支持跨设备同步，也不支持完整的持久化事件回放。

## 版本要求

Hermes Desktop **0.22.3 或更高**。更早的版本要么没有规范的 `tool.complete` 载荷（`tool_id`、`is_error`、截断后的 result），要么（0.22.2）缺少 `session.history` 实现，因此无法构建实时工具行。

## 语言

面板跟随桌面应用自己的 `display.language`，没有单独的语言开关。内置 `en`、`zh`、`zh-hant` 三套文案；其他语言回落到英文，三套都没定义的键原样显示键名。切换应用语言后面板立即重新渲染。

## 测试

插件没有构建步骤。测试用 Node VM 和伪造的 Hermes SDK 加载 `desktop/plugin.js`：

```sh
node test/plugin.test.cjs
```

## 安装（本地，目录发布前）

把 `desktop/plugin.js` 复制到：

```
<HERMES_HOME>/desktop-plugins/hermes-trajectory/plugin.js
```

目录名必须与插件 id 一致。然后在 **Capabilities → Plugins** 中启用 **Trajectory**。没有构建步骤。

## 许可证

MIT。见 [LICENSE](LICENSE)。

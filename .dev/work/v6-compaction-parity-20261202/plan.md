# v6 手动压缩对齐旧页面 Plan

- Task: `v6-compaction-parity-20261202`
- Profile: `focused`（一个会话顶栏交互：上下文读数变成旧页面的可展开压缩面板）
- 用户反馈：当前单独“压缩”按钮不对；应按旧页面实现，并兼容“运行中/无实例不能压缩”的限制。

## 旧页面事实

- `src/app/ContextMeter.tsx`：状态栏上下文读数本身是按钮，点击打开面板；面板显示已用 / 窗口 / 占比 / 自动压缩、估算说明和“立即压缩”。
- `disabled = !context.live || processing/stopping || compacting || busy`；运行中仍能打开面板，但“立即压缩”禁用并显示原因。
- 点击立即压缩后立即显示处理中，结果用 `compacted/nothing/busy/recovery/unavailable/failed` 六态说明；不自动压缩，不改设置。
- 产品 AC-44 / AC-48 要求：空闲时点上下文档位手动压缩；运行中/无实例时点击要如实说明。

## 当前问题

- v6 把压缩做成 chip 旁独立“压缩”按钮；读数本身不可点，不符合旧页面入口。
- 运行中按钮直接 disabled，用户无法打开面板查看占用或看到“运行中不能压缩”的原因。
- 内容/状态表达与旧页面不一致。

## 改法

- 新增 v6 `chat/ContextMeter.tsx`：与旧页面同一交互模型，使用 v6 样式和 React Portal。
- 读数 chip 变按钮，显示模型、占用条、已用/窗口/百分比、`▾`；点击打开面板。
- 面板显示已用、窗口、占比、自动压缩、估算说明、“立即压缩”；运行中/无实例/压缩中禁用并显示原因；结果六态。
- ChatScreen 删除独立“压缩”按钮、局部 compact 状态和旧 TokenChip，改传 `activity`、`compacting`、`session.compact`。
- 保留 `chat/compact.ts` 的纯结果文案与测试；不改服务端 `session.compact`。

## 验收

- 运行中的 live 会话：点击 chip 打开面板，看到占用；立即压缩 disabled，原因“会话正在运行，停止后才能压缩”。
- 无实例：面板可打开，按钮 disabled，原因“本进程没有这个会话实例，不能压缩”。
- 空闲 live：按钮 enabled；点击调用既有 `session.compact`，显示压缩中/结果。
- 自动压缩、窗口、百分比文案与旧页面一致；关闭面板不改变会话。
- 定向测试、typecheck、build 和浏览器路径通过；不得触发真实摘要模型调用。

## 非目标

- 不改 `session.compact` 服务端语义、自动压缩设置或 Pi 兜底压缩。
- 不改项目切换、目录浏览、文件链接。

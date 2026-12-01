# v6 手动压缩对齐旧页面 Implementation

- Task: `v6-compaction-parity-20261202`
- Profile: `focused`
- 依据：旧 `src/app/ContextMeter.tsx` 与 AC-44 / AC-48；不新增一套压缩协议。

## 旧页面行为（已对照）

- 上下文读数本身是按钮（模型、占用条、已用/窗口/百分比、`▾`），点击打开面板。
- 面板：已用、窗口、占比、自动压缩、“立即压缩”；`disabled = !context.live || processing/stopping || compacting || busy`；运行中仍能打开面板，按钮禁用并说明原因。
- 点击后立即显示处理中；结果覆盖 `compacted/nothing/busy/recovery/unavailable/failed`；不改自动压缩设置。

## 实现

- 新增 `src/v6/chat/ContextMeter.tsx`：v6 自有的同一交互，面板用独立 `v6-ctx-pop` 类名，避免 classic `.ctx-pop` 的全局样式冲突（此前撞到 `bottom` 规则导致面板占满高度）。
- ChatScreen 删除独立“压缩”按钮、局部 `compactBusy`/`compactNow`/旧 `TokenChip`，传 `session.compact` 给 ContextMeter。
- ContextMeter 自己管理打开、即时 busy、结果和六态文案；`ChatScreen` 用 `key={sessionId}` 挂载，切换会话时关闭面板并清空上一会话的压缩结果。
- `chat/compact.ts` 保留纯 `compactOutcome`/`tokenShort`；服务端 `session.compact` 未改。
- CSS: `.v6 .v6-ctx-pop` 固定于顶栏下方，宽 340；`ctx-btn` 有 caret/焦点；面板不再被 classic `.ctx-pop` 的 bottom/height 影响。

## 验证

- typecheck、build 通过。
- `v6-compact.test.ts`、`v6-chat-live.test.tsx`、`v6-transcript.test.ts`、`v6-isolation.test.ts`：4 文件 / 17 用例通过。
- 浏览器 4173，prepdex live idle 会话（`257k / 1.0M · 25.7%`）：点击上下文档位打开面板，显示“已用 257k / 窗口 1.0M / 占比 25.7% / 自动压缩 开 / 立即压缩”；按钮 enabled。
- 用 fetch 拦截 `session.compact` 返回 `compacted 257k→100k`，点击后面板显示“已压缩：257k → 100k”；未触发真实摘要模型调用。
- 切到无实例会话：面板仍可打开，按钮 disabled，原因“本进程没有这个会话实例，不能压缩”；切回 prepdex 后旧结果消失、面板关闭。
- 运行中条件沿用旧页面：`processing/stopping` 时按钮 disabled，原因“会话正在运行，停止后才能压缩”；当前浏览器没有可制造的运行中状态，条件由代码和既有状态字段核对。

## 边界

- 未对真实 Pi 会话调用 compaction；UI 路由通过 fetch 模拟验证，服务端 API 语义未改。
- 不改自动压缩策略、Task、项目切换、目录浏览或 classic 页面。

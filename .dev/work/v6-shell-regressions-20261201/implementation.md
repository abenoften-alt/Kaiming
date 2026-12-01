# v6 三个入口回归修复 Implementation

- Task: `v6-shell-regressions-20261201`
- Profile: `focused`（三个独立的本地 UI/交互修复）

## WP1 · 切换项目在当前页

- 根因不是 `window.open` 一项：`ProjectSwitcher` 原本直接开新标签；改成现有 `openProject` 后，又暴露 App 的 URL/状态竞态——先 `workspace.openProject` 再 `navigate`，query effect 在中间看到旧 URL 和新项目，反向打开旧项目，两个目录来回切换。
- 修复：`ProjectSwitcher` 接收 `rpc` 与 `onOpenProject`，项目行调用 App 的 `openProject` 并关闭弹框；`openProject` 先设置 `opening.current`、先推进 URL，再执行 `workspace.openProject`；失败时用 `replace` 恢复完整旧 href 并提示。删除“新标签页打开”说明。
- 浏览器实测：aijuese → 当前标签页 `p-bf1ebe130ae4`，rail 显示 aijuese；top tab 回 prepdex 也正常；浏览器只有一个 tab。

## WP2 · 添加项目恢复浏览

- `ProjectSwitcher` 添加表单增加“浏览…”；调用现有 `fs.browse`，显示当前路径、上一级、目录列表、“使用此目录”回填输入框。
- 添加仍走原 `project.open`，不复制、不改目录；测试未新建项目。
- 浏览器实测：picker 打开到 `/Users/huyaohua`，列出目录；进入 `.agents` 后路径更新，上一级返回后点击“使用此目录”回填 `/Users/huyaohua`，picker 关闭。截图 `switcher-browse.png`。

## WP3 · 恢复手动压缩

- ChatScreen 顶栏在上下文 chip 旁恢复“压缩”按钮；`context.live=false`、processing/stopping、正在压缩时禁用并显示原因。
- 点击调用既有 `session.compact()`；请求中本地 `compactBusy` 与 `slot.compacting` 立即显示“压缩中…”，按 `compacted/nothing/busy/recovery/unavailable/failed` 用 `session.notify` 显示结果。未改自动压缩设置。
- `compactOutcome` 与 `tokenShort` 抽到 `chat/compact.ts`，方便测试。
- 浏览器实测：无实例时按钮 disabled，title“本进程没有这个会话实例，不能压缩”；打开 prepdex 运行中会话，context live（151k / 1.0M · 15%），按钮仍 disabled，title“会话正在运行，停止后才能压缩”。没有触发真实摘要，避免对用户会话做模型调用。

## 验证

- typecheck 通过。
- `v6-compact.test.ts`、`v6-chat-live.test.tsx`、`v6-transcript.test.ts`、`v6-isolation.test.ts`：4 文件 / 17 用例通过。
- build 通过。
- 浏览器证据见上；切换和浏览均为当前标签页操作。独立 Review 的 F1/F3 已修（失败恢复完整 URL / 浏览错误前缀），独立 Test 负向控制真实失败。

## 边界

- 没有空闲且 live 的会话可点实际压缩；入口/禁用/结果文案已覆盖，真实 `session.compact` 仍由既有 API 执行。
- 不改 `project.open`、`fs.browse`、`session.compact` 服务端语义；不改 classic 页面。

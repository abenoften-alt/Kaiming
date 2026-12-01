# v6 三个入口回归修复 Plan

- Task: `v6-shell-regressions-20261201`
- Profile: `focused`（三个彼此独立的本地 UI/交互修复：项目切换、添加项目浏览、会话手动压缩；无共享契约或持久化变更）
- 用户报告：切换项目打开新标签页；添加项目没有目录浏览；会话手动压缩入口丢失。

## WP1 · 项目切换在当前页完成

现状：`ProjectSwitcher` 项目行 `window.open('/v6?...','_blank')`，导致新标签页；顶部项目 tab 和 App 的 `openProject` 已在当前页切换。
改法：给 `ProjectSwitcher` 增加项目选择回调，App 传入现有 `openProject`（`workspace.openProject` + `navigate`），点击行后关闭弹框、当前标签页切换；删除“点击在新标签页打开”的说明。

验收：在 4173 打开切换项目弹框，点击非当前项目；当前标签页 URL 的 `project` 参数和页面内容切到该项目，不新增标签页。

## WP2 · 添加项目恢复目录浏览

现状：切换项目弹框的“添加项目”只有路径输入框；首用引导 `WelcomePage` 已有 `fs.browse` 目录浏览。
改法：添加表单加“浏览…”按钮，调用同一 `fs.browse`；显示当前目录、上一级、子目录列表、使用此目录。选择后只回填路径，点击“添加”仍走 `project.open`。不复制、不改目录。

验收：在切换项目弹框点添加项目 → 浏览…，出现服务器目录浏览面板；可进入子目录、上一级、使用此目录回填；不在测试中新建真实项目。

## WP3 · 恢复会话手动压缩入口

现状：v6 顶栏的上下文 chip 只显示占用；`ChiefSessionApi.compact()` 已存在并接通 `session.compact`，但 ChatScreen 没有调用入口。
改法：在上下文 chip 旁增加“压缩”按钮。`context.live === false`、会话 processing/stopping 或正在压缩时禁用并给出原因；点击后立即显示处理中，调用 `session.compact()`，按 `compacted/nothing/busy/recovery/unavailable/failed` 显示结果。不自动压缩、不改设置。

验收：打开有 live 上下文的会话，按钮可用；运行中/无实例/压缩中禁用；点击调用现有 `session.compact`，按钮进入“压缩中…”并显示结果。测试不触发真实模型摘要，只验证入口、禁用状态和纯结果文案。

## 非目标

- 不改 `project.open`、`fs.browse`、`session.compact` 的服务端语义。
- 不新增弹框组件体系；目录浏览面板复用同一 `fs.browse` 数据。
- 不改移动端布局或 classic 页面。

## 验证

- `cd kaiming && npm --prefix webapp run typecheck && npm --prefix webapp run build`。
- 指向性测试：新增/补充项目切换、结果文案或现有组件的测试；不跑全量套件。
- 浏览器：切换项目（当前页）、打开目录浏览面板、查看压缩按钮状态；独立 Review 与 Test，Test 必须有负向控制。

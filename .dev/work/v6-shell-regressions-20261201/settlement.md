# v6 三个入口回归修复 settlement

- Task: `v6-shell-regressions-20261201`
- Plan: `.dev/work/v6-shell-regressions-20261201/plan.md`
- Implementation: `.dev/work/v6-shell-regressions-20261201/implementation.md`
- Test: `.dev/work/v6-shell-regressions-20261201/test.md`（独立 `ShellRegressTest`，`passed`，含负向控制）
- Review: `.dev/work/v6-shell-regressions-20261201/review.md`（独立 `ShellRegressReview`，`passed`；F1/F3 已修）
- Profile: `focused`（三个独立的本地 UI/交互修复）；定向测试与浏览器验证。
- Completion gate: 本次提交完成后生效。

## 稳定事实

- 切换项目弹框的每一行都在当前标签页切换，不再 `window.open`；`openProject` 先推进 URL 再打开目录，`opening.current` 抑制旧项目回开竞态；失败恢复完整旧 href 并使用 replace。
- 添加项目恢复“浏览…”，复用 `fs.browse`：当前路径、上一级、子目录、使用此目录回填；添加仍走 `project.open`，不复制文件。
- ChatScreen 顶栏恢复“压缩”按钮；无 live 实例、processing/stopping、压缩中禁用并给出原因；点击调用既有 `session.compact`，六种结果有用户文案。
- 未改服务端 `project.open`、`fs.browse`、`session.compact` 语义；未改 classic 页面。

## 验证

- typecheck、build 通过。
- 4 个定向文件 / 17 用例通过：`v6-compact.test.ts`、`v6-chat-live.test.tsx`、`v6-transcript.test.ts`、`v6-isolation.test.ts`。
- 浏览器：aijuese 切换后同一 targetId/同一标签页切换到 `?project=p-bf1ebe130ae4`，rail 为 aijuese；top tab 回 prepdex 正常；浏览 picker 进入 `.agents`、上一级、使用此目录回填 `/Users/huyaohua`，取消未创建项目；无效路径显示“读取目录失败：…”；prepdex 运行中 live chip `172k / 1.0M · 17%`，压缩按钮 disabled 且有原因。
- 负向控制：临时 `compact.ts` 副本把 `nothing` 文案改坏后断言真实失败（exit 1），原实现通过。
- 截图：`switcher-browse.png`、`test-browse.png`、`test-compact.png`。

## 已知边界

- 没有“live 且空闲”的会话，未点击真实压缩，避免对用户会话发起摘要模型调用；按钮、禁用规则、点击到 `session.compact` 的代码路径和结果文案已覆盖。
- 390/窄屏的 Chat header 仍按既有未完成移动端形态处理；本次只恢复桌面入口。
- 不改权限、持久化或 classic 页面。

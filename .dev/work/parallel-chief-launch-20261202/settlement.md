# 并行启动独立主管会话 settlement

- Task: `parallel-chief-launch-20261202`
- Plan: `.dev/work/parallel-chief-launch-20261202/plan.md`
- Implementation: `.dev/work/parallel-chief-launch-20261202/implementation.md`
- Test: `.dev/work/parallel-chief-launch-20261202/test.md`（独立 Test PASS；包含真实 `/v6` 与负向控制）
- Review: `.dev/work/parallel-chief-launch-20261202/review.md`（独立 Review PASS；B1/B2 已修复并复核）
- Profile: broad（chief 权限、跨会话、SQLite 批次事务、输入授权与侧栏失效共享层；允许全量服务端套件）
- Completion gate: 本次提交完成后生效。

## 稳定事实

- 浏览器 chief 在没有未结束 Task 时，可通过 `session(op=spawn)` 一次启动 1–2 个独立 chief 会话；当前会话不建 Task、不等待、不建立父子关系。
- 目标必须是同项目 open、有 spec refs、未被 open Task 认领、无未结束 design producer 的 backlog；确认前预检、确认后复检。
- 确认由宿主 `ctx.ui.confirm` 完成，不使用模型回传的 `authorizationRef`；取消不产生 session/input/receipt。
- 批次创建 session、首条 `kind:'user'` 输入和 `request_receipts` 记录在单个 SQLite 事务；失败全回滚，同请求重放同一批。
- 批次身份是 `sourceInputId` + 排序后的 backlogId 集合；确认 interaction、goal/title/scopeSummary/instruction 不改变身份。提交后的重试在确认前回放现有会话，不重复创建，也不再弹第二次确认。
- 提交后当前 chief 收到 `invalidate{entity:'session'}`，worker 被唤醒；左栏无需刷新即可看到新会话。
- 一期默认工作区分配：第一条 `in_place`，后续 Worktree；主分支前移时只 `branch_kept`，不自动合流，手工合流另办。

## 验证

- 定向 5 文件 / 66 用例：`session-spawn` 11、`session-spawn-entry` 1、`tool-sets` 17、`task-tools` 27、`worktree` 10（独立 Test）。
- 全量：独立 Test 得到 77 文件 / 806 用例通过；一次并行负载复跑有既有 `git-commit-gate` 5s 超时，该文件单跑 30/30，未把它算作本次通过。
- `npm --prefix kaiming run typecheck` 通过；`check:prompts` 15/15；`build` 通过。
- 真实 workbench + stub 模型入口测试验证确认、提交、会话出现和 session invalidate。
- 真实 `/v6` 实测（未碰生产数据）：确认卡、点击确认、左栏即时新增会话，当前会话仍显示“还没有 Task”，未刷新；独立 Test 另用两目标 Git/stub 路径观察左栏 1→3、两输入执行。
- 独立 Review/Test 均 PASS；首轮 Review 的 B1（重试幂等）与 B2（gap-register 旧 `COMPLETION_INCOMPLETE`）已修复，复审无阻塞。

## 已知边界

- 真实浏览器覆盖单目标非 Git 与独立 Test 的两目标 stub 路径；两路真实合流未执行。
- 确认与事务之间的 backlog 抢占窗口由新会话首次 `task(op=create)` 的现有 claim 报错处理，无预占表。
- P3-3 `waiting_user` 恢复配额边界仍登记；不在本次扩大范围。
- 全隔离、看板“AI 推荐并行”按钮、自动合流不在本次范围。
- 提示词 v15 文本通过检查；真实模型的排期行为未验证。

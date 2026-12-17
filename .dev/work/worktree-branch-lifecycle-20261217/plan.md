# Worktree 分支生命周期与合并收口 Plan

- Task: `worktree-branch-lifecycle-20261217`
- Status: **Completed (Phase 1)**
- User decision: 2026-12-17 — 保留默认 `in_place` 与非并发按需 Worktree；不放宽沙箱；禁止再创建“功能为空的合并 Task 分支”。
Verification profile: broad
- Product basis: `docs/productnew/modules/project-workspace.md`、`docs/productnew/modules/delivery.md`
- Technical basis: `docs/technicalnew/gap-register.md` P3-2、`docs/technicalnew/agents-and-tools.md`

## Goal

修复生产事故链：终态/取消 Worktree 的状态与 Git 恢复一致；Agent 不再在沙箱内半清理 `.git`；已完成且可安全落主分支的 `branch_kept` 分支可由 Chief 主动请求宿主合并，不再创建空 merge Task/branch；同时为暂停的 `in_place` Task 占用 main 提供明确可见的阻塞信息。

## Acceptance

1. 启动对账可幂等修复终态脏记录：取消/完成 Task 的 worktree 与分支都已不存在时，数据库不再永久显示 `active`；`branch_kept` 分支消失时清除悬空 branch 引用或标记已回收，但不把“分支缺失”猜成 `merged`，不删除仍存在的目录或用户文件。
2. 宿主可清理终态 Worktree；Agent 的 shell 直接执行 `git worktree add/remove/prune/move` 会被宿主命令门禁拒绝并指向宿主操作，不再出现 `.git` 已注销而目录尚在的分裂状态；默认仍拒绝 dirty worktree。
3. Chief 拥有受控 `task(op=merge)`：仅对 `completed + branch_kept`、主分支未移动、主区干净、无冲突、非空分支执行宿主合并与清理；不创建 merge Task/branch；主区脏、主分支前移、冲突或空分支返回明确 blockers，主工作区零写入。
4. `task(op=cleanup)` 与 `task.workspace.remove` 共用同一宿主实现；只处理 terminal Task，默认不删除 dirty worktree，不带 force 隐式丢用户文件。
5. `task(op=create)` / `task(op=get)` 在因未结束的 `in_place` Task 被迫进入 Worktree 时，返回具体占用 Task 与状态，不再让用户只看到结果性 worktree。
6. V6 Workspace 页面在分支不可合并时保留可见的合并入口并显示禁用原因，不把按钮直接消失；主区脏时显示具体 dirty 文件和占用者。
7. 聚焦/回归测试覆盖：终态 active 缺失、branch_kept 分支缺失、真实 worktree 脏目录、parked in_place 占用、工作树命令门禁、主区干净安全合并、主区脏/主分支移动/空分支拒绝、无 merge Task 空分支；新增负向控制。
8. 文档、提示词、validation 记录与 settlement 更新；不改变数据库 schema，不修改现有沙箱写权限。

## Scope

`kaiming/src/runtime/workspace-reconcile.ts`
`kaiming/src/runtime/workspace-cleanup.ts`
`kaiming/src/runtime/workspace-merge.ts`
`kaiming/src/store/store.ts`
`kaiming/src/runtime/worktree.ts`
`kaiming/src/runtime/deletion-gate.ts`
`kaiming/src/runtime/os-sandbox.ts`
`kaiming/src/tools/task-tools.ts`
`kaiming/src/tools/task-creation.ts`
`kaiming/src/tools/guidance.ts`
`kaiming/src/server/write-methods.ts`
`kaiming/src/server/read-methods.ts`
`kaiming/src/server/main.ts`
`kaiming/webapp/src/v6/workspace/WorkspacePage.tsx`
`kaiming/webapp/src/v6/i18n/messages/pages.ts`
`kaiming/test/workspace-reconcile.test.ts`
`kaiming/test/worktree.test.ts`
`kaiming/test/task-tools.test.ts`
`kaiming/test/deletion-gate.test.ts`
`kaiming/test/runtime.test.ts`
`kaiming/test/os-sandbox.test.ts`
`docs/productnew/modules/project-workspace.md`
`docs/productnew/modules/delivery.md`
`docs/technicalnew/agents-and-tools.md`
`docs/technicalnew/prompts/chief.md`
`docs/technicalnew/prompts/settler.md`
`docs/technicalnew/validation.md`
`.dev/work/worktree-branch-lifecycle-20261217/plan.md`
`.dev/work/worktree-branch-lifecycle-20261217/implementation.md`
`.dev/work/worktree-branch-lifecycle-20261217/review.md`
`.dev/work/worktree-branch-lifecycle-20261217/test.md`
`.dev/work/worktree-branch-lifecycle-20261217/settlement.md`

## Phase 1 — Implement after confirmation

### WP1 · 终态 Worktree 对账

- 扩展 `reconcileWorkspaces`（启动时，幂等）：
  - terminal Task 的 `workspaceState=active/landing`，若记录路径缺失/未注册且分支不存在，使用现有审计字段标 `removed`；不删除仍存在的任何目录。
  - `workspaceState=branch_kept` 且记录分支不存在时，清除悬空 `branchName`（或标 removed），保留 `worktreeRoot/workspacePath` 与原因，绝不凭“分支不在”推断 `merged`。
  - `branch_kept` 分支仍存在、但 worktree 缺失时保持分支并在结果中报告，不自动删除。
  - 对 `cancelled` 与 `completed` 均执行；只有可证明的缺失事实才改 DB，重复执行不重复修改。
- 不新增 schema；复用现有 `markWorkspaceRemoved` / `markWorkspaceBranchRemoved` 或在 `Store` 增加同语义的窄方法。
- 为 aibuss 的 `t-038`、`t-7e`、`t-1417` 类型补单元测试与负向控制。

### WP2 · 宿主清理收口与 `git worktree` 守卫

- 将 `task.workspace.remove` 的终态清理逻辑抽成宿主共享函数，RPC 与 `task(op=cleanup)` 共用；Chief `task` 工具暴露 `cleanup`，仍要求 terminal + expectedRevision，默认拒绝 dirty worktree 和未合入分支。
- 在宿主 shell 命令门禁增加 `git worktree add/remove/prune/move` 拒绝：返回错误并提示 `task(op=cleanup)`，覆盖 `git -C` 等常见形式；不改变宿主内部 `execFile` 清理路径。
- 补真实 sandbox 负向用例：在 worktree settler 沙箱中尝试 `git worktree remove` 不得产生 `.git/worktrees` 半注销；否则记录为 P2 沙箱不变量缺口并阻断本包完成。
- 更新 Chief/settler 提示词：成员只提交自身 worktree；禁止为了合入 main、删残留分支或整理主工作区创建 merge write Task。

### WP3 · Chief 主动安全合并（不创建 merge Task）

- 将浏览器 `task.workspace.merge` 的校验/合并逻辑抽成宿主函数；给 Chief 暴露 `task(op=merge)`：
  - 仅接受 `status=completed` 且 `workspaceState=branch_kept`、`branchName` 有效、非空分支；
  - 要求主工作区干净、位于 `baseBranch`、`mainHead === baseCommit`、无冲突、无新增 backlog 问题；
  - Phase 1 对 main 未移动的线性分支使用宿主 ff-only 落地（保留原 commit SHA，不创建无意义 merge commit）；不自动 rebase；
  - 成功后按现有清理路径回收 worktree/分支并标记 `merged`；清理失败保持 `merged` 并记录 `cleanupError`；
  - 主分支前移、主区脏、冲突或不安全状态一律不写主工作区，返回 blockers 并保留原 `branch_kept` 分支；
  - 不创建新的 merge Task，不产生空分支。
- `branch_kept` 的 `task(op=end)` / `guidanceFor` 结果提示可用 `task(op=merge)`；不改变现有浏览器 RPC 的安全前置条件。
- 更新 WorkspacePage：残留 `branch_kept` 行始终可见合并入口；不可合并时按钮为禁用态并显示原因，而不是从对话框消失。

### WP4 · 主区占用可见性（不自动迁移未提交文件）

- 新 write Task 因现有未结束 `in_place` write Task 被迫分配 Worktree 时，`task(op=create)` 及 `task(op=get)` 返回 `workspaceOccupiedBy: { taskId, status, workspacePath }`（字段仅宿主事实，不使用模型参数推导）。
- 暂停的 `in_place` Task 在 Task 详情/工作区视图标注占用 main；不自动迁移其未提交文件，不自动 stash，不把用户 dirty baseline 归入 Task。
- 暴露可操作提示：完成/取消暂停 Task 或先提交/暂存主区改动；真正的自动迁移/释放 main 作为 Phase 2 独立设计，不在本包偷偷执行。

### WP5 · 文档、测试与结算

- 更新 `docs/productnew/modules/project-workspace.md`、`delivery.md`（合入、清理、暂停占用边界）、`agents-and-tools.md`（`task` 新 op）、chief/settler 提示词。
- 测试命令（broad 档）：
  - `npm --prefix kaiming test -- test/workspace-reconcile.test.ts test/worktree.test.ts test/task-tools.test.ts test/deletion-gate.test.ts test/runtime.test.ts test/os-sandbox.test.ts`
  - `npm --prefix kaiming run typecheck`
  - `npm --prefix kaiming run check:prompts`
  - `npm --prefix kaiming/webapp run typecheck`
  - 针对 WorkspacePage 的 webapp 测试/必要浏览器 smoke
- 独立 Review + 独立 Test；Test 必须包含“旧行为/错误期望会失败”的负向控制；最后更新 validation、写 settlement 并提交。

## Phase 2 — Not in this delivery

以下涉及未提交文件归属、语义合流或更大策略选择，另行设计确认：

1. **暂停 `in_place` Task 自动迁移到 Worktree / 释放 main**：需要明确 `dirtyBaseline` 归属、Task 报告与 `.dev/work` 复制、回滚与冲突策略；不得在 Phase 1 静默搬动用户文件。
2. **主分支已前移时的集成 Worktree 合流**：机械合流后必须先走组合树 Review/Test，不能直接落 main；需要单独合并队列/验证契约。
3. **主区脏时用户确认后的 stash → merge → pop**：涉及用户未提交工作与失败恢复，单独设计。
4. **全部 write Task 强制 Worktree + 自动合并**：成本和后遗症大，本阶段不采用。
5. **MCP 新增清理/合并工具面**：先保证 Chief 的宿主工具，MCP 只复用现有 task 能力，不新增额外外部权限面。

## Risks / Rollback

- 终态对账只修数据库事实，必须有幂等、可回滚提交；任何目录/分支仍存在时保留现场。
- `task(op=merge)` 仅在主分支未移动时允许 ff-only，避免绕过 D-08 的独立 Review/Test；失败不修改主工作区。
- shell 命令门禁只是 UX 守卫，不是沙箱替代；若绕过门禁仍可能触发 Git 写，需在 WP2 负向 sandbox 用例中记录并阻断完成。
- 提示词改动需重启工作台才生效；代码变更不改变现有数据库 schema。
- 若 WP2 的 sandbox 负向用例证实 `.git` commonDir 可写必然造成半状态且无法在门禁内消除，停止 Phase 1 合并并对 P2 沙箱不变量单独开 Plan，不用放宽沙箱解决。

## Confirmation

请确认按 **Phase 1（WP1–WP5）** 执行；Phase 2 是否另开任务由你确认后再做。确认后开始实现，任何新增的持久化字段、自动迁移用户未提交文件或放宽沙箱权限都会先停下另行确认。

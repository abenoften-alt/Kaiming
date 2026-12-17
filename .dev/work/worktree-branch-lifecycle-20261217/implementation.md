# Worktree 分支生命周期与合并收口 Implementation

- Task: `worktree-branch-lifecycle-20261217`
- Plan: `.dev/work/worktree-branch-lifecycle-20261217/plan.md`
- Scope: Phase 1 only；Phase 2（自动迁移暂停 `in_place` Task、主区脏 stash/merge、主分支前移的集成验证队列、全量 Worktree-first）未实施。
- Schema/sandbox: 未新增数据库 schema；未放宽任何 OS 沙箱或角色写权限。

## WP1 · 终态 Worktree 对账

- `.dev/work` 外的新逻辑位于 `kaiming/src/runtime/workspace-reconcile.ts`：
  - terminal (`completed`/`cancelled`) 的 `active`/`landing` Task，若 worktree 与 branch 都不存在，标记 `removed` 并清除悬空 branch 引用；
  - `branch_kept` 的 branch 缺失时：worktree 还存在则只清除 branchName 并保留目录供显式清理；worktree 也不存在则标 `removed`；
  - 分支仍存在时绝不推断 `merged`，不删除仍存在的目录/用户文件；
  - 对账幂等，结果增加 `terminalWorkspacesRemoved` / `terminalBranchesCleared`，启动日志打印。
- `workspaceState` 转为 `removed` 时清空旧的 `blockReason`；分支缺失但 worktree 仍存在的分支清理保留审计原因。
- 终态 `landing` 行不再被 `recoverLandings` 复活为 paused；`markLandingMerged` / `markLandingBranchKept` 也拒绝终态行；终态 landing 由 `reconcileTerminalWorkspaces` 在缺失 worktree+branch 时收口为 removed。
- 终态 worktree 存在性按磁盘目录判断，不再把残留的 `git worktree` 注册记录当作目录存在；已删除目录 + 陈旧注册可一次对账为 removed。
- `.dev` 外补充：`read-methods.ts` 让 branch_kept 的残留 worktree 即使 branchName 已清除仍在 residual 中可见。

## WP2 · 宿主清理收口与 worktree shell 守卫

- 新增 `kaiming/src/runtime/workspace-cleanup.ts`：
  - `cleanupTerminalWorkspace` 只允许 terminal Task，默认拒绝 dirty worktree/未合入分支；
  - `completeMergedTask` 统一处理 merged 后 worktree/分支回收与 cleanupError。
- `write-methods.ts` 的 `task.workspace.remove` / `task.workspace.merge` 改为复用共享宿主实现。
- `deletion-gate.ts` 新增 `worktreeCommandReason`：对所有角色拒绝 `git worktree add/remove/prune/move/repair`（包括 `git -C` / `-c` 形式），返回宿主操作提示；`git worktree list` 保持只读放行；不依赖 trust-all。
- `cleanupTerminalWorkspace` 在 repo 锁内重新读取并校验 Task revision 后再移除 worktree/分支并更新记录。
- 跨 Chief 的 `task(op=merge)` / `task(op=cleanup)` 成功后，task invalidate 推给该 Task 的 `chiefSessionId`（而非仅推给发起会话）。
- `task-tools.ts` 为 Chief 增加 `cleanup` op，调用同一宿主清理实现。
- Chief 的 `task(op=merge)` / `task(op=cleanup)` 对同项目内任意 Chief 会话开放；仍由宿主校验 Task 属于当前项目且只接受终态记录（不要求原 `chiefSessionId`）。
- linked worktree 的 Settler 沙箱只开放自身 `gitDir` 与共享 `objects/refs/logs`，不开放其他 worktree 管理目录；同时注入 `gc.auto=0` 防止自动维护写入只读的 common `.git` 根。真实沙箱负向用例覆盖半注销。

## WP3 · Chief 安全合并与收口

- 新增 `kaiming/src/runtime/workspace-merge.ts`：
  - 统一校验 completed + branch_kept + branch 记录完整 + 主区干净 + 非空 + 无冲突/backlog 问题；
  - `team`/Chief 使用 `requireBaseHead`：主分支必须仍等于 `baseCommit`，使用 `merge --ff-only`；主分支前移、主区脏、冲突、空分支均返回 blockers，主工作区零写入；
  - 合并后调用 `completeMergedTask` 回收 worktree/分支；清理失败保持 merged 并记录 `cleanupError`。
- `worktree.ts` 的 `mergeWorktree` 增加 `ffOnly` 模式及 moved-main 保护。
- `task-tools.ts` 增加 Chief 的 `merge` op，不创建 merge Task；`guidance.ts` 对 completed branch_kept 返回 `task(op=merge, taskId=...)` 提示。
- `WorkspacePage.tsx` 在不可合并时保留禁用的合并按钮并显示主区脏/需审核原因，不再从弹窗消失。
- `task.workspace.mergePreview` 额外返回主区 `dirtyPaths` 与当前 `in_place`/`legacy` Task；合并弹窗在主区脏时列出具体文件与占用 Task。

## WP4 · 主区占用可见性

- `task(op=create)` / `task(op=get)` 在 write Task 因未结束的 `in_place` Task 被迫进入 Worktree 时返回 `workspaceOccupiedBy: { taskId, status, workspacePath }`。
- 不自动移动/暂存/丢弃暂停 Task 的未提交文件。

## 文档与契约

- `docs/productnew/modules/project-workspace.md`、`delivery.md`：记录工作区隔离、宿主合并/清理、branch_kept 与终态对账边界。
- `docs/technicalnew/agents-and-tools.md`：补充 `merge`/`cleanup` ops、`workspaceOccupiedBy`、worktree shell 守卫。
- `docs/technicalnew/prompts/chief.md`、`settler.md`：禁止创建 merge write Task、禁止在 shell 中操作 worktree，改用 Chief 宿主操作。
- `docs/technicalnew/validation.md`：本轮结算补充验证记录。

## 验证

- 独立 Test 的 broad 命令：`npm --prefix kaiming test -- test/workspace-reconcile.test.ts test/worktree.test.ts test/task-tools.test.ts test/deletion-gate.test.ts test/runtime.test.ts test/os-sandbox.test.ts test/server-write.test.ts test/server-read.test.ts test/web-i18n-keys.test.ts` → **9 文件 / 235 用例通过**。
- `npm --prefix kaiming run check:prompts` → **15/15 通过**。
- `npm --prefix kaiming/webapp run typecheck` → 通过；`npm --prefix kaiming/webapp run build` → 通过。
- `npm --prefix kaiming run typecheck` → 改动文件 0 条诊断；仓库既有 12 条无关 Web UI/i18n 诊断未动。
- `git diff --check` → clean。

## 未覆盖 / 边界

- 未跑全量套件与真实浏览器视觉回归（broad 档运行了风险相关 9 文件、prompt 检查与 webapp typecheck/build；WorkspacePage 仅通过 typecheck/build 验证）。Test 报告的若干“缺少 committed 直接回归/浏览器 smoke”为已记录的非阻塞覆盖缺口，核心行为由独立 Node 探针验证。
- 未实施 Phase 2；当前 aibuss 若仍有 paused in_place Task 且主区 dirty，`task(op=merge)` 会诚实返回 blocker，不会静默 stash 或迁移用户文件。
- worktree shell 守卫是体验层拒绝，不是沙箱替代；宿主内部 execFile 清理路径不受该文本守卫影响。

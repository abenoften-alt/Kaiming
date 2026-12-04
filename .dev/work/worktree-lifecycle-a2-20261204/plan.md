# A2a/A2b/A3：Worktree 生命周期完整性

日期：2026-12-04
基线：`23a29f0`
验证档：`broad`（合流状态机、持久化迁移、回收/清理、共享完成门禁）
状态：已完成实现、独立 Review PASS、独立 Test PASS；Merge Queue（P1-3 方案 B）仍为后续 design Task。

## 目标

一次完成三块：

- **A2a**：合流锁与前置校验、极简 `landing`/`landedCommit`、`.dev` Plan/报告提交门禁、恢复语义。
- **A2b**：清理闭环（真实 dirty、结构错误、已合并分支安全删除、重复清理）、启动对账（landing/active 缺失/孤儿目录/死进程临时根）。
- **A3**：Task 终态释放全部成员 `currentTaskId`、已回收 Worktree 明确 `WORKSPACE_GONE`、rebind 拒绝残留。

不改变“一期不自动 rebase/merge、branch_kept 需手工合流”的产品契约。

## A2a 设计

1. **状态与字段**
   - `WORKSPACE_STATES` 增加 `landing`；`tasks.landedCommit TEXT`（v24 migration）。
   - `beginLanding(taskId, branchTip)` CAS：仅 active、非终态；写 `landing` + `landedCommit` + `paused`。
   - `markLandingMerged` / `markLandingBranchKept`：恢复时只修 workspaceState/status，不写 completed。
   - `resolveTaskCwd`：landing 使用 workspacePath；非终态 `merged` 且 workspacePath 存在时也使用 workspacePath（二次 end 的 reviewed paths 仍按 worktree 核对）。
   - `worktreesOf`/`taskSummaryJson` 暴露 landing 与 landedCommit。

2. **合流校验**
   - 锁键 `repoRoot`（`git rev-parse --show-toplevel`），不是 projectId。
   - 校验 worktree 存在、HEAD == 目标 branch tip、worktree clean、branch tip == landedCommit、主仓 baseBranch/baseCommit/clean；项目根用 `project.realPath`。
   - 宿主 merge/worktree add/remove 使用空 `core.hooksPath`。
   - merge 后断言主分支 HEAD == landedCommit；失败返回 branch_kept，不抛成“未知”。
   - `branchTip === baseCommit` 不进入 landing，返回 branch_kept。

3. **恢复口径**
   - 先查 `landedCommit` 是否 `baseBranch` 祖先；是则 `merged + paused`（即使分支已删/tip 漂移，只写 blockReason，不反悔 branch_kept）。
   - 不是祖先则 `branch_kept + paused`，清空 landedCommit。
   - 不自动 completed；重启后由 `task(op=end)` 再次收口。二次 end 遇到 merged 跳过 merge，但用有效最终状态判断 cleanup。
   - 完成时清空 `blockReason`。

4. **`.dev` 门禁**
   - 只取本 Task `planRef` 与 `results.bodyRef` 中 `storage === 'project'` 的 `relativePath`。
   - 与 Review 路径一样经 `ignoredProjectPaths` 过滤；ignored 文件跳过。
   - 未 ignored 的 Plan/全部项目报告/`settlement.md` 必须相对 HEAD 已提交。
   - 明确边界：`.dev` 被 ignore 时报告不持久，Worktree 回收后 bodyRef 可悬空；本轮只避免误阻塞，不复制到 Server。

## A2b 设计

- `removeWorktree` 失败返回结构化 WorktreeError；调用方不再空 catch。已合并分支用 `git merge-base --is-ancestor` 确认后 `git branch -d`；分支不存在视为已清理。
- `task.workspace.remove`：允许 `removed` 但仍有 branchName 的二次分支清理；目录已删除时跳过 worktree remove；真实 `dirtyFiles`；删除后 `git worktree prune` 和空 project 父目录。
- `markWorkspaceRemoved` 保留最后 worktreeRoot/workspacePath 审计；只有确实删除分支才清 branchName。
- 清理失败保持 `branch_kept`/merged residual 可见；不新增 `cleanup_pending` 枚举。
- `reconcileWorkspaces`：landing 恢复、active 缺失置 paused+blockReason、provisioning 清理失败转 branch_kept、孤儿空目录清理、`git worktree prune`、死进程 `/tmp/kaiming/p-*`。
- 服务关闭删除本进程 tempRoot。

## A3 设计

- `endTask` 清空 `sessions.currentTaskId = taskId` 的所有成员，不只 chief。
- 成员 cwd 缺失且属于 Task 时返回 `WORKSPACE_GONE`，不再只报泛化 `PROJECT_UNAVAILABLE`。
- `projectRebindGaps` 拒绝仍有 worktree/branch 残留的终态 Task。

## 范围

- `kaiming/src/store/store.ts`
- `kaiming/src/runtime/worktree.ts`
- `kaiming/src/tools/task-tools.ts`
- `kaiming/src/tools/completion-git.ts`
- `kaiming/src/runtime/runner.ts`
- `kaiming/src/server/main.ts`
- `kaiming/src/server/read-methods.ts`
- `kaiming/src/server/write-methods.ts`
- `kaiming/webapp/src/v6/workspace/WorkspacePage.tsx`（清理入口条件）
- 测试：`worktree.test.ts`、`store.test.ts`、`git-commit-gate.test.ts`、`server-read.test.ts`、`runtime.test.ts` 或新增定向文件
- 文档：`storage-and-recovery.md`、`agents-and-tools.md`、`validation.md`

## 不做

- 不自动生成 merge commit、不自动复核组合树；Merge Queue 是后续 design Task。
- 不新增 `KAIMING_WORKSPACE_SLOT`、不做宿主 Docker 资源审计。
- 不删除非空孤儿目录或用户未提交工作。
- 不改变 branch_kept 的手工合流产品契约。

## 验收

- active Task 在 branch tip/HEAD/clean 不符时返回 branch_kept 并保留分支，不误合。
- 合流后 DB 失败可恢复：landing 行在重启后按祖先关系变 merged 或 branch_kept；不自动 completed。
- 已恢复 merged 的二次 end 能按 workspacePath 核对并完成，完成时清空 blockReason，清理使用有效最终状态。
- `.dev` Plan/报告未提交被拒绝；被 gitignore 忽略时跳过。
- 终态成员 currentTaskId 清空；cwd 缺失返回 WORKSPACE_GONE；rebind 拒绝残留。
- 清理失败不再静默；已合并分支可安全删除；启动对账幂等。
- 定向 + 全量服务端测试、类型检查、独立 Review/Test。

## 风险

- `landing` 是状态机/持久化迁移，必须同时更新 UI/读写/恢复。
- 二次 end 与 cleanup 是最容易误判的两处；测试必须覆盖。
- `.dev` ignored 报告的证据持久性仍是已知边界。
- 真实 Git 操作在测试中使用临时仓库；不触碰用户项目。

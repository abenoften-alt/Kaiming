# Implementation — A2a/A2b/A3

## A2a

- `store.ts`：v24 迁移加 `tasks.landedCommit`；`WORKSPACE_STATES` 增 `landing`；新增 `beginLanding`、`markLandingMerged`、`markLandingBranchKept`、`listLandingTasks`；`endTask` 对 merged 清空 completion `blockReason`，对 branch_kept 保留原因，并释放全部成员 `currentTaskId`；`resolveTaskCwd` 将 landing、未终态 merged/branch_kept+存在 workspacePath 视为工作区。
- `worktree.ts`：`repoRootOf`、`withRepoLock`、`branchTip`/`branchExists`/`isAncestor`/`worktreeRegistered`；`landWorktree` 校验 worktree/HEAD/clean/branch tip/expectedCommit/主仓 base；merge、worktree add/remove、branch 操作使用空 `core.hooksPath`；merge 后断言 HEAD。
- `task-tools.ts`：active Task 先完成 gaps，再 `beginLanding`；landing 失败回 branch_kept；恢复先判祖先，merged+paused 不自动 completed；二次 end 以有效最终状态决定 cleanup；cleanup 成功才返回 `removed`，失败保持 merged 并只写 blockReason；branch_kept 返回 `landingDetail` 与 branch/base 字段。
- `completion-git.ts`：`recordCommitGaps` 检查本 Task `storage: 'project'` 的 planRef/bodyRef 相对路径，经 `ignoredProjectPaths` 过滤；未 ignored 必须已提交。

## A2b

- `worktree.ts`：`removeWorktree` 跳过缺失路径、`git worktree prune`、结构化错误；`removeBranch` 用 `git branch -d`，仅 `force` 时 `-D`；add/remove 禁 hooks。
- `write-methods.ts`：`task.workspace.remove` 支持 removed 但仍有 branchName 的分支二次清理；目录已删时跳过；真实 dirty/残留；空父目录清理；分支已合入主分支才删。
- `read-methods.ts`：landing/merged 进行中 Worktree 可见；residual 的真实 dirty、路径、branch、merged 清理失败可见；removed 分支残留保留。
- `workspace-reconcile.ts`：landing 恢复、active 缺失 paused、空孤儿目录、prune、死进程 `/tmp/kaiming/p-*`；`main.ts` 启动调用；关闭删除本进程 tempRoot；provisioning 清理失败转 branch_kept。
- UI：`WorkspacePage` 的清理入口允许 removed+branchName 分支残留。

## A3

- `endTask` 释放所有 `currentTaskId = taskId` 的成员。
- `runner.ts` 对成员 cwd 缺失返回 `WORKSPACE_GONE`。
- `projectRebindGaps` 拒绝 branchName/branch_kept 残留；已清理 merged/removed 审计路径不阻塞。

## 测试

新增 `workspace-reconcile.test.ts` 3 例；`worktree.test.ts` 增加 landing HEAD/dirty/moved 与成员释放断言；`git-commit-gate.test.ts` 增加 Plan 提交/ignored 用例并调整 inherited-dirty 夹具提交 `.dev`；既有 fixtures 补 `landedCommit`。

## 未做

- 不自动 merge commit/复核组合树；Merge Queue 另立 design。
- 不注入 `KAIMING_WORKSPACE_SLOT`，不做宿主 Docker 审计器。
- 不删除非空孤儿目录。

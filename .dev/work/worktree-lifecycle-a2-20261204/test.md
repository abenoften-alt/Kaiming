# 开发自查 — A2a/A2b/A3

## 定向

```text
npx vitest run test/worktree.test.ts test/git-commit-gate.test.ts test/store.test.ts test/delegation.test.ts test/design-completion.test.ts test/server-read.test.ts test/workspace-reconcile.test.ts
→ 7 files / 148 tests passed
```

覆盖：

- Worktree HEAD 与 branch tip 不一致、worktree 脏、branch 在 landing 记录后移动 → `branch_kept`。
- landing commit 已是 base branch 祖先 → reconcile 为 `merged + paused`，不自动 completed。
- `.dev` Plan 未提交 → `recordCommitGaps` 拒绝；提交后通过；`.gitignore` 忽略 `.dev` 后跳过。
- active worktree 缺失 → paused + blockReason；空孤儿目录删除，非空目录保留。
- endTask 后 m-review/m-settle 的 `currentTaskId` 清空。
- 既有 inherited dirty、submodule、store schema 迁移用例保持通过。

## 全量

```text
npm test
→ 79 files / 829 tests passed
npm --prefix kaiming/webapp test
→ 31 files / 195 tests passed
```

## 类型检查

```text
npm run typecheck
→ exit 2（既有 12 条 Web UI/i18n 诊断）
```

过滤本任务改动文件后无诊断。

## 负向控制

- 预置 worktree 切到其他 branch / 有未跟踪文件 / branch tip 已移动：`landWorktree` 返回 `branch_kept`，不合并。
- landing 恢复使用真实 Git 仓库，`landedCommit` 是 base branch 祖先；断言状态 `merged`、`paused`、`blockReason`，没有 completed。
- `.dev` Plan 未提交时 `recordCommitGaps` 非空；提交后为空；`.dev` ignored 后为空。
- 孤儿目录测试放入一个空目录和一个含文件目录，只删除空目录。
- 旧代码上这些断言分别会因放行错误 HEAD、把未提交 Plan 当可结束、删除/保留孤儿判断错误而失败。

## Review 第二轮补丁

- merged 清理失败保持 `workspaceState='merged'`，只写 `blockReason`；返回 `cleanup:'kept'`，成功清理才 `removed`。
- 目录已删、分支未合入时 `task.workspace.remove` 返回 `WORKSPACE_BUSY`，不再假成功。
- `branch_kept` 返回 `landingDetail`/branch/base；`endTask` 保留 branch_kept 的 `blockReason`，merged 清理后清空。
- rebind 拒绝仍存在的 `worktreeRoot`；孤儿路径 canonical 比较；空父目录由 `removeWorktree` 统一清理。

独立 Test 第二次探针全部通过：merged 失败保持 merged，目录缺失+未合入分支拒绝，手动合并后成功，branch_kept 原因保留；定向 5 文件 115/115，全量 829/829。

## 未覆盖 / 边界

- 没有真实浏览器操作 WorkspacePage 清理入口；条件变更由单元/类型检查与读取形状覆盖。
- 独立 Test 已用临时真实 Task/store 探针覆盖二次 end 的 branch_kept/merged 恢复；仓库内还没有同等完整的端到端回归测试（独立报告记为 non-blocking coverage gap）。
- 未在 Linux bwrap 下复跑；A2 不改变 OS 沙箱。

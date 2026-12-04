# 结算 — A2a/A2b/A3：Worktree 生命周期完整性

日期：2026-12-04
基线：`23a29f0`
结论：**completed**

## 实际改变

- **A2a**：v24 `landedCommit`、`landing` 状态；`beginLanding`/恢复；repoRoot 锁、worktree HEAD/clean/branch/base 校验、空 `core.hooksPath`、merge 后 HEAD 断言；`.dev` Plan/报告提交门禁；非终态 branch_kept/merged 二次 end 使用工作区；merged 完成清 blockReason，branch_kept 保留原因并返回 `landingDetail`/branch/base。
- **A2b**：清理失败不再静默；缺失分支视为已清理；真实 dirty；merged cleanup 失败保持 merged 并记录 blockReason；已合并分支 ancestry 证明后 `git branch -D`，避免 checked-out 删除；未合并且目录已删的分支清理明确拒绝为 WORKSPACE_BUSY；prune/空父目录；启动对账 landing/active 缺失/空孤儿/死进程 tempRoot；关闭清理本进程 tempRoot。
- **A3**：`endTask` 释放全部成员 `currentTaskId`；成员 cwd 缺失返回 `WORKSPACE_GONE`；rebind 拒绝 branch/worktree 残留，清理后的审计路径不阻塞。

## 验证

- 定向：7 文件 **148/148**。
- 全量 Kaiming：**79 文件 / 829 用例通过**。
- 全量 Webapp：**31 文件 / 195 用例通过**；webapp typecheck 通过。
- `npm run typecheck`：仅既有 12 条 Web UI/i18n 诊断，改动文件 0 条。
- 独立 Review：**passed**，无 P0–P2；Round 1 的 branch_kept cwd、checked-out branch 删除、missing branch、dirtyFiles、blockReason、landedCommit 均已关闭。
- 独立 Test：**passed**；真实 Task/store 探针覆盖 branch_kept/merged 二次 end、错误 HEAD/dirty/moved branch、`.dev` gate、分支清理、WORKSPACE_GONE、rebind。
- 第二轮 Review 补丁：merged cleanup failure 保持 merged（`cleanup:'kept'`），branch_kept 返回并保留 `landingDetail`/`blockReason`，目录缺失且分支未合入时 `task.workspace.remove` 拒绝假成功；rebind 增加现存目录兜底，孤儿路径 canonical 化。独立 Test 第二轮探针全部通过，定向 5 文件 115/115、全量 829/829。

## 文档

- `storage-and-recovery.md`：v23→v24、landing、审计路径。
- `agents-and-tools.md`：Task 记录提交门禁。
- `runtime-contract.md`：`task.workspace.remove` 的安全分支清理与审计。
- `validation.md`：A2 证据、独立结论与边界。

## 未解决 / 边界

- 仓库内没有完整 `task(op=end)` 的 branch_kept/merged 恢复端到端回归；独立探针与 reconcile/store 分段测试为证据，记为 non-blocking。
- 极端 baseBranch 为 null 的 branch_kept 分支清理会返回 busy 并保留分支；正常 Worktree Task 总是记录 baseBranch。
- 未真实浏览器驱动 WorkspacePage 清理按钮；未在 Linux bwrap 复跑。
- 不自动 merge commit、不自动复核组合树、不注入 `KAIMING_WORKSPACE_SLOT`、不做宿主 Docker 审计器。

## 完成条件

Plan、实现、独立 Review/Test、文档、结算与提交一并保存；提交完成后本工作包收口。

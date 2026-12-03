# 修复独立 Review 无法读取 Task worktree

## 目标

在 active worktree Task 中，Reviewer/Test/Settler 等成员的 `read`、`grep`、`find`、`ls` 文件工具必须能读取该 Task 的 worktree；同时仍拒绝 worktree 之外的路径。

## 已确认根因

- Task `t-a42a4dfea8ec` 的 `workspaceState=active`，`workspacePath=/Users/huyaohua/.kaiming-worktrees/p-58ad582e022a/t-a42a4dfea8ec`。
- `createTaskSessions` 已把成员会话的 `cwd` 设为 `requireTaskCwd(task)`，因此 Reviewer 会话 cwd 是 worktree。
- `InputRunner` 安装 `createFileBoundaryGuard` 时仍把 `projectRoot` 设为项目的 `realPath`（主目录）。
- `projectBoundaryBlockReason` 先把相对路径按会话 cwd 解析成 worktree 绝对路径，再与主目录比较，于是判为“outside the project”；Reviewer 没有 bash，无法绕开。

## 范围

- `kaiming/src/runtime/runner.ts`：为 Task 成员选择文件边界根。
- `kaiming/src/runtime/tool-guard.ts`：如需要，明确支持一个 Task workspace 根；保持私有目录优先拒绝。
- 测试：`kaiming/test/runtime.test.ts` 增加 active worktree 成员的读取路径；保留 worktree 外拒绝的负向测试。
- 不修改任何用户项目、worktree 或 Task 数据；不改变 Chief 的文件边界。

## 方案

1. 在 runner 中根据当前会话关联的 Task 解析边界根：
   - Chief：继续使用项目 `realPath`；
   - 非 Chief 成员且 Task `workspaceState=active` 且有 `workspacePath`：使用 `workspacePath`；
   - 其他 Task/legacy/in-place：使用项目 `realPath`。
2. 该根只来自 store 的 Task 行，不接受模型参数。
3. 更新 guard 注释：active worktree 的成员项目根是该 Task workspace。
4. 增加 runtime 端到端测试：active worktree 中的 Reviewer 通过 `read` 读取只存在于 worktree 的文件，结果不是 `outside the project`。
5. 保留负向控制：worktree 外路径和私有目录仍被拒绝。

## 验收

- Reviewer 在 active worktree Task 中能读到合约文件，`read` 工具返回文件内容。
- `grep`/`find` 同样以 worktree 为根（由同一 guard 根和单元测试覆盖）。
- active worktree 外的路径仍返回 `outside the project`。
- Chief、legacy/in-place Task 的边界行为不变。
- 相关 runtime/guard 测试通过；按 broad 权限边界变更运行全量测试。

## 验证档

`broad`：这改变文件工具的权限边界，属于共享安全契约；需要相关 runtime 测试、tool-guard 负向控制和全量测试。

## 风险

- 误用主项目根会继续复现；误放宽到整个 home 会形成越权读取。
- 只能使用 Task 行记录的 workspacePath，不使用会话 cwd 或模型输入直接作为根。
- 修复需要重启工作台；当前进程中已启动的 Reviewer 仍使用旧 guard，重启后新输入生效。

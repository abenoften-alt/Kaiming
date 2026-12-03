# 测试：成员文件边界使用 active Task worktree

## 复现与回归测试

新增 `kaiming/test/runtime.test.ts`：

**lets a Task member read its active worktree, still refusing paths outside it**

- 创建 `workspaceState=active` 的 Task，`workspacePath` 在项目根之外。
- `createTaskSessions` 创建 Reviewer；会话 cwd 是该 worktree。
- Reviewer 用 `read` 读取只存在于 worktree 的 `PrepBridge.sol`，必须返回文件内容，不能是 `outside the project`。
- 同一 Reviewer 再读 worktree 外的文件，必须 `isError` 且包含 `outside the project`，不得泄露内容。
- 最后提交通过的 Review 报告，确保 run 完成。

修复前该测试会在第一读得到 `outside the project`；修复后两读分别通过/拒绝。

## 执行结果

- 定向：`npx vitest run test/tool-guard.test.ts test/runtime.test.ts` → **2 文件 / 83 用例通过**。
- 全量：`npm test` → **77 文件 / 807 用例通过**。
- 初次全量并发运行时 `git-commit-gate.test.ts` 出现两个 5s 超时；该文件单独重跑 **30/30 通过**，与既有并行负载超时一致。
- `npm --prefix kaiming/webapp run typecheck` → 通过。
- `npm --prefix kaiming run typecheck` 仍报告 12 个既有 Web UI/i18n 测试诊断（`test/web-i18n-keys.test.ts`、`webapp/src/v6/i18n/catalog.ts`），本次未改动这些文件；runner 无诊断。

## 负向控制

- 新测试中的 worktree 外读取必须被拒绝。
- 既有 `refuses a model file read outside the project` 继续覆盖 Chief 的主项目边界。
- 私有目录与符号链接测试在 `test/tool-guard.test.ts` 中保持通过。

## 边界

- 修复生效需要重启工作台；当前进程已启动的 Reviewer 仍使用旧 guard。
- 现有失败 Task `t-a42a4dfea8ec` 的 Reviewer 会话 cwd 已是 worktree，重启后重新派发/继续同一 Review 输入即可读取。

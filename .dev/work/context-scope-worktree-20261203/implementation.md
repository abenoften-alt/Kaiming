# 实现：active worktree 范围核对与缓存绑定

## 改动

- `delegation-tools.ts`：`envelopeFacts` 先取 `context.store.resolveTaskCwd(task)`，`scopeLine` 使用该目录。
- `task-tools.ts`：`updateOp` 和 `getOp` 的 `scopeCheckFor` 使用 `context.store.resolveTaskCwd(task)`。
- `registry.ts`：`LogicalSessionSpec` 增加 `fileBoundaryRoot`，纳入 `bindingHash`；root 变化时重建 Pi 实例。
- `runner.ts`：注册实例时传入当前 `fileBoundaryRoot`。
- 测试：
  - `git-commit-gate.test.ts`：active worktree 的 `get`/`update` 只看到 worktree 越界文件，主项目脏文件不计入。
  - `registry.test.ts`：`fileBoundaryRoot` 变化重建实例。
  - `runtime.test.ts`：成员读取主项目根也返回 `outside the project`，且不泄露内容。
- 文档：`agents-and-tools.md` 的范围核对说明、`gap-register.md` 的旧 `context.cwd` 示例。

## 安全边界

- 范围目录来自 Task 行，不来自模型参数。
- 成员文件根仍只允许 active Task workspace；主项目根与外部路径继续拒绝。
- 私有目录拒绝优先不变。

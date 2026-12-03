# 实现：成员文件边界使用 active Task worktree

## 根因

`InputRunner` 安装 `createFileBoundaryGuard` 时，`projectRoot` 固定取项目行的 `realPath`。active worktree Task 的成员会话 `cwd` 已是 Task workspace，但相对路径按 cwd 解析后落在主项目之外，guard 因此拒绝 Reviewer 的 `read`/`grep`/`find`/`ls`。

## 改动

- `kaiming/src/runtime/runner.ts`
  - 每次 run 读取当前会话关联的 Task。
  - 非 Chief、active worktree、`workspacePath` 非空时，把文件 guard 的 `projectRoot` 设为该 `workspacePath`。
  - Chief 继续使用主项目根；legacy/in-place Task 回退主项目根。
  - 根只来自 store 的 Task 行，不接受模型输入或会话 cwd 直接作为根。
- `docs/technicalnew/agents-and-tools.md`
  - 明确 active worktree Task 的专业成员以 Task workspace 为文件边界根。

## 未改动

- `privatePathBlockReason` 的私有目录优先拒绝。
- 符号链接、`..`、绝对路径仍按真实落点判断。
- `bash` 的 shell 门禁和 OS 沙箱不变。
- 不修改任何用户项目或 worktree。

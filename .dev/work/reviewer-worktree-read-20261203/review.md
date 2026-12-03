# 独立 Review：active worktree 成员文件边界

Verdict: **PASS**

审查对象：`957f542` 的 `kaiming/src/runtime/runner.ts`、`kaiming/test/runtime.test.ts` 及边界文档。

## 结论

未发现本次补丁引入的可证明缺陷。`fileBoundaryRoot` 只从 Task 行选择：

- 非 Chief、active worktree、`workspacePath` 非空 → Task workspace；
- Chief、legacy/in-place/merged/removed → 主项目根。

所有可派发专业角色都走同一 guard 安装点；Chief 不属于 Task member，`ROLE_PHASE` 也没有 Chief 成员路径，因此不会出现 Chief 被错误切到 worktree。私有存储先于项目边界拒绝，目标与根都经过真实祖先解析，worktree 外路径仍被拒绝。

新测试是有效回归：其 workspace 是独立临时目录，修复前 `read` 会命中 `outside the project`；负向控制是真实存在且含内容的 worktree 外文件，同时验证 `isError`、错误原因与不泄露内容。

## 非阻断备注

1. `workspaceState='provisioning'` 时 guard 不使用 workspacePath；当前没有成员会话会在 provisioning 阶段运行，属于未来状态扩展时的潜在分歧，不是当前缺陷。
2. 初版负向测试在系统临时目录使用固定 `outside.txt` 且未清理；已改为独立临时目录并由 afterEach 清理。

## 覆盖边界

审查基于代码、定向与全量测试证据，未执行真实用户项目 `prepdex` 的恢复；修复生效需要重启工作台。

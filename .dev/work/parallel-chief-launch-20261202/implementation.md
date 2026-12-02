# 并行启动独立主管会话 implementation

- Task: `parallel-chief-launch-20261202`
- Plan: `.dev/work/parallel-chief-launch-20261202/plan.md`
- 状态：代码与文档已实现，等待独立 Review/Test 与结算。

## 实际改动

### `task(op=list)`

- `kaiming/src/tools/task-tools.ts`
  - chief 的 `CHIEF_OPS` 增加 `list`；工具 description 与 schema 同步。
  - 新增只读 `listOp`：本项目全部未结束 Task，按 `updatedAt` 降序；字段含 taskId/type/workKind/phase/status/goal/scope/backlogIds/verificationProfile/workspaceState/branchName/chiefSessionId/chiefTitle/updatedAt。
  - `chiefTitle` 取自定义标题，否则用共享的 `titleOfPayload` 派生首条用户发言；不返回报告正文、其他项目或 revision。
  - 专业 Session 的 op 列表仍只有 `get`，list 被 schema 拒绝。

- `kaiming/src/runtime/input-text.ts` / `kaiming/src/server/read-methods.ts`
  - 把首条用户输入标题的 60 UTF-16 单元、非代理对切分逻辑抽到 `titleOfPayload`；rail 与 task list 使用同一读取。原有 `session.list` 行为不变。

### 原子批次

- `kaiming/src/store/store.ts`
  - 新增 `spawnChiefSessions(params): SpawnChiefSessionsResult`。
  - 一个 `transaction()` 内检查源会话为负责人、非 MCP、无未结束 Task；检查每个 backlogId 未被未结束 Task 认领；创建各 chief session，插入首条 `kind:'user'` 输入，写 `request_receipts` 批次回执；全部失败回滚。
  - 幂等：同一 `requestKey` + 同参数回放已存 session/input；不同参数 `REQUEST_CONFLICT`。首条输入记录 `spawn:<confirmationInteractionId>:<backlogId>` 来源。
  - 无新表/迁移；批次结果含 sessionId/inputId/title/backlogId。

### `session(op=spawn)`

- `kaiming/src/tools/session-tools.ts`（新增）
  - 原生 `ToolDefinition`，`executionMode=sequential`；仅 `op=spawn`，`targets` 1–2。
  - 仅 chief；`ctx.hasUI`；拒绝 `channel!==null`、`currentTaskId!==null`、源会话已有 open Task。
  - 目标验证：存在、无格式问题、open、有 specRefs、未被 open Task 认领、无未结束 design producer。
  - 目标数 ≥2 或项目已有 open write Task 时 `assertWorktreeBase` 预检 Git/HEAD/命名分支；不创建 Worktree。
  - 预检通过才 `ctx.ui.confirm`，展示目标/估算写面/默认工作区/不自动合流；取消或中止返回 `CANCELLED`，不写回执。
  - 确认后记录 `lastInteractionId`，再复检同一组事实，再调用 atomic store；首条输入由宿主固定英文模板生成，记录确认 interaction。
  - 提交后调用 `onSpawned`；当前会话不建 Task、不等待。
  - 不接受 projectPath/cwd/role/model/arbitrary instructions/authorizationRef/isolatedWorkspace。

- `kaiming/src/runtime/worktree.ts`
  - 新增只读 `assertWorktreeBase(projectRoot)`；不改变创建/合流逻辑。

- `kaiming/src/runtime/tool-sets.ts`
  - chief 工具集加入 `session`；`DOMAIN_TOOL_NAMES` 加入 `session`，其他角色被 denied。

- `kaiming/src/runtime/runner.ts`
  - 仅 chief 注册 `createSessionSpawnTool`；上下文带 store/session/project/cwd/input、`lastInteractionId`、`onSpawned`。
  - `RunnerOptions` 新增 `onSessionsSpawned`。

- `kaiming/src/server/main.ts`
  - 新增 `notifyWorker` 间接引用；`onSessionsSpawned` 对当前 chief 发布 `invalidate{entity:'session'}`，提交后唤醒 worker。
  - 现有 `useSession.ts` 的 session 失效处理无需改动。

### 文档与提示词

- `docs/productnew/modules/chief-conversation.md` 新增 C-07；`docs/productnew/modules/delivery.md` 更新多 Task 工作区事实；`docs/productnew/acceptance.md` 新增 AC-67。
- `docs/technicalnew/agents-and-tools.md` 增加 `task.list`、`session(op=spawn)`、工具集与并发/合流事实；`architecture.md`、`storage-and-recovery.md`、`gap-register.md` 按代码对齐 P3-2/P3-3 与 `branch_kept`。
- `docs/technicalnew/prompts/chief.md` v15 增加排期/spawn 规则；提示词改动需重启工作台才生效。

## 验证已执行

- `npm --prefix kaiming test -- test/session-spawn.test.ts test/session-spawn-entry.test.ts test/tool-sets.test.ts test/task-tools.test.ts test/worktree.test.ts`：66 passed（入口测试 1 条）。
- `npm --prefix kaiming run typecheck`：通过（含测试文件）。
- `npm --prefix kaiming run check:prompts`：15/15。
- `npm --prefix kaiming test`：77 文件 / 806 用例通过（独立 Test；另一次并行负载复跑有一个既有 `git-commit-gate` 5s 超时，该文件单跑 30/30）。
- `npm --prefix kaiming run build`：通过。
- 真实 `/v6`（临时 workbench + stub 模型，未碰生产数据）：登录、发送、显示确认卡、点击确认后，左栏从 1 个会话即时变为“其他会话 · 2”，出现“并行 · B-1 实施 B-1”，当前会话仍显示“还没有 Task”，未刷新页面；确认文字包含默认工作区与不自动合流。

## 已知边界

- 一期不自动合流；第一路可 ff-only，后续 `branch_kept` 需手工。
- 全隔离不是本次承诺；默认第一条 `in_place`、后续 Worktree。
- 确认与事务之间的 backlog 抢占窗口由新会话首次 `task(op=create)` 的现有 claim 报错处理，无预占表。
- P3-3 的 `waiting_user` 恢复配额边界仍在文档登记。
- 真实浏览器只验证了单目标、非 Git、stub 模型路径；两目标 Worktree 分配由定向测试覆盖，真实两路合流未执行。独立 Review/Test 均 PASS；Review 报告 `.dev/work/parallel-chief-launch-20261202/review.md`，Test 报告同目录 `test.md`。

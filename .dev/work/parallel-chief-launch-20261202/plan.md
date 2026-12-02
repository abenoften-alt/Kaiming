# 并行启动独立主管会话 Plan

- Task: `parallel-chief-launch-20261202`
Verification profile: broad
- 依据：用户 2026-12-02 确认的六项决策；`docs/productnew/modules/chief-conversation.md`、`docs/productnew/modules/delivery.md`、`docs/technicalnew/agents-and-tools.md`、`storage-and-recovery.md`、`architecture.md`、`gap-register.md`；实际代码 `task-tools.ts`、`tool-sets.ts`、`store.ts`、`worktree.ts`、`runner.ts`、`main.ts`、`useSession.ts`。
- 状态：方案已确认，尚未开始实现。

## 现状

- `task(op)` 的 chief 操作没有 `list`；`CHIEF_OPS` 只有 create/update/dispatch/control/end/get/adopt/recover（`kaiming/src/tools/task-tools.ts:120`）。主管在创建下一个 Task 前看不到同项目其他主管会话正在推进的 Task scope。
- `session.create` 只有服务端 RPC（`kaiming/src/server/read-methods.ts:261-270`）；chief 工具白名单没有会话创建能力（`kaiming/src/runtime/tool-sets.ts:68`）。项目页“实施”只把文字放进 `sessionStorage` 后跳转聊天（`kaiming/webapp/src/v6/project/ProjectPage.tsx:851-858`）。
- `Store` 已有 `transaction()`、`request_receipts`、`createSession()`、`acceptInput()`；`acceptInput` 在一次事务内写输入和回执，`createSession` 与它同属一个 Store，可在外层事务中加入（`kaiming/src/store/store.ts:1004-1091`、`:4013-4032`）。
- Task 创建默认用当前 input 作授权（`kaiming/src/tools/task-tools.ts:418-425`）；`authorization.ts` 对用户 input 只接受 `kind='user'`，对 interaction 只检查同项目、resolved、正向答复，不绑定 payload/会话/次数/有效期（`kaiming/src/runtime/authorization.ts:64-88`）。
- Worktree 已完成代码侧分配：同一项目已有未结束 write Task 或显式隔离时创建；当前主分支未移动且干净时 ff-only，否则保留分支（`kaiming/src/tools/task-creation.ts:98-100`、`kaiming/src/runtime/worktree.ts:229-231`）。
- 会话列表失效链路已存在：`hub.publish({type:'invalidate', entity:'session'})` 会让 `useSession.ts` 调 `onSessionsChanged`，左栏重新读 `session.list`（`kaiming/src/server/hub.ts`、`kaiming/webapp/src/v6/data/useSession.ts:219-221`）。
- 正式契约与代码不一致：`agents-and-tools.md:74`、`:174`、`architecture.md:121`、`storage-and-recovery.md:73`、`productnew/modules/delivery.md:50` 仍写“并行多个 Task 使用独立 worktree 不在本版”；`gap-register.md:356` 仍写主分支前移时 `COMPLETION_INCOMPLETE`，而实际 `worktree.ts:229-231` 返回 `branch_kept`。P3-2 状态还记录 `waiting_user` 配额重新占用是剩余边界。
- 用户已确认：浏览器 chief 为主；宿主一次确认替代 `authorizationRef`；首条输入由宿主落 `kind: 'user'` 并记录确认来源；只放行浏览器 chief、`currentTaskId=null`；原子落盘、确认前预检、确认后复检、幂等与取消；侧栏实时失效；一期接受 `branch_kept` + 手工合流，合流复核另立一项。

## 目标

用户在一个没有未结束 Task 的浏览器主管会话中说“看看就绪待办，挑 2 个适合并行的，我确认后开跑”时：

1. 主管用只读 `task(op=list)` 和既有 `backlog(op=list)` 查看同项目未结束 Task 与就绪待办，自行判断写面正交、依赖与风险。
2. 主管只提出 1–2 个独立目标，不把同一目标拆成多个 Task，也不接管已在运行的 Task。
3. 宿主在一次 `ctx.ui.confirm` 中展示完整批次；用户取消不创建，确认后在单个 SQLite 事务中创建独立 chief 会话与首条 `kind: 'user'` 输入。
4. 当前会话立即返回，不等待、不建立父子关系、不创建自己的 Task；新会话各自创建并推进一个 Task。
5. 左栏无需刷新即可看到新会话；新会话的后续提问仍进入现有 Inbox。
6. 一期不承诺自动合流：第一路可能 ff-only 合入，后续 `branch_kept` 需手工合流；合流复核另立一项。

## 范围

代码：

- `kaiming/src/tools/task-tools.ts`
- `kaiming/src/tools/session-tools.ts`（新增）
- `kaiming/src/tools/tool-kit.ts`（仅复用现有 outcome/reader）
- `kaiming/src/runtime/runner.ts`
- `kaiming/src/runtime/tool-sets.ts`
- `kaiming/src/runtime/worktree.ts`（只读能力预检；不改变创建/合流逻辑）
- `kaiming/src/runtime/input-text.ts`（共享派生标题；Task list 使用）
- `kaiming/src/runtime/backlog-store.ts`（只复用 `readBacklog`）
- `kaiming/src/store/store.ts`
- `kaiming/src/server/main.ts`
- `kaiming/src/server/read-methods.ts`（复用共享标题读取）
- `kaiming/test/session-spawn.test.ts`（新增）
- `kaiming/test/session-spawn-entry.test.ts`（真实 workbench/SSE 入口验证）
- `kaiming/test/task-tools.test.ts` 或等价 Task list 用例
- `kaiming/test/tool-sets.test.ts`
- `kaiming/test/worktree.test.ts`（不改变既有验收，只确认默认分配）

文档：

- `docs/productnew/modules/chief-conversation.md`
- `docs/productnew/modules/delivery.md`
- `docs/productnew/acceptance.md`
- `docs/technicalnew/agents-and-tools.md`
- `docs/technicalnew/architecture.md`
- `docs/technicalnew/storage-and-recovery.md`
- `docs/technicalnew/gap-register.md`
- `docs/technicalnew/prompts/chief.md`
- `docs/technicalnew/validation.md`（实现后记录证据）

Task 记录：

- `.dev/work/parallel-chief-launch-20261202/plan.md`
- 后续 implementation/test/review/settlement 记录。

## 非目标

- 不新增角色、总控经理、父子 Task 树、父子会话关系或常驻监工。
- 不改变“一个 chief 会话同时一项未结束 Task”的数据库约束；新会话各有一条 Task，当前会话保持零 Task。
- 不允许一个 chief 会话并行推进两个 Task。
- 不自动合并 `branch_kept`，不把人工合流伪装成已完成。
- 不做 v6 看板“AI 推荐并行”按钮；一期只做聊天入口。
- 不做“全部 isolatedWorkspace”会话策略；一期沿用默认分配（第一个 `in_place`，后续 Worktree）。
- 不新增状态枚举、Run/Attempt、审批表或待办预占表；幂等和原子性复用 `request_receipts` 与现有 `transaction()`。
- 不让 MCP 固定会话、无 UI 会话或已有未结束 Task 的会话调用 spawn。
- 不改变外部 Agent 的固定会话语义。

## 契约先行

实现第一步先对齐文档，不改行为：

1. `agents-and-tools.md`：删除“并行多个 Task 的独立 worktree 不在本版”的过期表述，按代码现状写清 `in_place` / `provisioning/active`、ff-only / `branch_kept`、无自动合流，以及 `waiting_user` 配额重新占用仍未闭合的边界；补充 `task(op=list)` 与 `session(op=spawn)` 契约。
2. `architecture.md`、`storage-and-recovery.md`：同步当前多 Task 工作区事实，不再把已完成代码写成“首版不提供”；说明首条输入的宿主来源、批次事务和会话失效。
3. `gap-register.md`：P3-2/P3-3 状态按代码现状修正；`gap-register.md:356` 改为主分支前移时返回 `branch_kept`，不再写 `COMPLETION_INCOMPLETE`；保留 `waiting_user` 配额边界。
4. `productnew/modules/chief-conversation.md` 增加“并行启动独立主管会话”的 C-06 行为：就绪待办、1–2 条、一次确认、独立会话、各自一个 Task、当前会话不等待、不自动合流。
5. `productnew/modules/delivery.md` D-03 更新多 Task 事实：代码/文档允许同项目多个主管会话各自推进一个 write Task，默认分配一个 `in_place` 和后续 Worktree，第一路可能落地，后续 `branch_kept` 手工合流；不新增父子关系。
6. `productnew/acceptance.md` 增加 AC-67：主管并行体检、一次确认、原子创建、取消/超限/非 Git/MCP/忙会话拒绝、侧栏即时出现、新会话各自一个 Task、无自动合流。
7. `docs/technicalnew/prompts/chief.md` 增加排期与 spawn 规则；提示词改动在验收前重启工作台，否则当前进程仍缓存旧正文。
8. `docs/technicalnew/validation.md` 只记录实际执行证据，不把文档更新写成行为已通过。

## 实施步骤

1. **`task(op=list)`**
   - `CHIEF_OPS` 加 `list`，更新工具 description 与 schema，仅 chief 可见；specialist 仍只有 `get`。
   - 返回本项目所有未结束 Task：`taskId`、`type`、`workKind`、`phase`、`status`、`goal`、`scope`、`backlogIds`、`verificationProfile`、`workspaceState`、`branchName`、`chiefSessionId`、`chiefTitle`（自定义标题，空则回退该会话首条用户发言的截断标题）、`updatedAt`。不返回报告正文、不返回其他项目、不返回版本令牌。
   - 排序按 `updatedAt` 降序；无匹配返回空列表；不因失败伪造空成功。
   - 复用 `taskSummaryJson` 的字段，补 `chiefSessionId/workspaceState/updatedAt` 的只读摘要；不改 `task(op=get)` 的语义。

2. **Store 批次事务**
   - 在 `Store` 增加 `spawnChiefSessions(params)`，方法名可最终按代码风格调整；放在 `store.ts` 内以使用私有 `transaction()`。
   - 输入包含：`projectId`、`sourceSessionId`、`sourceInputId`、`confirmationInteractionId`、`requestKey`、`method`、targets（每项含 `sessionId`/`inputId`/`title`/`goal`/`backlogId`/`scopeSummary`）。
   - 事务内：先检查批次回执；若存在，按回执返回同样 sessions/inputs，不重复创建。然后检查源会话属于本项目、role=chief、`channel` 为空、`currentTaskId` 为空、无未结束 Task；检查每个 backlogId 没有被其他未结束 Task 认领；插入各 chief session（`createSession`），再插入首条输入（`acceptInput`，`kind:'user'`、`sourceKey:'spawn:<confirmationInteractionId>'`、payload 为宿主生成的指令），最后写一条批次回执（`request_receipts`，method=`session.spawn`，结果含 sessionIds/inputIds/titles）。
   - 任何一步抛出都回滚：不留下 session、input、批次回执或源会话状态变化。返回 `{created:boolean, sessions, deduped}`。
   - 幂等键用 `sourceInputId + ':' + digest(规范化 targets)`；同一批重试回放，不同批次得到不同 key。用户取消不调用本方法，不写冲突回执。
   - 事务内只做 DB/身份/已有 Task 认领检查；`readBacklog` 是文件读取，由工具在确认前与确认后各检查一次。确认与事务之间的极短抢占窗口按用户确认的 Simple first 边界处理：由新会话首次 `task(op=create)` 的 `claimBacklogItems` 报错，不新增预占表。
   - 事务提交后再通知；通知失败不回滚已提交事实，由 worker 空闲扫描兜底。

3. **spawn 工具**
   - 新增 `kaiming/src/tools/session-tools.ts`，导出 `createSessionSpawnTool`。它必须是带 `ctx` 的 `ToolDefinition`（与 `question` 同层），以便调用 `ctx.hasUI`、`ctx.ui.confirm`；不能改成没有 UI 的普通 `DomainTool`。
   - 工具名 `session`，`op:'spawn'`；`executionMode:'sequential'`。参数只有 `targets:[{backlogId, goal, scopeSummary, title?}]`，1–2 项；`additionalProperties:false`；不接受 projectPath、cwd、roleId、model、arbitrary instructions、isolatedWorkspace 或 authorizationRef。
   - 执行顺序：
     1. 取当前会话、项目、输入；要求 role=chief、`channel===null`、`currentTaskId===null`、无未结束 Task、`ctx.hasUI===true`。
     2. 检查 target 数量 1–2、backlogId 互不重复、goal/scope 非空；用 `readBacklog(cwd)` 检查条目存在、`state==='open'`、`specRefs.length>0`、无格式问题、无未结束 Task 认领、无未结束 design producer（与 `task(op=create)` 的 backlog 检查一致）。
     3. 若目标数 ≥2 或项目已有未结束 write Task，预检项目是有效 Git 仓库且有 HEAD；失败在弹窗前返回，不弹空白确认。
     4. 用 `ctx.ui.confirm` 展示完整批次：每个 backlogId、goal、scopeSummary、预计工作区策略、最多 2 条、第一路可能合并后续 `branch_kept`、不自动合流。取消/无答复/信号中止返回 `CANCELLED`，不写回执。
     5. 确认后复检当前会话仍无 Task、target 仍 open/ready/未认领、Git 条件仍成立；再用批次 key 调 `Store.spawnChiefSessions`。
     6. 提交成功后通过注入的 `onSpawned` 回调通知宿主；工具返回标题、sessionId、inputId 和“已提交，不等待”的事实。工具本身不等待新会话运行。
   - 工具内任何拒绝都返回结构化 `isError` 和原因；不伪造成功，不创建半个批次。
   - 新会话标题由宿主归一化并截断到 60 个 UTF-16 单元；未提供时用 `并行 · <backlogId> <goal 前缀>`。首条输入正文由宿主固定模板生成，包含用户确认的 interactionId、目标、backlogId、scopeSummary、标准 D-04 完成链、不得改兄弟 scope、各自创建 Task、默认工作区分配、无自动合流，不把模型自由文本直接当授权。

4. **runner、tool set 与 server 接线**
   - `tool-sets.ts`：chief 的 `DOMAIN_BY_ROLE` 增加 `session`；`DOMAIN_TOOL_NAMES` 增加 `session`，确保其他角色拿不到；更新 tool-set 测试。
   - `runner.ts`：仅对 `roleId==='chief'` 注册 `createSessionSpawnTool`；resolver 每次调用读取当前 session/currentTaskId/inputId/cwd；不把它挂给专业会话。
   - `RunnerOptions` 增加 `onSessionsSpawned?: (chiefSessionId, sessions) => void`；`main.ts` 在回调中向当前 chief 的 hub 发布 `{type:'invalidate', entity:'session', id:newSessionId}`，并调用 `worker.notify()`。只在实际提交成功后调用，取消/回滚不通知。
   - 不新增前端改代码：`useSession.ts` 已有 `entity:'session'` 处理；若当前流未订阅，左栏仍按既有加载路径在下次读取时出现新会话。
   - 更新 `main.ts` 的 `RunTools`/runner 构造参数；服务端测试需覆盖回调只在提交后触发。

5. **提示词**
   - `docs/technicalnew/prompts/chief.md` 增加：
     - 用户要求并行排期时，先做只读体检：`backlog(op=list)` + `task(op=list)` + 必要源码/规格；只选就绪、未认领、彼此独立的待办，不接管已有 Task，不把同一目标拆成多 Task。
     - 最多 2 条；优先正交写面，避免两个 broad；给出对比与预计写面；明确估算不是新 Task 的最终范围，实际范围由各会话 Plan 声明。
     - 仅调用 `session(op=spawn)`；确认由工具内部完成，不要另外用 question 后自己拼 `authorizationRef`。
     - 当前会话保持无 Task 的总台身份，派发后立刻回报标题/会话 ID，不等待、不代替新会话建 Task。
     - 说明一期不自动合流；第一路可能 ff-only，后续 `branch_kept` 需手工合流。
     - MCP/无 UI/已有未结束 Task 时不尝试 spawn。
   - 提示词正文修改只影响重启后的进程；验收前明确重启并记录。

6. **测试与验证**
   - 见下方验收与验证；实现阶段按 `broad` 运行全量服务端套件，允许全量浏览器回归，但至少一条真实 v6 路径覆盖侧栏失效。
   - 提示词变更后重启工作台；未重启的通过不算验收。
   - 任何实际失败保留，不用改验收或跳过检查收口。

## 验收

- 一个没有未结束 Task 的浏览器 chief，在 `/v6` 对话中可要求查看就绪待办并选择 1–2 条；主管能看到本项目其他未结束 Task 的 scope，不能把已认领或已有 Task 的目标当作可启动项。
- 用户取消确认：没有新会话、没有输入、没有批次回执，当前会话不变。
- 用户确认：同一事务创建 1–2 个独立 chief 会话；每个会话有清晰标题、`currentTaskId=null`、首条输入为 `kind:'user'` 且记录本次确认的 interactionId；当前会话仍无 Task，立即返回标题/会话 ID，不等待。
- 两个会话各自创建并推进一个 Task；两个 Task 的 backlogId 不同，默认工作区分配为第一条 `in_place`、第二条 Worktree；非 Git 项目在目标数为 2 或已有 write Task 时确认前拒绝，不等到 Task 创建才失败。
- 左栏不按 F5 出现新会话：确认提交后当前 chief 的 session 失效事件抵达，`onSessionsChanged` 重新读取 `session.list`；通知失败时下一次读取仍能看到已提交会话。
- 首条输入可天然通过授权：新会话第一次 `task(op=create)` 使用默认 `{inputId}` 时被接受；不依赖模型伪造 `authorizationRef`，旧无关 interaction 不能授权 spawn。
- 负向：超过 2 条、重复 backlogId、closed/not-ready、已有未结束 design Task、已被其他 Task 认领、当前会话已有未结束 Task、MCP 固定会话、无 UI、非 Git 的 2 条目标，均在确认前或事务内被拒，且不产生新行。
- 确认后复检能挡住竞态：在确认回调期间让当前会话出现 Task 或让目标被认领，spawn 返回错误且不创建新行。
- 原子性：在第二个输入写入时制造异常，事务回滚后 session/input/批次回执均为 0；修复后同批次重试只创建一次；相同 payload 重放返回同一批，不同 payload 不复用旧回执。
- `task(op=list)` 只列本项目未结束 Task，字段完整；已结束 Task、其他项目、报告正文不可见；non-chief 不能调用 list。
- 文档与提示词已对齐：正式文档不再写“并行多个 Task worktree 不在本版”，`gap-register` 不再把主分支前移写成 `COMPLETION_INCOMPLETE`；产品验收与 C-06 有可观察场景；`check:prompts` 通过，重启后规则生效。
- 一期边界明确：不自动合并 `branch_kept`，不提供看板按钮，不提供全隔离策略，不新增父子关系、角色或 Task 状态。

## 验证

- **Profile: broad**。原因：新增 chief 权限、跨会话启动、SQLite 批次事务、输入授权、会话失效共享层；允许全量服务端套件与跨模块回归。Plan 的验证档为 `Verification profile: broad`。
- 定向：
  - `npm --prefix kaiming test -- test/session-spawn.test.ts`
  - `npm --prefix kaiming test -- test/task-tools.test.ts`
  - `npm --prefix kaiming test -- test/tool-sets.test.ts`
  - `npm --prefix kaiming test -- test/worktree.test.ts`
- 全量：
  - `npm --prefix kaiming test`
  - `npm --prefix kaiming run typecheck`
  - `npm --prefix kaiming run check:prompts`
  - `npm --prefix kaiming run build`
  - 涉及 outputs 的 webapp 若未改 UI，不默认跑 webapp 全量；若实际改动触及 `useSession`/列表，按 broad 加 `npm --prefix kaiming/webapp test`。
- 真实页面：
  - 重启工作台，打开 `/v6` 的一个无 Task 浏览器 chief；按用户路径完成“体检 → 候选 → 确认 → 左栏出现新会话”；不按 F5。
  - 取消一次、超 2 条一次、MCP 或无 UI 一次；记录实际结果。
  - 至少一条两 Task 路径观察第一条 `in_place`、第二条 Worktree；不要求自动合流，记录 `branch_kept` 的实际结果。
- 负向控制：
  - 取消确认后行数为 0；
  - 现有 `currentTaskId` 检查被移除的变异会让测试真实失败，恢复后通过；
  - 用 Store 测试 clock 在第二个输入写入时抛出，证明事务回滚；
  - 相同批次重试复用回执，不同批次不复用；
  - 复检竞态用确认回调插入竞争 Task，spawn 必须失败且无新行。
- 未运行范围必须写入 test/settlement 报告：如需真实模型或真实 Git 合并，不能把夹具通过写成完整验收。

## 风险与边界

- `authorization.ts` 现有 interaction 校验不绑定 payload/会话/次数；本次不扩展它，spawn 的门禁是宿主自己的确认，不把 ref 当授权令牌。若未来需要 ref 审计，另立任务。
- 首条输入落 `kind:'user'` 是用户已确认的宿主代录，不代表用户原话；正文必须标明来源 interaction，不伪造用户输入。若需要更细的来源字段，另行设计，不在本次扩表。
- 第一批默认分配会让第一个 Task 使用主工作区；第二个 Task 在已有 open write Task 时进入 Worktree。非 Git 项目的多目标在确认前拒绝。全隔离不是本次承诺。
- 两条都完成时，第一路可能 ff-only 合入，后续 `branch_kept`；两路结算都可能改 `.dev/backlog.md`，即使代码正交也可能需要手工解决。自动合流/合流 Task 不在本次范围。
- P3-2/P3-3 的 `waiting_user` 配额重新占用边界尚未闭合；两条并行任务同时提问时可能出现排队，不因此宣称端到端全部通过。
- 批次事务保证 DB 原子，但 backlog 文件不是 DB；确认与事务之间的极短抢占窗口由首次 `task(op=create)` 的现有认领报错处理，不新增预占表。
- `hub` 通知失败不影响已提交事实；左栏下次读取仍会看到；不把通知失败回滚成“未创建”。
- 提示词由进程启动缓存；不重启的模型验证不算通过。
- 不改变已有 `session.create` RPC，不改变 MCP 固定会话，不改变 Task 类型/阶段/状态。
- 合流复核另立一项；本计划只交付“确认后并行启动”，不把交付描述成“并行工作已自动合流”。

## 决定记录

- 2026-12-02 用户确认：一期接受 `branch_kept` + 手工合流，合流复核另立一项。
- 2026-12-02 用户确认：`ctx.ui.confirm` 替代 `authorizationRef`；首条输入落 `kind:'user'` 并记录确认 interaction；只放行浏览器 chief、无未结束 Task；预检/复检、原子事务、幂等/取消、侧栏失效；契约先对齐。
- 2026-12-02 用户确认：当前会话不接管任务，派生独立会话；默认工作区分配；首期最多 2 条；纯聊天入口，不做看板按钮；不新增角色/父子关系/自动合流。

# Telegram Bridge 一期 Plan

## Goal

在不改动 Server、Store、鉴权、RPC 与数据库的前提下，新增一个独立的本机 Bridge 进程：把同一实例全部项目的 pending 交互推送到白名单 Telegram 用户，允许用户从 Telegram 回答，并与浏览器保持同一份交互事实。

产品依据：[主管对话 C-08](../../../docs/productnew/modules/chief-conversation.md)、[产品验收 AC-68](../../../docs/productnew/acceptance.md)、[用户流程 J-14](../../../docs/productnew/journeys.md)。实现契约：[Telegram Bridge](../../../docs/technicalnew/telegram-bridge.md)。

## Scope

新增：

- `kaiming/src/bridge/main.ts`：进程入口、配置读取、单实例锁、启动/停止。
- `kaiming/src/bridge/types.ts`：Bridge 配置、交互快照、投递状态、Telegram 更新等类型。
- `kaiming/src/bridge/rpc-client.ts`：`auth.login`、`project.list` 分页、`interaction.list`、`task.get`、`session.get`、`interaction.respond`；401/CSRF 重登一次。
- `kaiming/src/bridge/state-store.ts`：`state.json` 原子读写、0600、损坏回退、旧按钮映射。
- `kaiming/src/bridge/router.ts`：轮询、差异、卡片生命周期、命令路由、回答提交、状态收敛。
- `kaiming/src/bridge/adapters/telegram.ts`：`getUpdates` 长轮询、白名单、inline keyboard、Reply 映射、编辑消息、代理、429。
- `kaiming/package.json` 与 `kaiming/package-lock.json`：`bridge` 脚本（与 `mcp` 一样加载 `.env`）；代理支持所需 `undici` 依赖。
- `kaiming/test/bridge-*.test.ts`：见验证节。

本次文档改动（已完成，待用户 Review）：

- `docs/productnew/modules/chief-conversation.md` C-08
- `docs/productnew/acceptance.md` AC-68
- `docs/productnew/journeys.md` J-14
- `docs/productnew/README.md` §6/§7
- `docs/technicalnew/telegram-bridge.md`
- `docs/technicalnew/README.md` 索引行

## Interfaces and behavior

### 认证

- `POST /api/v1/rpc` → `auth.login {password}`；保存 `Set-Cookie` 的 `kaiming_session` 与返回的 `csrfToken`。
- 读请求带 Cookie；`interaction.respond` 另带 `x-kaiming-csrf`。
- `401` 或 `403` 且 `details.csrf === true`：重新登录，同一参数重试一次；其他 `403` 不重试。
- 不使用 `/mcp` Bearer，不新增机器令牌，不绕过 CSRF。

### 轮询

- `KAIMING_BRIDGE_POLL_MS` 默认 2000；单轮不重叠。
- `project.list` 按 `nextCursor` 翻完全部页；只对 `pendingDecisions > 0` 的项目调 `interaction.list {projectId}`。
- 差异：新增 → 卡片；消失 → 去按钮并标“已处理或已失效”。
- 新卡片才补 `task.get {taskId}` 取 `goal`、`session.get {sourceSessionId}` 取 `roleId`；已有卡片不重复查询。
- 失败按 1s/2s/5s/15s/30s 退避；恢复后全量对账。

### Telegram

- `getUpdates` 长轮询；`update_id` 持久化；单实例锁。
- 白名单 `TG_ALLOWED_USER_IDS` 必填；非白名单静默丢弃。
- `confirm`：确认/取消两个按钮；`select`：每个选项一个按钮；`input`：Reply 该消息。
- callback 先 `answerCallbackQuery`；成功编辑原消息去按钮；版本冲突/已处理/失效只编辑为“已处理或已失效”。
- 正文 4096、按钮文字 64、选项最多 10 个；统一纯文本或严格 HTML 转义。
- `TG_PROXY_URL` 可选；使用 `undici` `ProxyAgent`；`TG_API_BASE` 供测试。
- 日志只记 ID/结果/错误码，不记正文、Token、Cookie、CSRF。

### 状态

- 默认 `${KAIMING_BRIDGE_STATE_DIR:-${XDG_STATE_HOME:-~/.local/state}/kaiming-bridge}/state.json`；目录 0700，文件 0600。
- 字段：`version`、`telegram.updateId`、`focus`、`messages[interactionId] = {chatId,messageId,projectId,revision,method,options}`。
- 原子写；损坏时改名 `state.corrupt-<ts>.json` 并空状态启动；不保存任何秘密或正文。
- 交互成功后删除映射；消失但编辑失败时下一轮再试。

## Invariants

- 不改 `kaiming/src/server/**`、`kaiming/src/store/**`、`kaiming/src/runtime/**`、`kaiming/src/mcp/**` 的行为与 schema。
- Bridge 只通过公开 RPC 访问工作台；不直接打开 SQLite、不 import 内部 store/runtime。
- Bridge 崩溃、重启、断网不影响 Server、Task、Pi Session 或浏览器。
- 回答只走 `interaction.respond` + `expectedRevision`；不自动答复、不超时答复、不重复提交。
- 答复载荷与浏览器一致：confirm `{confirmed: boolean}`；select/input `{value: string}`；`expectedRevision` 用卡片保存的版本。
- 一期不向主管发指令、不控制 Task、不改项目/文件。
- 不在 Telegram 消息、日志、状态文件中出现访问口令、Bot Token、Cookie、CSRF 或完整问题正文。
- 非白名单用户不能触发任何 RPC 或消息编辑。

## Out of scope

- 全局 SSE / `GlobalEventHub` / 事件 schema。
- Bearer RPC、CSRF 例外、新的机器认证通道。
- 数据库表/字段/schema 变更。
- 浏览器 UI 改动。
- 飞书或其他渠道；二期 `ChannelAdapter` 扩展。
- 高危文本识别、自动确认删除。
- Telegram → 主管发指令、暂停/取消 Task、项目/文件写操作。
- 浏览器与 Telegram 的 `answeredBy` 来源区分（一期都记为 `local`）。

## Verification

Verification profile: `focused`

实现自查：

- `npm --prefix kaiming run typecheck`
- `npm --prefix kaiming test -- test/bridge-rpc.test.ts test/bridge-rounds.test.ts test/bridge-state.test.ts test/bridge-telegram.test.ts test/bridge-e2e.test.ts`
- 不跑全量 suite、不跑 webapp/浏览器 E2E。

覆盖：

- RPC：登录、分页、401 重登、CSRF 403 重登一次、其他 403 不重试。
- 轮询：新增/消失/不变、分页、退避、单轮不重叠。
- 状态：原子写、0600、损坏回退、旧按钮映射、成功后删除。
- Telegram：callback 解析、白名单、重复 update、按钮/正文截断、429、编辑失败。
- 集成：真实 workbench + 本地假 Telegram（`TG_API_BASE`）；造 pending 交互，验证投递、回答、浏览器侧消失、Bridge 重启后旧按钮仍可答。

负向控制（必须真实失败）：

- 重复 callback → 第二次不得再次调用 `interaction.respond` 成功。
- 非白名单用户 → 零消息、零 RPC。
- 过期 `expectedRevision` → 不得报成功，只能标失效。
- 状态文件损坏 → 进程不崩溃，旧按钮只能失效。
- Bridge 停止 → workbench 的读写与交互不受影响。
- 401/CSRF 失效 → 只重登重试一次，不能无限循环。

人工门禁：

- 真实 Telegram Bot；两个项目各一条待答；分别从 Telegram 与浏览器回答；重启 Bridge 后点旧按钮；非白名单账号再试。

## Risks and notes

- `undici` 为代理支持新增的显式依赖；若不接受新增依赖，一期只能直连 `api.telegram.org`，需要用户另行确认。
- 一期 `answeredBy` 仍为 `local`，浏览器与 Telegram 在审计上不可区分；如需区分，另立结构化来源字段。
- Telegram 消息编辑可能因消息过旧或用户删除而失败；失败只记录，不影响交互事实。
- 项目显示名取 `realPath` basename，重名时追加 `projectId` 后 6 位；不使用未持久化的“项目名”。

## Approval

待用户 Review。Review 通过后按 `Plan → Develop → Independent Review → Test → Settlement` 执行；开发前不修改上述范围之外的代码。

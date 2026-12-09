# 即时消息桥接（Telegram）实现契约

产品依据：[主管对话 C-08](../productnew/modules/chief-conversation.md)、[产品验收 AC-68](../productnew/acceptance.md)、[用户流程 J-14](../productnew/journeys.md)。本页定义一期实现面：独立 Bridge 进程、登录与轮询、Telegram 适配、状态文件、失败路径与验证。**它不新增业务规则**：Bridge 只是工作台的一个本地客户端，回答仍走 `interaction.respond`，任务与交付规则不变。

## B1 形态与进程

| 项 | 决定 |
|---|---|
| 入口 | `npm --prefix kaiming run bridge`（`node src/bridge/main.ts`）；与 `npm run mcp` 同级，独立启停 |
| 进程 | 独立 Node 进程，不是 Server 的子进程，也不直接打开 SQLite；Bridge 崩溃、重启或断网都不影响正在运行的 Server、Task 与 Pi Session |
| 连接 | 只通过 `KAIMING_URL`（默认 `http://127.0.0.1:4173`）的公开 JSON-RPC 访问；不导入 `src/store`、`src/runtime` 或 `src/server` 的内部实现 |
| 单实例 | 以 `<stateDir>/bridge.lock` 的 pid 锁保证同一工作台只跑一个 Bridge；第二个进程启动即报错退出，避免两个 `getUpdates` 互相抢更新 |
| 状态 | 只保存 Bridge 自己的投递与游标状态到 `<stateDir>/state.json`；不新增数据库表、不新增 Server 字段、不改 schema |
| 一期范围 | 推送并回答全部项目的 pending `confirm` / `select` / `input`；只读查看项目与任务；不向主管发指令，不暂停/取消 Task，不改项目文件 |

`KAIMING_URL` 只允许本机回环或用户显式配置的地址；Bridge 不监听端口，不对外提供服务。

## B2 认证与 RPC

一期**不使用** `/mcp` 的 Bearer，也不新增机器令牌或 CSRF 例外：

| 项 | 决定 |
|---|---|
| 登录 | `POST /api/v1/rpc`，`method: "auth.login"`，`params: { password }`；从响应 `Set-Cookie` 取 `kaiming_session`，从结果取 `csrfToken` |
| 读 | 带 `Cookie: kaiming_session=...`；`project.list` / `interaction.list` / `task.get` / `task.list` / `session.get` 都是只读 |
| 写 | `interaction.respond` 是 `write`；除 Cookie 外必须带 `x-kaiming-csrf: <csrfToken>` |
| 失效 | `401` 或 `403` 且 `details.csrf === true`：重新 `auth.login`，用同一参数重试**一次**；其他 `403` 不重试，记录原因 |
| 秘密 | 访问口令只从环境变量读取；Cookie、CSRF、Bot Token 只留在内存，不写入 `state.json`、日志或 Telegram 消息 |
| 重试 | 读请求可安全重试；`interaction.respond` 带 `expectedRevision`，重试遇到版本冲突即视为已答或已失效，不重复提交 |

`auth.login` 是 `write: false`，不需要 CSRF；登录后的写请求仍按浏览器同一条 CSRF 规则校验。Bridge 不修改 `src/server/http.ts` 或 `src/server/auth.ts`。

## B3 轮询与对账

一期不使用全局 SSE，也不订阅 `invalidate`；事实来自现有只读 RPC：

| 步骤 | 调用 | 说明 |
|---|---|---|
| 1 | `project.list` | 每 `KAIMING_BRIDGE_POLL_MS`（默认 2000）一次；按 `nextCursor` 翻完所有页，不能只读第一页 |
| 2 | `interaction.list` | 只对 `pendingDecisions > 0` 的项目调用；参数只有 `projectId`，不传 `sessionId`，取该项目全部 pending 交互 |
| 3 | 差异 | 新出现的 `interactionId` 发卡；上一轮存在、本轮消失的卡片去按钮并标“已处理或已失效” |
| 4 | 补事实 | 仅为新卡片调用 `task.get` 取 `goal`、`session.get` 取来源角色；已有卡片不重复查询 |

- 单次轮询不重叠：上一轮未完成时跳过本轮，避免慢网堆积。
- 轮询失败按 1s → 2s → 5s → 15s → 30s 退避；恢复后做一次全量对账，不补发历史已处理项。
- 项目列表为空、目录缺失或没有 pending 都是正常结果，不创建占位消息。
- 项目显示名取 `realPath` 的 basename；重名时追加 `projectId` 后 6 位，不把完整内部 ID 放在标题里。
- 卡片上的 Task 标题取 `goal`，来源角色取 `sourceSessionId` 的 `roleId`；查不到时省略，不阻断投递。

## B4 Telegram 适配

| 项 | 决定 |
|---|---|
| 更新 | `getUpdates` 长轮询（timeout 25–30s）；持久化 `update_id`，重启后从下一个开始，已处理的不重复执行 |
| 白名单 | `TG_ALLOWED_USER_IDS` 必填，逗号分隔数字；一期只接受私聊，群组/频道消息一律忽略；非白名单的私聊与 callback 静默丢弃，不回复 |
| 发送目的地 | `TG_CHAT_ID` 可选；缺省为白名单第一个用户。自定义值必须在该白名单内且为私聊。一期不向群组发送卡片。 |
| confirm | 两个 inline 按钮：确认 / 取消；callback data 用短码 `a:<interactionId>:1` / `a:<interactionId>:0` |
| select | 每个选项一个按钮；callback data `a:<interactionId>:<index>`；索引映射到本轮保存的 options，不把长文本塞进 callback |
| input | 发提示消息；用户 **Reply 该消息** 时按 `reply_to_message.message_id` 找到 `interactionId`；不把普通聊天文字猜成答案 |
| 答复载荷 | confirm 提交 `{ "confirmed": true|false }`；select 与 input 提交 `{ "value": "<选项或文本>" }`。与浏览器 `responseFor` 一致；`expectedRevision` 用卡片保存的版本，写请求 `requestId` 固定为 `bridge-answer:<interactionId>:<revision>`，重登重试不重复作答 |
| 回调应答 | 收到 callback 先 `answerCallbackQuery`，再调 RPC；RPC 慢也不能让 Telegram 等 10 秒超时 |
| 成功 | 编辑原消息，去掉按钮，显示“✅ 已选择：<选项>”或“✅ 已提交” |
| 失效 | 版本冲突、已被浏览器回答、任务中止或交互不存在：编辑为“⚪ 已处理或已失效”，不重试、不重复提交 |
| 重启后的旧按钮 | 依靠 `state.json` 里的 `interactionId → { projectId, revision, method, options }` 映射继续提交；状态丢失或映射不存在时只回“已失效” |
| 长度 | 正文截断到 4000 个 UTF-16 单元（Telegram 上限 4096，留余量）；按钮文字截断到 64 单元；选项最多展示 10 个，其余提示到浏览器处理 |
| 转义 | 统一使用纯文本或严格 HTML 转义；项目名、Task 标题、问题正文里的 `<`、`&` 不能破坏消息 |
| 代理 | `TG_PROXY_URL` 可选；Node 原生 `fetch` 不自动读代理环境变量，使用 `undici` 的 `ProxyAgent`（或等价依赖）显式接入 |
| 测试入口 | `TG_API_BASE` 可覆盖 `https://api.telegram.org`，测试指向本地假 Telegram 服务；真实 token 不进入测试 |
| 日志 | 只记录 `interactionId` / `projectId` / 结果 / 错误码；不打印问题正文、选项全文、Bot Token、Cookie 或 CSRF |

`confirm` 的“高危”标记一期不做：`interactions` 没有结构化 risk 字段，靠标题或文案猜“删除确认”属于文本特征防御，容易误判。需要时另立字段与产品规则。

## B5 状态文件

默认路径 `${KAIMING_BRIDGE_STATE_DIR:-${XDG_STATE_HOME:-~/.local/state}/kaiming-bridge}`，所有平台一致；需要放到 macOS 原生目录时由用户显式设置环境变量。目录权限 0700，文件 0600；写入采用临时文件 + `rename` 原子替换。

```json
{
  "version": 1,
  "telegram": { "updateId": 123456789 },
  "focus": { "12345678": "p-xxxxxxxxxxxx" },
  "messages": {
    "q-xxxxxxxxxxxx": {
      "chatId": 12345678,
      "messageId": 42,
      "projectId": "p-xxxxxxxxxxxx",
      "revision": 3,
      "method": "select",
      "options": ["方案 A", "方案 B"]
    }
  }
}
```

- 不保存访问口令、Bot Token、Cookie、CSRF、问题正文或答复正文。
- 交互成功后删除对应 `messages` 条目；交互消失但编辑失败时保留一次，下一轮再试。
- 状态文件损坏时重命名为 `state.corrupt-<timestamp>.json` 并从空状态启动；旧按钮只能得到“已失效”，不能让 Bridge 崩溃。
- 状态目录不可写时启动失败并说明原因，不静默退化为“每次重启都丢映射”。

## B6 失败路径

| 情况 | 行为 |
|---|---|
| 工作台未启动或地址错误 | 记录明确原因，按退避重试；不创建任何会话或交互 |
| 口令错误 | 启动时明确报错并退出；不在日志里回显口令 |
| 登录过期 / Server 重启 | 重新 `auth.login` 并重试一次；仍失败则等待下一轮 |
| CSRF 失败 | 只对 `details.csrf === true` 重登重试一次；其他 403 记录并不重试 |
| 轮询超时 / 连接断开 | 保持已有卡片与 `update_id`；恢复后全量对账 |
| Telegram 429 | 卡片发送/编辑与更新轮询按 `retry_after` 等待；回答后的收尾编辑 429 记录并在下一轮重试，不丢交互事实 |
| callback 重复 | `update_id` 去重 + `expectedRevision` 拒绝重复提交；第二次只改写为已处理 |
| 非白名单用户 | 静默忽略，不泄露项目名或问题内容 |
| 状态文件写失败 | 记录错误并继续当前轮；下次启动可能丢旧按钮映射，旧按钮按失效处理 |
| Bridge 停止 | 浏览器、Task、交互与通知全部不受影响；重新启动后对账 |

## B7 非目标（一期）

- 不加全局 SSE、`GlobalEventHub`、事件 schema 或 Bearer RPC。
- 不加数据库表/字段，不改 `interactions`、`sessions`、`tasks`。
- 不做 Telegram → 主管发指令、暂停/取消 Task、项目/文件写操作。
- 不做飞书或其他渠道；`ChannelAdapter` 只保留一个 Telegram 实现，二期再扩展。
- 不做自动答复、超时答复、自动确认删除。
- 不做高危文本识别；不做附件下载或图片理解。
- 不区分浏览器与 Telegram 的 `answeredBy`：一期两者都记为 `local`；需要来源区分时另立结构化字段。

## B8 验证

实现按 `focused` 档验证，不跑全量套件，不跑浏览器 E2E：

- 单元：轮询差异（新增/消失/不变）、`project.list` 分页、401 重登、CSRF 403 重登一次、状态映射、callback 解析、按钮/正文截断、非白名单过滤、版本冲突。
- 集成：真实 workbench + 本地假 Telegram 服务（`TG_API_BASE`）；用现有 RPC 造出 pending 交互，验证投递、回答、浏览器侧消失、Bridge 重启后旧按钮仍可答。
- 负向控制：重复 callback 不二次提交；非白名单不产生消息；过期 revision 不得报成功；状态文件损坏不崩溃且旧按钮失效；Bridge 停止时 workbench 读写不受影响。
- 人工门禁：真实 Telegram Bot，两个项目各一条待答，分别从 Telegram 与浏览器回答；重启 Bridge 后点旧按钮；非白名单账号再试一次。

# A：question select/input 方案说明透传与可读展示

日期：2026-12-05
基线：`342b54d`
验证档：`focused`（工具参数到 interaction 的本地契约 + 交互卡片，非共享状态机/迁移）
状态：已完成实现、独立 Review（三轮 passed）与独立 Test（passed）；文档与结算随本次提交收口。

## 目标

修复 `question` 工具在 `select` / `input` 上静默丢弃 `message` 的缺陷，让：

- 任何角色通过原生 `question` 发起的 select/input，`message` 都写入 interaction 并显示在卡片；
- Chief 的方案比较、权衡和推荐先出现在主对话正文，`question.message` 放可独立阅读的摘要；
- 回答后，聊天流的 question 工具记录可读地保留当时的说明、选项和选择；
- Inbox 和聊天卡片对长说明保留换行/Markdown，并限制高度、可滚动，不撑爆输入区。

## 范围

- `kaiming/src/tools/question-tool.ts`
- `kaiming/src/runtime/interactions.ts`
- `kaiming/webapp/src/v6/chat/InteractionCard.tsx`
- `kaiming/webapp/src/v6/chat/QuestionMessage.tsx`（新增）
- `kaiming/webapp/src/v6/chat/TranscriptView.tsx`
- `kaiming/webapp/src/v6/inbox/InboxPage.tsx`
- `kaiming/webapp/src/v6/styles.css`
- `kaiming/test/server-interaction.test.ts`
- `kaiming/webapp/test/v6-question-message.test.tsx`（新增）
- `kaiming/browser/question-message.spec.ts`（新增浏览器路径）
- `docs/technicalnew/prompts/base.md`
- `docs/technicalnew/prompts/chief.md`
- `docs/technicalnew/agents-and-tools.md`
- `docs/technicalnew/ui-design.md`
- `docs/technicalnew/validation.md`

## 设计

1. **透传**
   - `question.execute` 对 select/input 把 `message` 放进 `ctx.ui.*` 的第三参数 `opts`，同时保留 `signal`。
   - `ExtensionUIDialogOptions` 本身没有 `message` 字段；在工具侧用本地扩展类型传对象，不修改 Pi SDK。
   - `createUiAdapter` 从 `opts` 读取非空字符串 `message`，select/input 分支写入 `bridge.ask({ ..., message })`；confirm 保持第二参数语义。
   - `bridge.ask` 与 `store.createInteraction` 已支持 `message`，不改 schema。

2. **展示**
   - 新增 `QuestionMessage`：复用现有 `Markdown`（`breaks: true`）渲染，容器 `max-height` + `overflow-y` + `overflow-wrap`。
   - `InteractionCard` 用它替换无换行的 `<p>`；Inbox 的非破坏性 question 也使用它。
   - `TranscriptView` 对 `name === 'question'` 的 tool group 做专用详情：解析 args 显示 title/message/options，并保留结果文本；不新增持久化对象。
   - 成员跨会话的 resolved interaction 不在本轮新增独立历史入口；其问题内容随 message 透传后在 Chief/Inbox 卡片可见。

3. **Prompt**
   - `base.md`：select/input 的 `message` 必须自包含，说明问题、影响和推荐，不依赖用户看不到的 assistant 正文。
   - `chief.md`：向用户做方案决策前，先在主对话正文给出方案对比、权衡和推荐，再用 `question` 的精简 `message` 提问。
   - 改 prompt 后运行 `npm run check:prompts`，服务进程重启才生效。

## 不做

- 不改 Pi SDK、不改 interactions schema、不新增交互状态或业务确认类型。
- 不把历史 NULL message 回填数据库；旧 Pi tool call args 仍可在原工具记录看到。
- 不新增 Chief 主频道专门展示成员 resolved interaction 的新历史面板；本轮只保证提问当时卡片完整。
- 不跑全量套件；本次不是 broad 变更。

## 验收

- 真实 stub 模型触发 `question(select, message=<多行文本>)` 后，`state.db.interactions.message` 与原文一致；input 同样；confirm 不回归。
- 旧代码（只丢 message）上新增服务端断言失败，作为缺陷复现/负向控制。
- 真实浏览器提交一个长多行 Markdown 方案：卡片显示标题、完整说明、选项；说明有可读排版和高度滚动，不撑破 composer；回答后 tool activity 展开仍能看到 question 的说明和选择。
- Inbox 的 question 说明保持换行/可滚动。
- `base.md` / `chief.md` 的新约束通过 `check:prompts`，明确主对话方案说明和卡片摘要的分工。
- 定向测试、webapp 类型检查、webapp 测试和新增浏览器路径通过；未覆盖项写明。

## 验证

- 开发 TDD：先加 select/input message 断言，运行 `npx vitest run test/server-interaction.test.ts` 观察 red；实现后同命令 green。
- `npx vitest run test/server-interaction.test.ts`
- `npm --prefix webapp test -- test/v6-question-message.test.tsx`
- `npm --prefix webapp run typecheck`
- `npm run build` + `npx playwright test browser/question-message.spec.ts`
- `npm run check:prompts`
- `npm run typecheck`（记录既有诊断，不把既有诊断算作本轮失败）

## 风险

- 通过 `ctx.ui` 的 `opts` 透传 `message` 属于 Pi 未在类型中声明的软扩展；SDK 升级时必须重跑 select/input 回归。
- 卡片使用 Markdown 渲染模型文本；沿用现有 MarkdownIt（html 未开启），不新增 HTML 注入面。
- 工具记录是原始历史投影，成员跨会话的历史展示不等同于 Chief 主频道历史；本轮不扩大。

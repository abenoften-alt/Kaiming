# Implementation：question select/input 方案说明透传与可读展示

日期：2026-12-05
基线：`342b54d`
验证档：`focused`

## 实际改变

- `src/tools/question-tool.ts`：select/input 把 `message` 放进 `ctx.ui.*` 第三参数 opts；保留 `signal`；confirm 仍用第二参数。
- `src/runtime/interactions.ts`：`createUiAdapter` 从 opts 读取非空 message，select/input 传给 `bridge.ask` 的 `message`；confirm 不变。
- `webapp/src/v6/chat/QuestionMessage.tsx`：新增共用渲染，复用 `Markdown`；容器有最大高度和滚动。
- `webapp/src/v6/chat/InteractionCard.tsx`：问题说明改用 `QuestionMessage`，不再是无换行 `<p>`。
- `webapp/src/v6/inbox/InboxPage.tsx`：普通 question 说明改用 `QuestionMessage`；删除确认保留原有 pre-wrap。
- `webapp/src/v6/chat/InteractionCard.tsx` / `InboxPage.tsx`：键盘处理跳过 INPUT/TEXTAREA/BUTTON/A/SELECT，避免聚焦 question 内的链接/按钮后误提交；input 卡片按 Escape 改为 `onLater`，不再只隐藏唯一输入框。Chat 卡片和 Chat question 历史详情接入 `openChatLink`，项目文件链接进入文件页而非整页跳转。
- `webapp/src/v6/chat/TranscriptView.tsx`：question 工具记录专用详情，展开显示 title、message、options 和工具结果文本；未新增持久化对象。
- `webapp/src/v6/styles.css`：question message 40vh 滚动、Markdown 段落边距、选项标签样式。
- Prompt：`base.md` 要求 select/input message 自包含；`chief.md` 要求方案决策先在主对话写比较/权衡/推荐，再发精简 message。
- 文档：`agents-and-tools.md` 记录 opts 透传契约；`ui-design.md` 记录卡片/Inbox/工具记录展示。

## TDD / 负向证据

先改 `test/server-interaction.test.ts`，在旧实现上运行：

```text
Tests  2 failed | 10 skipped
- select message: null
- input message: null
```

修复后同一组：

```text
test/server-interaction.test.ts (12 tests) 12 passed
```

## 执行检查

- `npx vitest run test/server-interaction.test.ts`：**12/12 passed**
- `npm --prefix webapp test -- test/v6-question-message.test.tsx test/v6-chat-live.test.tsx test/v6-transcript.test.ts`：**3 files / 13 tests passed**
- `npm --prefix webapp run typecheck`：通过
- `npm run build`：通过（web-static）
- `npx playwright test browser/question-message.spec.ts`：**2/2 passed**；真实 Chromium 完成 Chat 卡片、长文本/Inbox、回答后工具记录、input Escape 恢复、question 链接路由。
- `npm run check:prompts`：**15/15 passed**
- `npm run typecheck`：仅既有 12 条 Web UI/i18n 诊断，改动文件 0 条
- 独立 Review：四轮均 **passed**，无 P0–P2；P3 链接 Enter、input Escape 与 question onLink 已修并复审。
- 独立 Test：**passed**；第二轮复跑 browser **2/2**、server 12/12、webapp 13/13；input Escape 可恢复、question 链接进入 `/v6/files`，负向控制用错误期望 message 在目标字段失败。报告见 `test-independent.md`。

## 未覆盖 / 边界

- 未跑全量服务端或 webapp 套件（focused）。
- 旧 `interactions.message = NULL` 不回填；旧 Pi tool call args 仍可在原工具记录查看，但不会反向修复旧 interaction 行。
- 成员跨会话的 resolved interaction 没有新增 Chief 主频道的独立历史入口；本轮保证提问当时卡片和原 tool activity 可读。
- 未在 Linux 复跑浏览器。
- `docs/technicalnew/gap-register.md` 的未提交改动是用户已有改动，本轮未触碰。

# Settlement：question select/input message 透传与可读展示

日期：2026-12-05
基线：`342b54d`
验证档：`focused`
状态：实现、独立 Review、独立 Test 完成；文档与本次工作记录随提交收口。

## 目标与结果

修复 `question` 工具 select/input 的 `message` 被 `ctx.ui` 适配层丢弃的缺陷，并让 A 的展示/提示词/prompt 面完整：

- 模型写入的 message 进入 `interactions.message`，Chat/Inbox 卡片显示完整说明；
- 长 Markdown 说明限制 40vh 并滚动，不撑破 composer；
- 回答后 Chat 的 question tool activity 可展开查看 message/options/结果；
- `base.md` 要求 select/input message 自包含，`chief.md` 要求方案决策先写主对话比较/推荐；
- 聚焦链接按 Enter 不再误提交答案。

## 实际改变

- `kaiming/src/tools/question-tool.ts`：select/input 把 message 放进第三参数 opts，保留 signal。
- `kaiming/src/runtime/interactions.ts`：adapter 读取非空 opts.message 传给 `bridge.ask`；confirm 语义不变。
- `kaiming/webapp/src/v6/chat/QuestionMessage.tsx`：共用 Markdown 渲染与高度滚动。
- `kaiming/webapp/src/v6/chat/InteractionCard.tsx`、`InboxPage.tsx`：说明渲染与交互元素键盘守卫；input 卡片按 Escape 改为 `onLater`（不再只隐藏唯一输入框）；question 说明接入 `openChatLink`；删除确认分支保持 raw pre-wrap。
- `kaiming/webapp/src/v6/chat/TranscriptView.tsx`：question tool activity 可读详情。
- `kaiming/webapp/src/v6/styles.css`：question message/options 样式。
- `kaiming/test/server-interaction.test.ts`：select/input message 真实适配层回归。
- `kaiming/webapp/test/v6-question-message.test.tsx`、`kaiming/browser/question-message.spec.ts`：Markdown/长文本/Inbox/回答后记录的真实入口验证。
- Prompt/文档：`base.md`、`chief.md`、`agents-and-tools.md`、`ui-design.md`、`validation.md`。

## 验证

- 真实 stub 模型 + RPC：`test/server-interaction.test.ts` **12/12 passed**；旧实现上新增 select/input 断言 2 条红。
- webapp 相关：3 文件 **13/13 passed**；webapp typecheck 通过。
- 真实 Chromium：`browser/question-message.spec.ts` **2/2 passed**（长 Markdown/Inbox/回答后详情；input Escape 可恢复；question 链接走文件页而非整页跳转）；60 行探针确认 40vh 滚动（288/720）与 scrollHeight > clientHeight，链接 Enter 不提交。
- `check:prompts` **15/15 passed**；`npm run typecheck` 仍仅既有 12 条 Web UI/i18n 诊断，改动文件 0 条。
- 独立 Review：四轮 **passed**，无 P0–P2；P3 链接 Enter、input Escape 与 question onLink 已修并复审。
- 独立 Test：**passed**；第二轮复跑 browser **2/2**、server 12/12、webapp 13/13；input Escape 可恢复、question 链接进入 `/v6/files`，负向控制用错误期望 message 在目标字段失败。
- 详见 `implementation.md`、`review.md`、`test-independent.md`。

## 文档

- `docs/technicalnew/agents-and-tools.md`：question opts.message 透传与自包含约束。
- `docs/technicalnew/ui-design.md`：共用 QuestionMessage、40vh 滚动、question tool activity 详情；Inbox 删除确认例外。
- `docs/technicalnew/prompts/base.md`、`chief.md`：角色问答与方案决策约束。
- `docs/technicalnew/validation.md`：本工作包证据、独立结论与边界。

## 未解决 / 边界

- 旧 `interactions.message = NULL` 不回填；旧 Pi tool call args 仍可在原工具记录查看。
- 成员跨会话 resolved interaction 没有新增 Chief 主频道独立历史入口；本轮只保证提问当时卡片和原 tool activity 可读。
- Inbox 普通 question 的链接仍按浏览器默认行为（该页没有 projectRoot 文件链接解析器）；Chat 卡片与 Chat 历史 question 详情已接入 `openChatLink`。Chat 卡片使用任务无关的链接解析，成员来源问题的 worktree 相对路径会按主 checkout 打开。
- 未跑全量服务端/webapp 套件（focused）；未在 Linux/其他浏览器复跑；prompt 检查不证明运行时模型一定遵循。
- `docs/technicalnew/gap-register.md` 的未提交改动是用户已有改动，本轮未触碰。

## 生效前提

Prompt 正文按进程 `promptDir` 缓存；部署后必须先执行 `npm --prefix kaiming run build`，再重启工作台进程，否则旧 prompt 与旧前端仍会生效。代码修复同样在重启后生效。

## 完成条件

Plan、实现、独立 Review/Test、文档、结算与提交一并保存；提交后本工作包收口。

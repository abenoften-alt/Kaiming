# Review：question select/input message 透传与可读展示

- 日期：2026-12-05
- 基线：`342b54d`（审查未提交工作树）
- 验证档：`focused`（审查为只读静态核对；未重跑套件，已执行证据见 `implementation.md`）
- 结论：**passed**（0 × 未关闭 P0/P1/P2；首轮 P3、第二轮数字快捷键残余、第四轮 P2 input Escape / P3 链接路由均已修复并复核；无新增阻断项）
- 总体置信度：0.90

## 1. 逐跳核对（message 透传）

| 跳 | 证据 | 结论 |
|---|---|---|
| `question.execute` | `src/tools/question-tool.ts:132-143`：`dialog` 含 `signal` 与 `message`；select/input 作为第三参数调用 `ctx.ui.*`；confirm 仍用第二参数 `request.message ?? ''` | 正确 |
| Pi 1.0.0 对第三参数的转发 | `node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/runner.js:359-368` `wrapUIPromptContext` 显式 `ui.select(title, options, opts)`；`runner.js:596-608` 工具的 `ctx.ui` 即 `runner.uiContext`；`agent-session.js:2626` 只做该包装。`package.json` 锁定 `pi-coding-agent 1.0.0` | 第三参数原样到达宿主，注释“Pi forwards the third argument to the host untouched”成立 |
| `createUiAdapter` | `src/runtime/interactions.ts:221-253`：从 `opts` 读取非空 string `message`；select/input 经 `withMessage` 写入 `bridge.ask`；confirm 分支 `:237-238` 与基线逐字一致 | 正确；空白 message 被丢弃，语义合理 |
| `bridge.ask` / `store.createInteraction` | `src/runtime/interactions.ts:89-101` 透传 `message`；`src/store/store.ts:1384-1402` 写入 `interactions.message` 列（`params.message ?? null`） | 无 schema 变化，select/input 也会落库 |
| 客户端读取 | `src/server/read-methods.ts:399-414`（Inbox）与 `src/server/stream-methods.ts:131-147`（Chat 快照）都对所有 method 输出 `message` | 卡片有数据源 |
| 原生 raw-question 路径 | `src/runtime/raw-question.ts:247-256` 原本就把 select/input 的 message 传给 `bridge.ask` | 未受本轮改动影响；与“只有原生 tool 丢 message”的诊断一致 |

confirm 不回归：`src/runtime/interactions.ts:237-238` 仍只取第二参数；`question-tool.ts:139` 仍把 message 作为第二参数；`src/runtime/deletion-gate.ts:451` 的 select 以 title 承载命令、不传 message，`src/tools/session-tools.ts:311` 的 confirm 走第二参数，二者均不受 `opts.message` 影响。

风险确认：“message 在 opts 中属于 Pi 类型未声明的软扩展”成立（`ExtensionUIDialogOptions` 只有 `signal`/`timeout`），但当前锁定版本原样转发，且 TypeScript 对变量不触发 excess-property 检查；计划中“SDK 升级需重跑回归”的边界登记是恰当处理。

## 2. 测试与负向控制

- 旧行为可证伪：`git show 342b54d:kaiming/src/runtime/interactions.ts` 的 select/input 分支不读取 message，`createInteraction` 收到 `message: undefined` 后落库为 NULL；因此新增断言在旧代码上必红。实现记录的红样例（select/input message 均为 null）与代码一致，负向控制有效。
- select 覆盖：`test/server-interaction.test.ts:181,195` 用多行 Markdown message 断言 **持久化行**（不是只断言 bridge 入参），并同时断言 options 与后续答复继续执行；能捕获“透传到 bridge 但未落库”的中间态。
- input 覆盖：`:222-249` 同时断言 message 与 placeholder，并走完 `interaction.respond` → run 结束。
- confirm 覆盖：`never overwrites an answer...` 用例保持原样，确认第二参数语义未被第三参数覆盖。
- 前端：`webapp/test/v6-question-message.test.tsx` 校验 Markdown 渲染（`<strong>`/`<li>`）与容器 class；高度/滚动由 `browser/question-message.spec.ts` 读取 computed style 覆盖；浏览器用例还覆盖“回答后 tool activity 展开仍见 message/options”。
- 测试质量评价：对 `focused` 档充分。未单测 `QuestionToolDetail` 的解析分支（非法 args 回退、image block 占位），但浏览器用例覆盖正常路径，且回退逻辑复用既有 `parseArgs`/`textResult`；不作为缺口。

## 3. UI 渲染与回归面

- `webapp/src/v6/chat/QuestionMessage.tsx:9-15` 复用共享 `Markdown`（`breaks: true`，markdown-it `html` 未开启），换行/列表保留且不新增 HTML 注入面；`webapp/src/v6/styles.css:326-332` 的 `max-height: 40vh; overflow-y: auto; overflow-wrap: anywhere` 生效于 `.v6` 下的 Chat 卡片、Inbox 与工具详情（App 根节点 `webapp/src/v6/App.tsx:217` 为 `.v6`）。
- Chat 卡片：`InteractionCard.tsx:99` 由无换行 `<p>` 换成 `QuestionMessage`，卡片仍在 composer 上方且说明区受限高度。
- Inbox：`InboxPage.tsx:463-469` 非删除分支改用 `QuestionMessage`（flex 子项 + Markdown）；删除分支 `:464-465` 与基线逐字一致，**无破坏性确认回归**。已核对 `destructive` 判定仍读取原始 `title+message`（`:405-406`），不受 Markdown 影响。
- 通用工具详情：`TranscriptView.tsx` 仅把结果文本抽取为 `textResult`（与旧实现等价），非 question 工具走原 `<details>` 路径，无回归。
- question 工具记录：`TranscriptView.tsx:91-128` 从 `callBlock.arguments` 解析 title/message/options，保留结果文本（含 `answer=...`）；args 非法时回退通用详情，不会丢记录。历史/实时均可用（`ContentBlock.toolCall.arguments` 原样来自 Pi JSONL）。
- 观察（首轮 P3，第二轮已修复，见 §6/§9）：新增的 Markdown 让 question 说明可含可聚焦 `<a>`；首轮两个卡片的键盘处理器只排除 `INPUT/TEXTAREA/BUTTON`，第二轮已加入 `A`/`SELECT`。

## 4. 文档与提示词

- `docs/technicalnew/agents-and-tools.md:124-130` 的 opts 契约与实际代码一致；`docs/technicalnew/ui-design.md:227` 的“QuestionMessage / 40vh / 回答后工具详情”与实现一致；未承诺成员跨会话历史入口（“不新增持久化历史对象”准确）。
- `docs/technicalnew/prompts/base.md`：要求 select/input 的 message 自包含；`chief.md`：要求先在主对话给出比较/权衡/推荐，再发精简 message。二者互补，不承诺 UI 未实现的行为，且为英文（符合 `check:prompts` 的语言约束）。`runner.ts:229-236` 按 `promptDir` 缓存提示词，计划中“重启生效”的说明准确。
- `docs/technicalnew/ui-design.md` 的“Chat 卡片与 Inbox 共用 QuestionMessage”未注明 Inbox 删除确认例外，属措辞精度问题（见 §7），不构成行为错误。
- `docs/technicalnew/validation.md` 未更新：属于 Settlement 阶段的证据归档（历史惯例在该阶段写入独立 Review/Test 结果），Review 阶段不作为缺陷。`docs/technicalnew/gap-register.md` 的改动确认为用户既有改动，未纳入本次审查。

## 5. 范围与聚焦

- 无 schema/migration、无 Pi SDK 版本变更、无新增 interaction 状态或业务确认类型；产品代码为 2 个后端修改文件（`question-tool.ts`、`interactions.ts`）+ 4 个前端修改文件（`InteractionCard.tsx`、`TranscriptView.tsx`、`InboxPage.tsx`、`styles.css`）+ 1 个新增组件（`QuestionMessage.tsx`），均与“message 透传/可读展示”直接相关；另有 1 个服务端测试、1 个前端单测、1 个浏览器用例。
- `git status` 中 `.dev/work/question-message-a-20261205/` 为本任务记录，浏览器用例与前端单测均在计划范围内。`focused` 档合理；未发现无关产品改动。

## 6. Findings

### P3（非阻断，第二轮已修复）· Question 说明中的链接可被 Enter 误触发为“提交答案”

- 位置：`webapp/src/v6/chat/InteractionCard.tsx:66-70`、`webapp/src/v6/inbox/InboxPage.tsx:423-435`（引入点：`QuestionMessage` 在 `InteractionCard.tsx:99` / `InboxPage.tsx:467` 渲染 Markdown）。
- 触发：question 的 `message` 含 Markdown 链接或被 `linkify` 识别的 URL（模型常在说明中引用文档/链接）。这两个卡片在容器上监听 `keydown`，只排除 `INPUT/TEXTAREA/BUTTON`；新增的 `<a>` 获得焦点后按 Enter 会冒泡到卡片处理器，调用 `submitCurrent()` / `submit(interaction)`，以当前选中项（默认第 0 项）立即答复。
- 影响：答复一旦写入即受 `REQUEST_CONFLICT` 保护、无法改答，属于不可逆的误决策；同时说明里的链接在 Chat/Inbox 中点击会整页跳转（未接 `onLink`），会离开当前 SPA 页面（数据已持久化，可返回，但体验受损）。
- 修复建议：把 `A` 加入两处键盘排除；或在 `QuestionMessage` 的渲染结果上禁用链接激活。改动一行即可，不涉及产品行为变更。

```tsx
// webapp/src/v6/chat/InteractionCard.tsx
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          const tag = (event.target as HTMLElement).tagName;
          if (tag === 'INPUT' || tag === 'A') return;
          event.preventDefault();
          submitCurrent();
          return;
        }
```

```tsx
// webapp/src/v6/inbox/InboxPage.tsx
                if (target !== null && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'BUTTON' || target.tagName === 'A')) return;
```

处置：第二轮已按该方向修复（`InteractionCard.tsx:66-69`、`InboxPage.tsx:423-425` 均排除 `A`/`SELECT`），复核见 §9。

## 7. 已核对但未列为缺陷的边界

1. **Inbox 删除确认分支仍是无高度上限的 `pre-wrap` 纯文本**（`InboxPage.tsx:464-465`）。与基线逐字一致，是“保留删除确认的直白样式”的显式选择；但判定是文本启发式，普通 select 说明只要出现“移除/删除/delete”就会走该分支，从而不享受 Markdown/40vh。属既有启发式的边界，非本轮引入，故不阻断；若后续要求“所有 Inbox 说明统一受限高度”，可只给该分支补 `max-height/overflow` 而不改为 Markdown。
2. **`dialog` 从 `undefined` 变为总是 `{}`**（`question-tool.ts:132-135`）：Pi 1.0.0 的包装器与宿主适配器对 `{}` 与 `undefined` 处理一致，无行为差异。
3. **`QuestionMessage` 的 Markdown 对 confirm 说明同样生效**（Chat 卡片）：现有 confirm 说明为自然语言；命令类确认（deletion gate）走 select + title，不经过该组件，未见回归。
4. **工具详情结果截断 4000 字符**（`TranscriptView.tsx:124`）：与通用详情既有行为一致，非本轮引入。

## 8. 最终判定

**passed** —— 透传链路（tool → Pi opts → adapter → bridge → store → 快照/Inbox）完整且 confirm 语义未变；select/input 测试在旧代码上可复现红；展示改动有高度/滚动边界且 Inbox 删除分支与通用工具详情无回归；提示词与技术文档与实现一致；范围聚焦。唯一 P3（链接上的 Enter 误答复）为非阻断硬化项，不阻塞合入；该 P3 已在第二轮修复并复核通过（见 §9）。

## 9. 第二轮复核（P3 修复后，2026-12-05）

- **增量范围**：仅两个键盘守卫 hunk —— `webapp/src/v6/chat/InteractionCard.tsx:66-69` 与 `webapp/src/v6/inbox/InboxPage.tsx:423-425`。`git diff --numstat 342b54d` 显示仅这两个文件的改动行数增加（InteractionCard +4/−2、InboxPage +3/−2；首轮两者均为 +2/−1），其余已审文件（`question-tool.ts`、`interactions.ts`、`TranscriptView.tsx`、`styles.css`、`QuestionMessage.tsx`、测试、文档、prompt）的 diff 与首轮逐字一致；未修改产品源。
- **修复正确性**：两处守卫均加入 `A`（及 `SELECT`）。Chat 卡片在 Enter 分支内先取 `target` 再判断，链接获得焦点时按 Enter 直接 return，不再到达 `event.preventDefault()` / `submitCurrent()`；Inbox 的守卫在 handler 顶部，覆盖 Enter/Escape/方向键/数字键。`QuestionMessage` 渲染的 `<a>` 因此不再触发答复。
- **无回归**：
  - 卡片/文章本体（`div.card.ask`、`article`、title、message 文本节点）获得焦点时 Enter 仍按原路径答复（守卫只对交互元素提前 return）。
  - 输入法的 `<input>` 原本就被排除，且有自己的 `onKeyDown`（Enter 提交、Escape 关闭自定义输入），行为未变；卡片内没有 `<textarea>`/`<select>`，新增标签仅为防御性一致。
  - 选项/确认/“稍后”按钮现在走浏览器原生 Enter 激活（`onClick`），此前会被卡片 `preventDefault` 后强制 `submitCurrent()`（可能提交未聚焦的其他选项，按 Enter 于“稍后”甚至会误答复）；这是修正而不是回归，且无测试依赖旧行为——`browser/*.spec.ts` 中所有非 composer 的 `press('Enter')` 目标为 project-path 输入、题卡 textbox、会话改名输入或 project-switcher，无一在题卡按钮/链接上。
  - `webapp/test` 无直接触发 `InteractionCard`/`InboxPage` keydown 的用例，故无既有断言被该改动破坏。
- **残余（非阻断，非本轮引入）**：`InteractionCard` 的守卫仍位于 Enter 分支内，数字快捷键 `1-9`（`InteractionCard.tsx:82-89`）在焦点位于链接/按钮时仍会直接答复；这是卡片既有的全局数字键设计在新增可聚焦链路上的延伸，Inbox 因顶层守卫已不受影响。**第三轮已按“把守卫移到 handler 顶部（与 Inbox 同构）”修复，见 §10。**
- **验证口径**：Main 报告 webapp typecheck、build 与 `npx playwright test browser/question-message.spec.ts` 通过（1/1）。本复核为只读静态核对，未重跑套件；上述结论由代码路径与既有测试目标推导。
- **第二轮最终判定：passed** —— 首轮唯一 P3 已消除，未发现新增缺陷或回归；残余数字快捷键一致性属非阻断可选硬化。

## 10. 第三轮复核（残余数字快捷键修复后，2026-12-05）

- **增量范围**：仅 `webapp/src/v6/chat/InteractionCard.tsx`。完整 diff 只有三个 hunk：`QuestionMessage` import、message 渲染、以及守卫从 Enter 分支上移到 `onKeyDown` 顶部（`InteractionCard.tsx:63-72`）。`git diff --numstat 342b54d` 仍为 +4/−2（只是移动行，不改变增删计数），其余已审文件 numstat 与第二轮一致（`interactions.ts` 15/2、`question-tool.ts` 6/2、`server-interaction.test.ts` 31/2、`TranscriptView.tsx` 47/2、`InboxPage.tsx` 3/2、`styles.css` 6/0），`git status` 无新增文件。
- **修复正确性**：守卫现在位于 `onKeyDown` 首行（`busy/doneEcho` 之后），对 `INPUT/TEXTAREA/BUTTON/A/SELECT` 一律 return，因此焦点在链接/按钮上时 **Enter、Escape、方向键、数字键 `1-9` 都不会到达** `submitCurrent()` / `onLater()` / 选中逻辑；卡片本体（`tabIndex=-1` 的 `div.card.ask`）作为事件目标时仍保留全部快捷键。与 Inbox 的顶层守卫同构。
- **既有行为变化（已逐一核对，均不构成回归）**：
  - 按钮/链接上的 Enter：与第二轮一致，继续走浏览器原生激活（`onClick`）。
  - 自定义 `<input>`：其自身 `onKeyDown` 仍处理 Enter（提交）与 Escape（关闭自定义输入）；卡片处理器现在在顶部即返回。顺带修正了一个既有缺陷——此前输入框的 Escape 关闭自定义输入后会继续冒泡到卡片并触发 `onLater()`，把整个问题卡也隐藏。
  - `<input>` 内方向键不再改变选项选中（此前卡片的方向键分支没有目标过滤）；文本光标移动恢复正常，选项选区不再被输入框内的方向键改动。
  - 焦点在按钮/链接上时 Escape 不再 `onLater()`（原生无动作）。这是“交互元素拥有自己的按键”的一致化结果；`稍后` 按钮仍可点击/回车激活。无 v6 测试依赖旧的 Escape 行为——`browser/acceptance.spec.ts` 与 `browser/walk.spec.ts` 走 classic shell（`harness.url`/`classicUrl`），v6 题卡用例（`v6-html.spec.ts:238`、`browser/question-message.spec.ts`）只用鼠标点选项。
  - 数字快捷键在卡片本体作为事件目标时不受影响，仍按 `1-9` 选择/提交；仅在交互元素聚焦时被跳过，正是本次目标。
- **验证口径**：Main 报告 webapp typecheck、build 与 `npx playwright test browser/question-message.spec.ts` 通过（1/1）。本复核为只读静态核对，未重跑套件；结论由完整 diff、键盘事件路径与既有测试目标推导。
- **第三轮最终判定：passed** —— 首轮 P3 与第二轮残余均已消除；本轮无新增缺陷、无有效回归；无需再改。

## 11. 第四轮复核（P2 input Escape + P3 链接路由，2026-12-05）

- **增量范围（vs HEAD `3fb6df4`）**：`git diff HEAD --stat` 共 9 个文件；产品代码仅 4 个 chat 文件（`ChatScreen.tsx` +1、`InteractionCard.tsx` +8/−3、`QuestionMessage.tsx` 2/2、`TranscriptView.tsx` +7/−7），另加浏览器用例 +51/−1、`validation.md` 与任务记录（`gap-register.md` 仍为用户既有改动，未纳入本次增量）；无 schema/SDK/其他模块改动。
- **P2（input 卡片 Escape）核对**：
  - `InteractionCard.tsx:136-140`：`method === 'input'` 时 Escape 走 `onLater()`，select 的自定义输入仍 `setOther(false)`；卡片顶部守卫（`:65-66`）对 `INPUT` 直接 return，因此不会双触发。主对话卡片所在路径上没有其他常驻 Escape 监听会叠加（`ChatScreen.tsx:308` 只在标题编辑态生效；抽屉/对话框的 Escape 监听仅在各自打开时存在，此时焦点不在卡片）。
  - 为什么这是缺陷：input 方法的输入框只在 `other === true` 时渲染，而该分支没有把 `other` 置 false 的入口；第三轮实现里的 `setOther(false)` 会移除唯一的作答控件，卡片留在页面上但无法继续输入（只能先“稍后”再展开）。`onLater` 复用既有的 “N 个问题已隐藏 / 展开” 入口，语义一致。
  - 浏览器负向控制有效：`browser/question-message.spec.ts:101-133` 聚焦输入框 → Escape → 断言卡片计数 0、隐藏入口可见、点击后输入框恢复；在第三轮代码上卡片不会消失、隐藏入口不存在，两条断言都会失败。
  - 细节：input 自己的 Escape 处理不检查 `busy`（卡片级 Escape 会检查），但只改本地显隐状态，无数据影响；与“稍后”按钮的既有语义一致，不作为缺陷。
- **P3（链接路由）核对**：
  - 透传链：`QuestionMessage.tsx:9-12` → `Markdown onLink`；`InteractionCard.tsx:101`（Chat 卡片）与 `TranscriptView.tsx:35/84/118`（tool activity → group → question detail）完整传递；`ChatScreen.tsx:111` 提供 `openChatLink`（`useMarkdownFileLinks(projectId, projectRoot, null, onNavigate)`），成员抽屉用 `openTaskLink`（`ChatScreen.tsx:511` → `MemberChat.tsx:98`），两个 Chat 转录都有解析器。
  - 解析语义：`files/file-links.ts:12-36` 的 hook 对 relative href 走 `link-target.ts` 的 `classifyRelative` → 项目内路径 → `fileHref` → `/v6/files?project=...&path=...`；external 新标签打开、outside toast、anchor 交回默认行为。
  - 浏览器回归的判别力：没有 `onLink` 时 `<a href="docs/merge.md">` 会按文档相对 URL 解析为 `/docs/merge.md`，不会命中 `/v6/files`；因此 `toHaveURL(/\/v6\/files/)` 能真实区分“已拦截”与“整页跳走”。点击后重新 goto 并再次看到卡片，也覆盖了状态未丢。
  - Inbox 未接 `onLink`（`InboxPage.tsx:467` 只传 text/className），与 Main 的边界声明一致；`validation.md` 边界已写明“Inbox 普通 question 的链接仍按浏览器默认行为（Chat 卡片与历史详情已接入 openChatLink）”，与代码一致。
  - 回归面：`onLink` 只被 `QuestionToolDetail` 消费，非 question 工具详情不受影响；`TranscriptView` 的两个调用点（ChatScreen、MemberChat）都已提供解析器；`QuestionMessage` 的 `onLink` 可选，Inbox/单测调用不传也保持原行为。
  - **边界（非阻断，未覆盖）**：Chat 卡片统一用无 task 的 `openChatLink`；若成员提问的说明里是 worktree 相对路径，打开 `/v6/files` 时会按主检出解析（`fileHref` 不带 `task`，`FilesPage` 的 `currentWorktree` 为 null）。本轮浏览器回归只覆盖 Chief 自身提问；该场景与 Inbox 边界同属未覆盖，建议在 validation 边界登记，不影响本轮结论。
- **文档**：`ui-design.md` 的模块清单与“交互问题”行、`validation.md` 的实现/验证/边界段与代码一致。**P3（非阻断，文档）**：任务记录仍写“Review 三轮”而本轮已是第四轮——`implementation.md:45`、`settlement.md:36`、`validation.md:679` 建议在收口时改为四轮并补记 input Escape 与链接路由两项修复（`validation.md:357` 的“三轮”属于另一个历史任务，不要改）。
- **验证口径**：Main 报告 webapp typecheck、build 与 `browser/question-message.spec.ts` **2/2** 通过；本复核为只读静态核对，未重跑套件。
- **第四轮最终判定：passed** —— P2/P3 均按声明落地，P2 有可失败的浏览器负向控制，P3 的透传/解析/边界与文档一致；无新增有效回归。唯一遗留是非阻断的任务记录轮次文案。

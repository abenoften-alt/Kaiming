# Independent Test：question select/input message 透传与可读展示

- 日期：2026-12-05
- 基线：`342b54d` + 当前未提交工作树
- 验证档：`focused`
- 结论：**passed**
- 环境：macOS 26.5.1 / arm64；Node `v24.8.0`；npm `11.6.0`；Playwright `1.64.0`；Chromium（Playwright Desktop Chrome）

## 1. 真实服务端路径

命令：

```text
cd kaiming
npx vitest run test/server-interaction.test.ts
```

结果：`1 passed (1)`，`12 tests passed (12)`，耗时约 3.4s（测试本体 884ms）。

覆盖并断言了：

- select：真实 stub 模型触发 `question(select, message=<多行 Markdown>)` 后，`state.db.interactions.message` 与原文逐字一致，`options` 为 `["加入","暂不加入"]`，且 `state=pending`。
- input：同样触发 `question(input, message=..., placeholder=...)`，持久化行有完整 `message` 与 `placeholder`。
- confirm 既有行为（第二参数语义、不可覆盖答案、过期 revision、停止/清理）均未回归。
- 回答后 `interaction.respond` 写入 `response`，run 完成，模型继续执行。

独立查看持久化行（不是只信开发记录）：复制同一测试到临时文件，仅加 `console.log` 读取真实 `Store.getInteraction()` 返回值，再删除临时文件。实际输出：

```text
PROBE_SELECT_ROW {"method":"select","state":"pending",
 "message":"选择合并口径。\n\n- 方案 A：逐分支合并\n- 方案 B：队列合并\n\n推荐 A。",
 "options":"[\"加入\",\"暂不加入\"]"}

PROBE_INPUT_ROW {"method":"input","state":"pending",
 "message":"请补充目标分支和验收边界。",
 "placeholder":"目标分支"}
```

临时文件运行结果：`2 passed | 10 skipped (12)`。行内 `message` 确实是完整多行原文，不是 `null` 或截断值。

## 2. 真实浏览器路径

命令：

```text
cd kaiming
npm run build
npx playwright test browser/question-message.spec.ts
```

结果：

- `npm run build`：Vite 生产构建成功，`✓ 278 modules transformed`，`✓ built in 1.63s`；仅有既存的 >500kB chunk 警告。
- `npx playwright test browser/question-message.spec.ts`：`1 passed (5.8s)`，1 worker，无 retry。

该真实 Chromium 用例确认：

- Chat 卡片出现并显示标题、Markdown 说明（`推荐 A`、方案 A/B 文本）与选项。
- 说明区 `overflow-y` 为 `auto`，`max-height` 受限。
- Inbox 的 question 卡片同样显示说明与 `question-message`。
- 点击选项后卡片消失，回答成功。
- 展开 tool activity 与 question 详情后，仍能看到当时的说明、选项和工具结果。

另外做了独立浏览器探针（临时 spec，已删除），使用 80 行级长 Markdown，补充验证“40vh 滚动”不是仅“样式非 none”：

```text
PROBE_CHAT_MESSAGE_STYLE  {"overflowY":"auto","maxHeight":"288px","clientHeight":288,
 "scrollHeight":1453,"viewportHeight":720,"strong":1,"listItems":60,"link":"#plan-detail"}
PROBE_INBOX_MESSAGE_STYLE {"overflowY":"auto","maxHeight":"288px","clientHeight":288,
 "scrollHeight":1351,"viewportHeight":720,"strong":1,"listItems":60,"link":"#plan-detail"}
```

- `288 / 720 = 40%`，即 `max-height: 40vh` 在真实布局中生效。
- Chat 与 Inbox 均出现 `scrollHeight > clientHeight`，说明长内容确实在容器内滚动，而不是撑破输入区。
- 卡片内 Markdown 渲染出 `<strong>` 和 60 个 `<li>`。
- 探针同时把焦点放到说明中的链接后按 Enter，卡片仍保持可见、选项仍可点击，没有触发提交（键守卫生效）。
- 回答后展开 question 工具详情，`answer=` 结果文本和 60 条说明文本均可见；选项文本存在。

临时浏览器探针结果：`1 passed`。探针已删除。

## 3. Prompt 检查

命令：

```text
cd kaiming
npm run check:prompts
```

结果：`15/15 prompt-language checks passed`。

源码核对：

- `docs/technicalnew/prompts/base.md:23` 明确要求 select/input 的 `message` 必须 self-contained，说明决策、影响、取舍和推荐选项，不能依赖用户看不到的 assistant 正文。
- `docs/technicalnew/prompts/chief.md:140` 明确要求先在主对话给出比较、取舍和推荐，再用简洁、自包含的 `question.message` 提问。

`check:prompts` 是结构性/语言检查，不证明运行时模型一定遵循；本项只确认约束确实在注入提示词中并通过现有检查器。

## 4. 负向控制

方式：复制 `test/server-interaction.test.ts` 到临时文件，只把 select 用例的期望 `message` 改成故意错误的值（并打印真实行），运行该用例，随后删除临时文件。

实际失败：

```text
AssertionError: expected { interactionId: 'q-4ad4e9ac', …(16) } to match object
- Expected
-   "message": "NEGATIVE CONTROL: the old buggy implementation would persist null here"
+ Received
+   "message": "选择合并口径。\n\n- 方案 A：逐分支合并\n- 方案 B：队列合并\n\n推荐 A。"
```

- 失败原因是**目标字段 `message` 的值不匹配**，不是编译错误、路径错误、超时或无关断言。
- 真实行同时打印为完整正确 message，说明断言确实读取持久化行，且该断言对“message 丢失/写成 null”的旧缺陷敏感。
- 这是按构造制造的负向失败，只用来证明检查器不是恒真；**不把它当作产品缺陷或通过证据**。产品通过依据仍是上面的正向 12/12 与浏览器 1/1。

## 5. 相关回归

命令：

```text
cd kaiming
npm --prefix webapp test -- test/v6-question-message.test.tsx test/v6-chat-live.test.tsx test/v6-transcript.test.ts
```

结果：`3 files passed`，`13 tests passed (13)`。

## 6. 范围与未覆盖

- 未跑全量服务端或全量 webapp 套件；按 `focused` 档只跑本任务路径与直接相关回归。
- 浏览器验证使用同仓库的真实 server + 真实 Chromium，但模型是脚本化 stub；未验证真实外部模型生成的长 Markdown。
- 未在 Linux 或其他浏览器复跑。
- 未验证历史 `interactions.message = NULL` 的回填（计划明确不做）。
- prompt 检查只验证文本/结构；未验证模型运行时行为。
- 独立浏览器探针观察到 Chat 页面 DOM 中存在两个 `question-message` 节点：卡片内那个是实际 40vh 滚动节点（288px）；另一个为 0 clientHeight、位于卡片外，未影响卡片可读性，本次未进一步定位其来源（推测为收起态 transcript 相关节点）。
- 未修改产品源码、已有测试或文档；临时服务端探针与浏览器探针均已删除。`git status` 仍只包含任务原有改动。

## 7. 第二轮独立验证（P2 input Escape + P3 链接路由落地后）

- 触发：首轮之后新增 P2/P3 修复，Review 第四轮为 `passed`；对当前工作树重跑 focused 验收。环境同首轮（macOS 26.5.1/arm64，Node `v24.8.0`，Playwright `1.64.0`，Chromium）。

### 7.1 命令与计数

```text
cd kaiming
npm run build
# Vite 生产构建成功：278 modules transformed，built in 6.49s（仅既存 >500kB chunk 警告）

npx playwright test browser/question-message.spec.ts
# 2 passed (5.6s)，1 worker，无 retry
#   ✓ a long question message is readable before and after the answer
#   ✓ Escape in an input question defers the card instead of hiding its only input

npx vitest run test/server-interaction.test.ts
# 1 passed (1)；12 tests passed (12)

npm --prefix webapp test -- test/v6-question-message.test.tsx test/v6-chat-live.test.tsx test/v6-transcript.test.ts
# 3 files passed；13 tests passed (13)
```

浏览器用例新增的 link 断言已实际点击 `方案说明` 并命中 `/v6/files`；input 用例已实际聚焦 input、按 Escape、断言卡片消失与隐藏入口出现、点击隐藏入口后 input 恢复。

### 7.2 独立探针（临时 spec，已删除）

为避免只复述测试名称，另写临时浏览器探针读取实际状态：

```text
PROBE_INPUT_ESCAPE {"cardCount":0,"hiddenCount":1,
 "hiddenText":"1 个问题需要你回答，工作暂停在这里。 展开",
 "url":"http://127.0.0.1:51033/v6?project=..."}
PROBE_INPUT_REOPEN_ANSWERED {"cardCountAfterAnswer":0}
PROBE_LINK_ROUTE {"pathname":"/v6/files","file":"docs/merge.md","project":"p-86730fcf460b"}
PROBE_LINK_DID_NOT_ANSWER {"cardVisibleAfterReturn":true}
```

- input Escape 后卡片确实移除（count 0），出现唯一“展开”入口；点击后 input 恢复，可输入 `main` 并按 Enter 完成回答。
- question 链接实际路由到 `/v6/files`，查询参数 `path=docs/merge.md` 与 project 正确；重新打开 Chat 卡片仍在，说明链接点击没有误提交答案。

### 7.3 新 P2 路径的负向控制说明

- 第三轮实现中，input 方法的输入框自己处理 Escape 时执行 `setOther(false)`。因为 input 方法的唯一输入控件只在 `other === true` 时渲染，且该分支没有把 `other` 重新置 true 的入口，结果会是：**卡片仍留在页面上（cardCount 1），但唯一输入框消失，也无“展开”入口可恢复**。
- 当前实现的 Escape 对 `method === 'input'` 调用 `onLater()`，卡片隐藏（count 0），Chat 出现“N 个问题需要你回答 / 展开”按钮；点击后 `questionsHidden` 复位，input 重新渲染。
- 因此新用例中的两条断言是可失败的判别器，而不是恒真：
  1. Escape 后 `card` 计数为 0（旧行为为 1）；
  2. 隐藏入口可见，点击后 input 可见（旧行为没有隐藏入口，且 input 保持消失）。
- 说明：未实际检出并运行第三轮旧代码（不允许改产品源）；该负向判断来自 `git diff 3fb6df4` 的静态对照和交互状态推导，**不宣称观察到旧代码的红色运行**。
- 旧行为若只做“卡片消失”而没有展开入口，也会使第 2 条断言失败；两条一起才能区分“真正可恢复的稍后处理”。

### 7.4 新 P3 链接路由的负向控制说明

- 无 `onLink` 时，Markdown `<a href="docs/merge.md">` 按浏览器文档相对 URL 解析为 `/docs/merge.md`，不会命中 `/v6/files`；当前接线后实际 URL 为 `/v6/files?project=...&path=docs/merge.md`。
- 所以浏览器用例的 `toHaveURL(/\/v6\/files/)` 与探针的 `pathname=="/v6/files"`、`path=="docs/merge.md"` 能真实区分“被 Chat 链接解析器接管”和“整页跳走”。

### 7.5 未覆盖

- 未跑全量套件；仍为 `focused`。
- Inbox 普通 question 的链接未接 `onLink`，仍按浏览器默认行为；本轮浏览器路径只覆盖 Chat 卡片。
- 成员提问若使用 worktree 相对路径，Chat 卡片统一用无 task 的 `openChatLink`，按主检出解析；本轮未覆盖。
- 未在 Linux/其他浏览器、真实外部模型输出上复跑。

## 8. 最终判定（第二轮）

**passed** —— 当前工作树上 build 成功；浏览器 focused 验收 **2/2** 通过，并独立确认 input Escape 的隐藏 → 展开 → 恢复输入 → 回答链路，以及 question 链接路由到 `/v6/files` 且不误答复；服务端 **12/12**、webapp 相关回归 **13/13** 通过。新增 P2/P3 判别器具有明确的旧行为失败路径；首轮的 message 透传、40vh 滚动、Inbox、tool detail 与 prompt 证据继续有效。未发现新增阻断问题。

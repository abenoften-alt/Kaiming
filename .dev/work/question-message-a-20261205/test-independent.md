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

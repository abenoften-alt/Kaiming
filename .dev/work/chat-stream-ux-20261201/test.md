# Chat 流体验修正（v6）独立测试报告（最终轮）

- Task: `chat-stream-ux-20261201`
- 测试者: `ChatUXTest`（独立于实现）
- 日期: 2026-12-01 10:26
- 仓库: `/Users/huyaohua/huyh/work/aigrouptool`，`kaiming` 子目录
- 基线: `52139b1` + 最终修复轮工作区
- 环境: macOS arm64，Node `v24.8.0`，Playwright `1.64.0`
- 范围: 只读检查实现与测试；只写本报告。未修改生产代码、测试、文档、plan/implementation。

## 1. 命令与精确结果（最终轮重跑）

### 1.1 类型检查

```text
$ cd kaiming && npx tsc --noEmit -p webapp/tsconfig.json
EXIT=0
```

无诊断输出，退出码 0。

### 1.2 Webapp 单元/组件测试

```text
$ cd kaiming && npm --prefix webapp test -- --run
...
 ✓ test/v6-chat-live.test.tsx (7 tests) 36ms
 ✓ test/v6-transcript.test.ts (5 tests) 7ms
...
 Test Files  24 passed (24)
      Tests  161 passed (161)
   Start at  10:24:31
   Duration  1.83s
EXIT=0
```

24 个文件、161 个用例全部通过。相比上一轮新增 1 个用例（adopt/recover Task 事件），pausing/cancel-pending 断言已加强。

### 1.3 生产构建

```text
$ cd kaiming && npm --prefix webapp run build
> vite build
vite v7.3.7 building client environment for production...
✓ 264 modules transformed.
../web-static/index.html                   0.54 kB │ gzip:   0.32 kB
../web-static/assets/index-glLg67zD.css  116.16 kB │ gzip:  20.90 kB
../web-static/assets/index-DTW1C6lH.js   971.92 kB │ gzip: 298.78 kB
(!) Some chunks are larger than 500 kB after minification. ...
✓ built in 1.20s
EXIT=0
```

构建成功；只有 Vite 的 chunk 体积提示，无错误。

### 1.4 v6 浏览器验收

```text
$ cd kaiming && npx playwright test browser/v6-html.spec.ts --reporter=line
Running 11 tests using 1 worker
...
[10/11] [chromium] › browser/v6-html.spec.ts:229:1 › v6 keeps the running Task in the strip and the conversation
woke the chief for settled step of t-0219867a7229 (notice-step-t-0219867a7229-c9bc0ea5e899)
[11/11] [chromium] › browser/v6-html.spec.ts:295:1 › v6 keeps a finished Task as a terminal card and ledger record
  11 passed (49.4s)
EXIT=0
```

11/11 通过；`test-results/.last-run.json` 为 `{"status":"passed","failedTests":[]}`。

## 2. 最终修复轮验收

### 2.1 取消请求进行中的 strip（上一轮 blocker）

已修复：

- `TaskStripProps.pending` 现在为 `'pause' | 'resume' | 'cancel' | null`（`TaskStrip.tsx:11-19`）。
- `ChatScreen.tsx:359` 直接传 `pending={controlBusy}`，`controlBusy === 'cancel'` 不再丢失。
- `TaskStrip.tsx:36`：`pending === 'cancel'` → “取消中”。
- `TaskStrip.tsx:76`：`pending === 'cancel' || task.status === 'cancelling'` 时不渲染暂停/继续按钮；取消进行中 strip 没有任何可改变生命周期的控件。
- 账本侧取消按钮在 `controlBusy !== null` 时禁用（`TaskLedger.tsx:105`），现在 strip 与账本一致。

单元 `v6-chat-live.test.tsx:139-144` 直接渲染 `pending="cancel"` 的 strip，断言包含“取消中”、不含 `v6-task-pause`、不含“主管正在推进”。旧实现会显示“1 名成员运行中”并保留暂停按钮，因此该用例会在旧实现上失败，是有效负向控制。

结论：取消请求落地前，用户不再有路径在 strip 上发第二个 `pause`；上一轮竞态关闭。

### 2.2 pausing/cancelling/waiting

- `TaskStrip.tsx:35-41`：`pausing` → “暂停中”，`cancelling` → “取消中”，`waiting` → `pendingQuestions > 0 ? “等你回答” : “等待中”`，`paused` 仍用 `taskStatusLabel`。
- `TaskStrip.tsx:76-83`：`pausing` 的暂停按钮禁用并显示“暂停中”；`paused` 显示“继续”；`cancelling`/cancel-pending 不显示控件。
- `TaskLive.tsx:34-40`：`waiting`/`paused`/`pausing`/`cancelling` 分别显示“等待中/已暂停/暂停中/取消中”。
- 单元 `v6-chat-live.test.tsx:124-148`：
  - pausing 含“暂停中”，且不含“主管正在推进”“1 名成员运行中”；这现在能捕获旧的 running 标签。
  - cancelling 含“取消中”，不含 `v6-task-pause`/`v6-task-resume`。
  - cancel-pending 含“取消中”，不含 `v6-task-pause`。
  - TaskLive cancelling 含“取消中”。

### 2.3 当前步骤与 latest verdict

- `task-view.ts:23-33` 的 `flowMembersOf` 把每个成员最新报告 verdict 传给 `flowOf`。
- `task-flow.ts:151-162` 的 `currentStepIndex` 优先取 `groups` 中 `phase === task.phase` 的最后一组。
- 单元 `v6-chat-live.test.tsx:90-122`：
  - review 成员 `lastInputStatus=completed` 但最新 review verdict=failed，strip 必须出现 `data-phase="review" data-state="block"`，不能是 `done`。
  - `pendingQuestions=1` 时 review 必须是 `data-state="decide"`，develop 不能是 decide。
  - TaskLive 显示“审核 Chat 流”“未通过”“1 个问题等你回答”。

该用例在旧的“任意 completed 即 done / 第一个未完成即当前”实现上会失败。

### 2.4 减少动效

- `styles.css:343-348` 的 `prefers-reduced-motion` 规则匹配新类名 `.v6 .task-strip .v6-phase.cur .v6-phase-dot`，与动画规则同特异性且位于其后。
- 浏览器 `v6-html.spec.ts:266-269` 实际执行 `emulateMedia({ reducedMotion: 'reduce' })`，断言当前阶段点和运行指示圆点的 `animation-name` 为 `none`，再切回 `no-preference`。11/11 通过。

### 2.5 类名隔离

- `TaskStrip` 使用 `v6-phases`、`v6-phase`、`v6-phase-dot`、`v6-phase-name`、`v6-phase-round`、`v6-prog`、`v6-prog-bar`、`v6-prog-n`。
- `TaskLive` 成员行使用 `v6-member-role`、`v6-member-label`、`v6-member-note`。
- CSS 规则 scope 到 `.v6 .task-strip` / `.v6 .v6-member-*`；旧的 `.phases`/`.p`/`.dot`/`.prog`/`.note` 不再被 v6 Task 条/TaskLive 使用。
- 浏览器选择器同步为 `.v6-phase.cur`、`.v6-phase-dot` 并通过。

### 2.6 Task 事件

- `transcript.ts:184-190` 的 `isTaskEventCall` 包含 `create/dispatch/update/continue/control/end/adopt/recover`；`op=get` 仍排除。
- `transcript.ts:321-363` 为 `control/end/adopt/recover/continue` 生成 `Task 控制`/`Task 结束`/`Task 接管`/`Task 恢复`/`Task 继续` 事件行。
- 单元 `v6-transcript.test.ts:79-96`：`op=end` → `Task 结束`，summary 为“已完成”；`op=control, command=cancel` → `Task 控制`，summary 为“取消”；`lastTaskId` 返回 `t-9`。
- 单元 `v6-transcript.test.ts:98-113`：`adopt` → `Task 接管`；`recover` → `Task 恢复`，summary 为“结果：resolved”。
- 原 `op=get` 非事件用例仍在 `:68-77` 并通过。

### 2.7 运行中/终态验收（浏览器实测）

运行中（`v6-html.spec.ts:229-293`）：

- `v6-task-strip` 可见，`develop` 为 `.v6-phase.cur`，当前点 `animation-name=v6-breathe`（`:263-264`）。
- `v6-chief-working` 可见（`:265`）。
- `v6-task-live` 可见，当前成员行含“开发”“运行中”，`.state-live` 为 `v6-breathe`（`:277-279`）。
- 点击 Task 号打开账本，状态“进行中”（`:281-283`）。
- `v6-task-ended` 数量为 0（`:284`）。
- 390px 下 `scrollWidth <= clientWidth`（`:288-289`）。

终态（`v6-html.spec.ts:295-384`）：

- `v6-task-strip` 数量为 0（`:370`）。
- `v6-task-live` 内 `v6-task-ended` 可见，含“Task 已完成”“右侧账本保留为记录”“审核通过”（`:369-373`）。
- 账本状态“已完成”，账本内 `v6-task-ended` 含“账本保留为记录”（`:378-379`）。
- fixture 仍是历史失败后通过：review/test 先 `failed` 再 `passed`（`:341-344`）；截图同时显示“审核通过 · 测试通过”。

### 2.8 思考块

- `ThinkingBlock` live：`details.think.live`，summary 为呼吸符号 + “思考中” + 最后 50 字预览；完成：`details.think`，summary 为“✻ 思考 · N 字”，默认折叠。
- 单元 `v6-chat-live.test.tsx:50-60`：live 含 `class="think live"`、“思考中”、预览；完成含“思考 · 5 字”、不含 `think live`、不含旧类 `thinking-row`。
- 构建 CSS 中 `thinking-row` 出现次数为 0；`.think` 无边框/底色，`min-height: 24px`，`line-height: 1.5`（12.5px 字号 → 18.75px），按 CSS 推断折叠行高 ≤ 26px；没有浏览器像素测量。

## 3. 负向控制确认

1. **空闲运行指示必须消失**：`v6-chat-live.test.tsx:63`，`WorkingLine busy="idle"` 不含 `v6-chief-working`；浏览器流式用例 `:88` 也在结束后断言数量为 0。强控制。
2. **终态 TaskStrip 必须消失**：`v6-chat-live.test.tsx:84-87` 的 completed strip 不含 `v6-task-strip`；浏览器 `:370` 再断言。强控制。
3. **历史失败后通过取最后一轮**：`v6-chat-live.test.tsx:172-189` 的 results 为 failed→passed，断言“审核通过”“测试通过”；旧逻辑会失败。强控制。
4. **`task(op=get)` 不是业务事件**：`v6-transcript.test.ts:68-77`，无 `task-event`、首行是 `tool-activity`、`lastTaskId` 为 null。强控制。
5. **flow/verdict 控制**：`v6-chat-live.test.tsx:90-122`，旧实现会把 failed review 画成 done、把 develop 画成当前；新用例会失败。强控制。
6. **pausing/cancelling/cancel-pending 控制**：`v6-chat-live.test.tsx:124-148`。pausing 现在明确拒绝“1 名成员运行中”，能捕获旧标签；cancelling 和 cancel-pending 都断言“取消中”且无暂停/继续，旧实现会失败。强控制。
7. **end/control/adopt/recover 事件控制**：`v6-transcript.test.ts:79-113`。旧实现这些 op 会落入 tool-activity，事件数为 0；新用例会失败。强控制。
8. **思考块旧卡片类名**：`v6-chat-live.test.tsx:55,59` 断言不含 `thinking-row`；构建 CSS grep 为 0。强控制。

## 4. 截图证据

| 文件 | 尺寸 | 内容 |
|---|---|---|
| `kaiming/test-results/v6-html-v6-keeps-the-runni-5a71b--strip-and-the-conversation-chromium/v6-chat-live.png` | 1440×900 | 运行中 Task 条（开发/审核/测试/结算、0/1、1 名成员运行中）、TaskLive 成员行、运行指示、右侧账本；无终态标记；账本 Plan 条件为绿 |
| `kaiming/test-results/v6-html-v6-keeps-the-runni-5a71b--strip-and-the-conversation-chromium/v6-chat-live-390.png` | 390×844 | 无横向滚动；桌面三栏被压缩，非移动端重排 |
| `kaiming/test-results/v6-html-v6-keeps-a-finishe-bad6d-inal-card-and-ledger-record-chromium/v6-chat-terminal.png` | 1280×720 | Task 条消失；终态卡“Task 已完成 / 右侧账本保留为记录 / 审核通过 · 测试通过”；账本“已完成 + Task 已结束 · 账本保留为记录” |

终态截图里账本的 `Plan 有验收与范围` 仍显示红色“文件已变化”，原因是终态用例的 `task.get` 路由 mock 没有返回 `plan` 字段；这是 fixture 限制，不影响本 ticket 的终态状态、保留说明和审核/测试结论。活动截图的 Plan 条件是绿的，说明真实 plan 路径正常。

## 5. 覆盖缺口（非阻塞）

1. **没有浏览器级 pausing/cancelling/cancel-pending 控制流**：只有静态渲染用例；点击取消后的状态读回没有端到端覆盖。本轮 blocker 由单元负向控制和代码路径验证。
2. **没有 TaskLive pausing/waiting 断言**：代码已处理，但没有用例。
3. **没有 waiting 状态用例**：`等待中/等你回答` 只有代码。
4. **刷新后保留未测**：plan 验收写“刷新后仍在”，但没有 reload 后检查运行中/终态 Task。
5. **终态变体只测 completed**：`cancelled` / `failed` 的 TaskLive 文案与账本表现没有用例。
6. **浏览器终态断言只覆盖“审核通过”**：`测试通过` 由单元用例和截图覆盖，浏览器断言未单独检查。
7. **思考块高度没有浏览器测量**：仅 CSS 推断 ≤26px。
8. **390 不是移动端重排**：只验证无横向溢出；plan 已明确将移动端重排列为后续工作。
9. **reduced motion 只断言当前阶段点和运行圆点**：caret/state-live 的规则在 CSS 中，但浏览器未单独断言。
10. **`control()` 没有并发 guard**：本轮通过 UI 隐藏/禁用控件关闭了用户路径；如果未来新增其他 control 入口，仍建议加 `controlBusy !== null` 的并发保护。

## 6. 结论

**passed**

最终轮四条指定命令全部通过：typecheck 0 错误、24 文件/161 单元用例通过、生产构建成功（1.20s）、11/11 浏览器验收通过（49.4s）。

上一轮 blocker（取消请求进行中 strip 仍可暂停）已关闭：`TaskStripProps.pending` 包含 `cancel`，`ChatScreen` 直接传 `controlBusy`；cancel-pending 时 strip 显示“取消中”且没有暂停/继续按钮。pausing 单元断言已加强到拒绝“1 名成员运行中”，并新增 cancel-pending 负向控制；这些用例在旧实现上会失败。pausing/cancelling/waiting 文案、latest verdict 进入 flow、`currentStepIndex` 以 `task.phase` 为准、reduced-motion、类名隔离、control/end/adopt/recover 事件化均已验证。剩余项只是覆盖缺口，不构成当前验收失败。

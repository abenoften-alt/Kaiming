# v6 导航与成员会话 test

- Task: `v6-nav-member-chat-20261201`
- 被测代码：`kaiming/webapp/src/v6/{shell,chat,styles.css}` 当前工作树（含 `MemberChat.tsx` 新增）
- 验证 profile：focused（v6 本地 UI，不改服务端）
- 结论：**passed**

## 命令与结果（最终代码）

验证过程中 Main 先后合入两组修正：11:08 后是 MemberChat 依赖修正（stream effect `[rpc, projectId, sessionId]`、滚动跟随 `[slot.items, slot.busy]`）；11:29 前又合入 P2/P3（成员抽屉的 label/phase/expectedKind/耗时改为从实时 `task.members` 派生、归档行补 `aria-current`、chat→chat 用例改点一个稳定的未选中行并断言选中变化）。以下四项均在最后一版代码上重跑；构建产物 JS hash 依次为 `index-DA0jf63Z.js` → `index-D06cHw7_.js` → `index-BxFtbQqn.js`，确认最终验证命中最后一版。

### 1. 类型检查

```text
$ cd kaiming && npx tsc --noEmit -p webapp/tsconfig.json
EXIT=0
```

### 2. webapp 单测

```text
$ npm --prefix webapp test -- --run
 ✓ test/v6-chat-live.test.tsx (7 tests) 98ms
...
 Test Files  24 passed (24)
      Tests  161 passed (161)
   Start at  11:29:00
   Duration  3.77s
PIPE_EXIT=0
```

### 3. 构建

```text
$ npm --prefix webapp run build
vite v7.3.7 building client environment for production...
✓ 265 modules transformed.
../web-static/index.html                   0.54 kB │ gzip:   0.32 kB
../web-static/assets/index-CLWaVJt0.css  117.57 kB │ gzip:  21.12 kB
../web-static/assets/index-BxFtbQqn.js   975.89 kB │ gzip: 299.75 kB
✓ built in 1.61s
PIPE_EXIT=0
```

构建产物 JS hash 由 `index-DA0jf63Z.js`（首版）→ `index-D06cHw7_.js`（依赖修正后）→ `index-BxFtbQqn.js`（P2/P3 后）变化，确认最后一轮浏览器验证跑在最终代码上。

### 4. v6 浏览器套件

```text
$ npx playwright test browser/v6-html.spec.ts --reporter=line
Running 12 tests using 1 worker
[1/12] ... v6 renders every page from the real project
...
[10/12] ... v6 keeps the running Task in the strip and the conversation
[11/12] ... v6 keeps a finished Task as a terminal card and ledger record
[12/12] ... v6 session rows return to chat and mark the active project/menu
  12 passed (53.0s)
PIPE_EXIT=0
```

首轮为 `12 passed (51.1s)`；依赖修正后为 `12 passed (49.6s)`；P2/P3 修正后最终为 `12 passed (53.0s)`，两次修正后均完整重跑 12 项，截图由最后一次完整套件直接生成。

### 5. 独立负向/对照用例（临时 spec，已删除）

```text
$ npx playwright test browser/zz-independent-verify.spec.ts --reporter=line
Running 3 tests using 1 worker
[1/3] independent: session click navigates from files and workspace
[2/3] independent: keyboard focus ring is the run-colour 2px ring
[3/3] independent: terminal member drawer is read-only and leaves Task state alone
  3 passed (7.4s)
PIPE_EXIT=0
```

该 spec 只用于独立核对，运行后已删除，仓库未保留任何临时测试文件。独立用例跑在依赖修正后的版本上（P2/P3 之前）；P2/P3 只改动抽屉成员信息派生、归档行 `aria-current` 和 chat→chat 用例，不改变只读抽屉的输入面/关闭行为，故其结论沿用并在此注明。

## 验收对照

### 导航与激活（现有 browser 用例通过）

- 项目页 → 点击左栏会话行后：URL 匹配 `/v6?project=` 且 `v6-chat` 可见（不等于旧的“只改 state”）。
- 「项目」链接在点击会话前即 `.on` 且 `aria-current="page"`。
- 回到对话后：「对话」链接 `.on` + `aria-current="page"`；当前会话行 `.on` + `aria-current="true"`；`.project-tab.on` + `aria-current="page"`。
- 新建会话后，用例先找出一个未选中的会话行（`nodes.findIndex(node => !node.classList.contains('on'))`）再点击：该行 `.on` + `aria-current="true"`，chat 保持可见（chat→chat 选择，且断言旧选中行之外的行发生变化）。
- 键盘 `Tab`/`Shift+Tab` 后项目链接 `outline-style: solid`。
- 独立用例追加：键盘聚焦「对话」链接、会话行、顶部 project tab 时 outline 均为 `2px` / `rgb(31, 95, 209)`（即 `--run: #1f5fd1`）；鼠标点击后 outline 为 `none`，说明焦点环只在键盘可见。
- 独立用例覆盖跨页：`/v6/files` 点击会话 → `/v6` + chat（点击前「文件」链接 `.on`）；`/v6/workspace` 点击会话 → `/v6` + chat。

### 成员只读会话（现有 browser 用例 + 独立用例）

- 点击 TaskLive 的 `v6-task-member-row` → `v6-member-chat` 可见；含「只读」和成员 delegation「实现 Chat 流体验」；关闭后元素数量为 0。
- 账本 `.member-open` 点击同样打开抽屉，关闭后消失。
- 独立用例（终态 fixture）：抽屉内 `input, textarea, [contenteditable="true"]` 计数为 0；抽屉内按钮只有「关闭成员会话」1 个（无发送/停止）。
- 独立用例：关闭抽屉后主管 transcript 的 `innerText`、`v6-task-status` 文本、`.ledger-member` 行数与打开前完全一致（Task 转录/账本未被改动）。

### 负向 / 旧行为对照

| 旧行为风险 | 新证据 |
| --- | --- |
| 点击会话只 `selectSession`，URL 不变 | 断言 URL `/v6?project=` + `v6-chat` 可见；项目页、文件页、工作区页三条路径均验证 |
| 只有「对话」菜单有 `.on` | 项目/文件按 `active` 加 `.on` + `aria-current`；用例断言项目（点击前）与文件（点击前） |
| 无 `:focus-visible` 自定义焦点 | 键盘聚焦为 2px solid `rgb(31, 95, 209)`；鼠标点击 outline 为 none |
| v6 没有成员会话抽屉 | 抽屉存在、只读、显示 delegation 与「成员运行中」；无任何输入控件 |
| 账本「报告」按钮可能被成员行点击区域吞掉 | `.member-open` 与「报告」是兄弟按钮；`elementFromPoint`(报告按钮中心) 命中报告按钮；点击后切到「报告」tab 且成员抽屉不出现 |

## 截图（最终代码）

- 导航/激活/焦点：`kaiming/test-results/v6-html-v6-session-rows-re-479d3-ark-the-active-project-menu-chromium/v6-navigation-active.png`
  - 项目页；左栏「项目」浅色底 + 左侧 run 色竖条；顶部 project tab 有 run 色 2px 底边；会话行可见。
- 成员只读会话：`kaiming/test-results/v6-html-v6-keeps-the-runni-5a71b--strip-and-the-conversation-chromium/v6-member-chat.png`
  - 右侧抽屉：`developer` / `开发 · implementation · s-…`；header 右侧显示实时执行耗时（本次截图 `3s`，P2/P3 后由实时 `task.members` 派生）；正文 delegation 全文（含 Goal「实现 Chat 流体验」）；底部「成员运行中」与「只读 · 成员会话」。

## 覆盖边界与缺口

- **归档行 `aria-current` 未单测断言**：P2/P3 已给归档会话行补上与 live 行相同的 `aria-current` 条件，归档/恢复用例通过，但没有用例直接断言归档行的该属性。
- **未验证多项目双 tab 视觉切换**：harness 只种一个项目；active 底边/aria-current 仅由单 tab 用例覆盖。
- **工作区页 footer 菜单 active 未断言**：只验证了从工作区页点会话能跳回 `/v6`；`rail-footer a.on` 的 active 视觉没有用例断言。
- **成员抽屉真实长历史与断线重连**：运行中截图覆盖了流式内容与「成员运行中」；断线文案（`重连中`）与长历史滚动没有独立用例（终态 fixture 走的是空历史/无消息路径）。
- **账本报告内容**：只验证「报告」按钮可点击、命中不被吞、tab 切换；未断言 `result.get` 返回的具体报告正文。
- **390px 抽屉布局**：现有 12 项里只覆盖页面无横向溢出；未单独断言成员抽屉在 390 下的宽度/无溢出。
- **服务端**：未跑服务端全量套件（focused profile，且本次无服务端改动）。

## 结论

**passed**：四项指定命令在最终 P2/P3 代码上全部通过（完整 v6 浏览器套件 12/12，53.0s）；导航、激活/焦点、成员只读会话的关键断言与负向对照均有可复现证据，归档行与成员实时耗时等新修正在最终构建中生效；上述缺口不影响本 Task 的 focused 验收。

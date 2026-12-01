# v6 导航与成员会话 implementation

- Task: `v6-nav-member-chat-20261201`
- Plan: `.dev/work/v6-nav-member-chat-20261201/plan.md`
- Verification profile: `focused`（v6 本地导航/成员抽屉，不改服务端）

## 改了什么

### 1. 会话点击
- `ProjectRail` 新增 `openSession`：先 `workspace.selectSession(id)`，再 `onNavigate(/v6?project=...)`。
- 运行中/其他/归档会话行、新建会话、分支后都走同一入口；从项目页、文件页、工作区页点击会话都会回到对话。
- 当前会话行保留 `.ss.on` + `aria-current=true`。

### 2. 菜单激活与焦点
- 左栏 `等你决定/对话/项目/文件` 全部根据 `active` 加 `.ri.on` 与 `aria-current=page`，不再只有「对话」有选中样式。
- Git 工作区 footer 链接加 `.on` 与 `aria-current=page`。
- 顶栏项目 tab 加 `project-tab` + `.on`，当前项 background + 2px run 色底边 + `aria-current=page`。
- 统一 `.v6 a:focus-visible, .v6 button:focus-visible { outline: 2px solid var(--run); outline-offset: 1px; }`；左栏菜单、会话行、项目 tab、按钮、抽屉行都有可见焦点环。

### 3. 成员只读会话
- 新 `chat/MemberChat.tsx`：独立 `SessionStream` + `slotReducer`，订阅成员 session；用现有 `TranscriptView` 渲染历史/增量；底部 `WorkingLine subject="member"`；没有 composer、发送、停止或队列。
- TaskLive 成员行改为 `<button>`；Task 账本成员行的角色/label 区域改为 `<button class="member-open">`，报告按钮仍独立。
- `ChatScreen` 保存 `memberChat`（sessionId/label/phase/expectedKind/member），打开右侧 620px 抽屉；切换项目/会话时自动关闭。
- 抽屉头部：成员 label、阶段/expectedKind/sessionId、重连状态、成员执行耗时、关闭；label/阶段/耗时按 `task.members` 的 sessionId 实时解析，任务轮询结束后冻结在最终值；正文显示输入错误横幅、空态或转录；底部 `只读 · 成员会话`。
- 抽屉只读、不修改主管 Task/session；关闭只停止成员订阅。

### 4. 测试
- `browser/v6-html.spec.ts` 新增：从项目页点击会话回到对话；项目/对话菜单 `.on` + `aria-current`；键盘焦点 outline；当前项目 tab `aria-current`。
- active Task 用例新增：点击 TaskLive 成员行打开成员抽屉，等待成员 delegation 文本出现，确认只读，关闭后抽屉消失；打开 Task 账本后再点成员行，同样能打开/关闭。
- 现有 webapp 单测 161 个继续通过（新增 UI 由浏览器覆盖）。

## 文件

- 新：`webapp/src/v6/chat/MemberChat.tsx`
- 改：`shell/ProjectRail.tsx`、`shell/TopBar.tsx`、`chat/TaskLive.tsx`、`chat/TaskLedger.tsx`、`chat/WorkingLine.tsx`、`chat/ChatScreen.tsx`、`styles.css`
- 测试：`browser/v6-html.spec.ts`
- 文档：`docs/technicalnew/ui-design.md`、`docs/technicalnew/v6-rebuild.md`

## 验证

- `npx tsc --noEmit -p webapp/tsconfig.json`：通过。
- `npm --prefix webapp test -- --run`：24 文件 / 161 用例通过。
- `npm --prefix webapp run build`：通过。
- `npx playwright test browser/v6-html.spec.ts --reporter=line`：12/12 通过（新增会话导航/焦点用例，原 11 项回归；active 用例含成员抽屉）。
- 负向/对照：旧实现点击会话只改 state 不导航；新用例从项目页点击并断言 `/v6` + chat；旧 `.ri` 只有对话 `.on`，新用例断言项目链接 `.on`；旧实现无成员抽屉，新用例点击成员行并等待 delegation 文本；旧 CSS 无 `:focus-visible`，新用例键盘 Tab/Shift+Tab 后断言 outline solid。
- 截图：`navigation-active.png`（项目页 active + focus ring）、`member-chat.png`（成员只读会话，显示 delegation 与 `成员运行中`）。

## 边界

- 成员抽屉是只读观察，不提供成员会话输入；这是原 old 版 MemberDrawer 的语义。
- 390px 仍只保证无横向滚动，不做移动端导航重排。
- 未改服务端 session/stream/Task 协议；未跑全量服务端套件。
- 项目切换浮层只有单项目 harness 覆盖 active 样式，跨项目双 tab 的视觉切换由现有项目 tab active/focus 用例覆盖。

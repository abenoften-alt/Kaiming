# v6 导航与成员会话修正

- Task: `v6-nav-member-chat-20261201`
- Verification profile: `focused`（v6 本地交互：会话选择、菜单激活/焦点、成员只读会话抽屉；不改服务端、数据模型或共享设计令牌）
- Scope: `kaiming/webapp/src/v6/shell/**`、`kaiming/webapp/src/v6/chat/**`、`kaiming/webapp/src/v6/styles.css`、相关测试与文档；不触碰 classic 页面。

## 用户问题

1. 点击左侧会话没有反应。
2. 点击项目后切换不明显；项目/菜单没有获得焦点，其他菜单也一样。
3. 老版本点击正在运行的 Agent 可以看到该成员的 chat 会话流；v6 目前不能在 Task 条/账本里点开成员会话。

## 设计决定

### 1. 会话点击
- 左侧会话行点击必须同时完成两件事：选中该 session，并导航到 `/v6?project=<projectId>` 的对话页；在任何其他页面点击会话都回到对话。
- 新建会话、分支后同样切到对话页；归档会话点击恢复后仍由用户显式选择。
- 保留现有 `selectSession` 的 sessionStorage 记忆。

### 2. 菜单激活与焦点
- 左栏 `等你决定 / 对话 / 项目 / 文件 / Git 工作区` 都用同一套 `.ri.on`（Git 工作区用 footer 的 on）表达当前页，并带 `aria-current=page`；不能只有「对话」有选中样式。
- 顶栏项目 tab 增加 `project-tab` 与 `.on`，当前项目有背景 + 2px run 色底边，点击后焦点环仍在当前 tab。
- 统一 `:focus-visible`：左栏菜单、会话行、项目 tab、项目切换行、按钮获得 2px run 色外框；不改变鼠标点击的视觉。
- 项目切换浮层当前项继续使用 `.switcher-row.on`，补键盘焦点环。

### 3. 成员会话抽屉
- 复用 v6 的 `SessionStream` + `slotReducer`，只读订阅成员 session；不发送、不写任何状态。
- 点击 TaskLive 的成员行，或 Task 账本成员行的角色/label，打开右侧 `MemberChat` 抽屉。
- 抽屉显示：成员 label、阶段/期望产物、session id、执行耗时、运行状态；正文用现有 `TranscriptView` 渲染该成员历史与实时增量；底部 `WorkingLine` 表示仍在运行；空历史显示「正在读取成员会话」。
- 抽屉只读：没有 composer、没有停止/发送/队列操作；报告链接仍是原账本职责。
- 关闭抽屉只停止该成员的订阅，不影响主管会话或 Task 轮询。
- 成员行可键盘 Enter/Space 打开；焦点环与菜单一致。

## 实现文件

- 改：`shell/ProjectRail.tsx`（会话导航、全菜单 active、aria-current）
- 改：`shell/TopBar.tsx`（项目 tab active/focus/aria-current）
- 改：`chat/TaskLive.tsx`、`chat/TaskLedger.tsx`（成员行打开回调）
- 新：`chat/MemberChat.tsx`（只读成员流抽屉）
- 改：`chat/ChatScreen.tsx`（成员抽屉状态与挂载）
- 改：`styles.css`（focus ring、active 底边、抽屉样式、成员行可点击）
- 测试：`webapp/test/v6-navigation.test.tsx`（如有必要）、`browser/v6-html.spec.ts`（会话切换、项目/菜单 active、成员抽屉打开/关闭）
- 文档：`docs/technicalnew/ui-design.md` v6 表、`docs/technicalnew/v6-rebuild.md` §8.2

## 验收

- 在项目页/文件页点击左侧会话，立即切到 `/v6` 对话页并显示该会话；当前会话高亮。
- 点击项目/文件/等你决定/对话/Git 工作区，左栏对应项有 `on` + `aria-current`；点击顶栏另一个项目，tab 有背景+run 底边；键盘 Tab 有可见 focus ring。
- 点击 TaskLive 当前运行成员，右侧只读抽屉出现，显示该成员的实时消息；关闭后主管转录不变；点击账本成员同样打开。
- 抽屉没有输入框/发送/停止；成员流断开显示重连状态；不修改任何 session/Task 数据。
- 现有 v6 页面与 1440/390 无横向溢出回归通过。

## 非目标

- 不改成员 session 的生命周期、报告判定、Task 状态机或 SSE 协议。
- 不改 classic `/` 页面。
- 不做移动端导航重排；390 仍只要求无横向滚动。

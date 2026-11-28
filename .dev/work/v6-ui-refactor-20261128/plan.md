# V6 双壳前端重构计划

## 目标与依据

- 依据：根目录 `workbench-v6/`（HTML、HANDOFF、screens）为唯一 UI/UX 权威；`docs/productnew/`、`docs/technicalnew/` 仍是产品/技术契约。
- 用户要求：旧页面保留；新页面独立写在 `/v6`；整体 UI/UX 100% 对齐 v6；浅色主题；不改后端核心状态机，只增加只读聚合与只读 Git 工作区查询。
- 旧版本：`v0.05`（`e46849f`）作为回退基线；旧路由 `/`、`/project`、`/settings/*` 与旧组件不删除。

## 范围

### 保留

- 旧 `App.tsx`、`TopBar`、`StatusBar`、`ChatPage`、`ProjectPage`、`FileViewer`、设置页及其 CSS。
- 现有 RPC/SSE、Task/Plan/Review/Test/结算、输入队列、交互、沙箱、MCP、认证。
- 现有浏览器用例与旧界面行为。

### 新增

- `webapp/src/v6/` 独立页面层与 `.v6` 作用域样式。
- `/v6`、`/v6/inbox`、`/v6/project`、`/v6/files`、`/v6/workspace`、`/v6/settings/*`、`/v6/welcome`。
- 顶栏、项目左栏、Task 账本、等你决定、项目页签、文件页、Git 工作区、设置视觉、Onboarding。
- 只读接口：`project.list` 聚合字段、`session.list` Task 摘要、`interaction.list` chiefSessionId、`runtime.status`、`project.worktrees`。
- 旧接口保持兼容；新增字段为 additive。

## 非目标

- 不删除旧页面，不把旧页面改成 v6。
- 不新增 Task 状态、Plan 规则、权限/信任状态、批量清理写接口。
- 不实现未合入分支删除；沿用后端安全语义。
- 不做未出稿的移动端底部 Tab Bar；只保证 320/390 不溢出。

## 数据契约

| 方法 | 变更 |
|---|---|
| `project.list` | 增加 `runningSessions`、`pendingDecisions`、`worktreeCount`、`residualCount` |
| `session.list` | 增加 `task`：`taskId/goal/phase/status/workspaceState/branchName` |
| `interaction.list` | 增加 `chiefSessionId` |
| `runtime.status` | 新增 `{ specialists:{used,max}, sandbox }` |
| `project.worktrees` | 新增只读 main/Worktree、ahead/behind、dirty、paths、residual、overlap、expected landing |

## 页面与组件

- `v6/App.tsx`：v6 路由、共享 workspace/session、认证后渲染。
- `v6/shell/TopBar.tsx`：品牌、项目页签、其他项目、专业名额、沙箱、设置、连接。
- `v6/shell/ProjectRail.tsx`：项目菜单、运行中/其他/归档会话、Git 摘要。
- `v6/chat/ChatScreen.tsx`：标题栏、转录、问题、输入区、异常横幅。
- `v6/chat/TaskLedger.tsx`：进展/Plan/报告、阶段轨道、完成条件、范围、工作区、暂停/取消。
- `v6/inbox/InboxPage.tsx`：问题与确认卡，直接回答。
- `v6/project/ProjectPage.tsx`：待办/任务/模块；任务表与详情。
- `v6/files/FilesPage.tsx`：main/Worktree 切换，复用只读文件能力。
- `v6/workspace/WorkspacePage.tsx`：工作区表、残留、重叠、清理确认。
- `v6/settings/*`、`v6/welcome/*`。
- 共享：`api/`、`state/`、`project/project-model`、`chat/task-flow`、`chat/task-labels`、`lib/`、`i18n/`。

## 视觉

- 默认浅色；旧页面保持现有黑色主题。
- 令牌：`--bg #F5F6F7`、`--sf #FFFFFF`、`--in #ECEEF1`、`--ln #E0E3E8`、`--ln2 #C6CBD3`、`--fg #15181C`、`--f2 #49525E`、`--f3 #5F6978`、`--sel #E8EBEF`，状态色见 HANDOFF。
- Inter + PingFang 正文；JetBrains Mono 只用于机器信息。
- 圆角：控件 6、卡片 8、输入区 10。
- 状态必须“符号 + 文字”；对比度 ≥ 4.5:1。
- 新样式全部在 `.v6` 下，避免污染旧 CSS。

## 实施顺序

1. WP0：设计冻结、v6 路由骨架、共享启动层。
2. WP1：只读数据契约与测试。
3. WP2：v6 外壳（顶栏、左栏、工作区摘要）。
4. WP3：v6 对话与 Task 账本。
5. WP4：v6 项目、等你决定、文件。
6. WP5：v6 Git 工作区。
7. WP6：设置、Onboarding、响应式。
8. WP7：构建、浏览器/单元回归、切默认、结算。

## 验证

- 旧界面：现有 webapp 单测与 13 个 browser spec 不回归。
- 新界面：`/v6` 独立 Playwright spec，覆盖项目切换、会话、账本、问题回答、项目页签、文件、工作区、设置、320/390。
- 数据：`project.list` 计数与 SQLite、`project.worktrees` 与真实 `git rev-list`/`status` 交叉验证。
- 负向：终态才可清理；未合入分支不删；只读接口无写操作。
- 门槛：server/webapp typecheck、webapp test、build、browser suite。

## 状态

Planning → Developing（用户已确认双壳、浅色主题与其余默认决定）。

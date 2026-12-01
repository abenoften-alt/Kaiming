# v6 进展跟随与大屏宽度 Implementation

- Task: `v6-ledger-follow-widths-20261201`
- Profile: `broad`（账本交互 + 多页面共享宽度；无服务端/RPC/权限/数据变化）

## A. 进展自动跟随

文件：`kaiming/webapp/src/v6/chat/TaskLedger.tsx`、`kaiming/webapp/src/v6/styles.css`、`kaiming/webapp/src/v6/chat/MessageView.tsx`

- `currentStepIndex(task, groups, flow)` 选当前阶段；`activeKey = taskId + task.phase + active phase + round`。
- 只在进展页签可见，且 `activeKey` 变化/首次打开/Task 切换/从 Plan/报告切回进展时触发。
- 滚动目标为进展页签自己的 `.ledger-progress-scroll`，把 `.ph` 放到容器垂直中间（末尾阶段受 max scroll 限制，停在底部可见）。
- 手动滚动通过 `onScroll` 暂停跟随，显示 `[回到当前]`；点击恢复并滚动。程序化滚动 900ms 内不误判为手动。
- 成员耗时、工具调用、流式数据更新不改变 `activeKey`，不触发滚动。
- “完成条件”保持展开；Plan/报告、账本头、对话区、TaskLive 未改。

## B. 大屏宽度

- 对话：`≥1600px` transcript 816→920px，composer 720→800px；`MessageView` 去掉写死的 `maxWidth:720`，正文随内容宽度到 824px。账本 364px 不变。
- 项目/待办/任务表：`.v6p-page` 最大 1440px 居中。
- Git 工作区：最大 1440px 居中。
- 文件页：最大 1600px 居中；Markdown 正文仍 760px。
- 设置：`≥1600px` 各 pane 在主区居中；Usage 1180→1280px；左栏 264px 不变。
- 顶栏、项目左栏、账本宽度不变。

## 证据

- `npx tsc --noEmit`、`npm --prefix webapp run typecheck`、`npm --prefix webapp run build` 通过。
- `npm --prefix webapp test -- --run`：24 文件 / 161 用例通过。
- 1568 账本：打开/切回进展后进展区 `scrollTop=192`（当前结算阶段在末尾，受 max scroll 限制），无“回到当前”；手动滚到 0 后出现“回到当前”；点击后回到 192 并隐藏按钮；Plan→进展也重新定位到 192。
- 1920：项目/待办 1440px（x=368）、文件 1600px（x=288）、工作区 1440px（x=368）、Usage 1280px（x=456）、外观 640px（x=776）；对话 transcript 920、正文 824、composer 800、账本 364。
- 2560：项目/待办/工作区 1440px（x=688）、文件 1600px（x=608）、Usage 1280px（x=776）；对话 transcript 920、账本 364。
- 1568：对话 transcript 816、账本 364，既有宽度不变；所有实测页面 `body.scrollWidth == viewport`。
- 截图：`ledger-1568.png`、`chat-1920.png`、`project-1920.png`、`usage-1920.png`。

## 边界

- 当前真实 Task 在实现前已结束，无法在真实运行中的 Task 上观察“阶段变化”那一刻的自动滚动；初始打开、Tab 切回、手动暂停/恢复已实测，阶段变化逻辑由 `activeKey` 单测类型检查和代码审查覆盖。
- 不折叠完成条件；不做账本宽度拖拽/全屏抽屉。
- 未跑服务端全量套件：本次只改 webapp 交互与 CSS，无 RPC/字段/权限变化。

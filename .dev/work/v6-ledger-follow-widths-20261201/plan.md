# v6 进展跟随与大屏宽度 Plan

- Task: `v6-ledger-follow-widths-20261201`
- Profile: `broad`（右侧 Task 账本交互 + 跨项目/文件/工作区/设置/对话的共享页面宽度；无服务端、RPC、权限或数据变化）
- 用户确认：进度区不折叠；只让「进展」页签自动跟随当前阶段，完成条件保持展开；大屏按阅读/操作/数据三档限宽。

## A. 账本「进展」自动跟随

文件：`kaiming/webapp/src/v6/chat/TaskLedger.tsx`、`kaiming/webapp/src/v6/styles.css`

- 以 `currentStepIndex(task, groups, flow)` 作为当前阶段；仅在 `activeKey = taskId + phase + round` 变化、账本首次打开、Task 切换、从 Plan/报告切回进展时滚动。
- 滚动容器是「进展」页签自己的 `overflow:auto` div，不是页面；目标把当前 `.ph` 放到容器垂直中间。
- 成员耗时、工具调用、流式刷新不触发滚动。
- 用户手动滚动后暂停跟随；在进展区右下角显示“回到当前”，点击恢复并滚回当前阶段。
- 账本关闭再打开（组件重新挂载）、Task 切换时重置跟随。
- 不折叠“完成条件”，不改 Plan/报告页签、账本头部、对话区或 TaskLive。

## B. 大屏宽度

文件：`kaiming/webapp/src/v6/styles.css`、`kaiming/webapp/src/v6/project/project-pages.css`、`kaiming/webapp/src/v6/files/pages.css`、`kaiming/webapp/src/v6/settings/settings.css`

- 对话：`≥1600px` 时 transcript 816→920px，composer 720→800px，消息正文随 transcript 内容宽；账本仍 364px。
- 项目/待办/任务表：内容页最大 1440px 居中。
- Git 工作区：最大 1440px 居中。
- 文件页：最大 1600px 居中；Markdown 正文仍 760px。
- 设置页：`≥1600px` 时各 pane 在设置主区居中，Usage 最大 1180→1280px；左栏 264px 不变。
- 顶栏、项目左栏、账本宽度不变。

## 验收

- 打开含运行中 Task 的会话并打开账本，进展自动定位到当前阶段；当前阶段在滚动区中间附近。
- 手动滚到历史后不自动被拉回，出现“回到当前”；点击后回到当前。
- 仅成员/工具更新不会滚动；切 Plan/报告再回进展会重新定位。
- 1568px 下现有宽度基本不变；1920/2560 下项目/工作区 1440、文件 1600、Usage 1280，对话 ≥1600 放宽到 920。
- 无横向溢出；普通表单/短页面不被拉成整屏长行。

## 边界

- 不折叠完成条件，不改变进展时间线顺序，不隐藏历史阶段。
- 不改服务端、RPC、Task 状态或数据字段。

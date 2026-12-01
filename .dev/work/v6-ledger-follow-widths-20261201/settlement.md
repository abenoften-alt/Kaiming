# v6 进展跟随与大屏宽度 settlement

- Task: `v6-ledger-follow-widths-20261201`
- Plan: `.dev/work/v6-ledger-follow-widths-20261201/plan.md`
- Implementation: `.dev/work/v6-ledger-follow-widths-20261201/implementation.md`
- Review: `.dev/work/v6-ledger-follow-widths-20261201/review.md`（独立 `FollowWidthReview`，`passed`）
- Test: `.dev/work/v6-ledger-follow-widths-20261201/test.md`（独立 `FollowWidthTest`，`passed`）
- Profile: `broad`；reason: 右侧账本交互 + 项目/文件/工作区/设置/对话共享布局宽度；无服务端、RPC、权限或数据变化。
- Completion gate: 本次提交完成后生效。

## 稳定事实

- 右侧 Task 账本「进展」页签只在当前阶段/轮次变化、打开账本、Task 切换、从 Plan/报告切回时滚动自己的列表；成员耗时、工具、流更新不触发。
- 当前阶段滚到滚动容器中间；末尾阶段受 max-scroll 限制停在底部，但仍完整可见。
- 手动滚动暂停跟随并显示“回到当前”；点击恢复。完成条件不折叠。
- `≥1600px`：对话外框 920 / 正文 824 / composer 800；项目/待办/任务/工作区 1440 居中；文件页 1600 居中，Markdown 760；设置 pane 居中，Usage 1280。左栏 248、设置栏 264、账本 364、顶栏 48 不变。
- `1568px` 现有宽度不变：对话 816/720/720/364，页面内容填满主区，设置 pane 不强制居中。

## 证据

- 1568 完成态 Task：打开/切回进展 `scrollTop=192`（max），当前结算完整可见；手动滚到 0 出现“回到当前”，点击回 192；Plan→进展、重开账本、切换 Task 均重新定位；成员抽屉重渲染不抢回滚动。
- 1920：项目/待办/任务/工作区 1440 居中，文件 1600，Usage 1280，Appearance 640 居中，对话 920/800/824/364。
- 2560：项目/待办/工作区 1440，文件 1600，Usage 1280，Appearance 640，对话 920/800/824/364。
- 1599/1600 断点：816→920、720→800、720→824；所有实测 `document.documentElement.scrollWidth == viewport`。
- 独立 Test 负向控制：在 1568 期望对话 920，实测 816，断言正确失败。
- 命令：`npx tsc --noEmit`、`npm --prefix webapp run typecheck`、`npm --prefix webapp test -- --run`（24 文件/161 用例）、`npm --prefix webapp run build` 全部通过。
- 截图：`.dev/work/v6-ledger-follow-widths-20261201/` 中 `ledger-1568.png`、`chat-1920.png`、`project-1920.png`、`usage-1920.png` 及独立 Test 的 `width-*.png`。

## 已知边界

- **dev StrictMode**：生产构建下正常；`npm run dev` 的 StrictMode 双执行会让首次打开账本的初始 rAF 被取消，第一次自动滚动丢失，切回进展后恢复。Review 已确认非阻塞；未在本次为它增加额外改动。
- 真实 Task 在实现前已结束，阶段/轮次变化瞬间无法现场观察；该触发由 `activeKey`/effect 依赖和代码审查确认，不是端到端实测。
- 900ms 程序化滚动抑制是启发式，不是严格区分用户输入来源。
- 用量表头/窄列换行、390px 顶栏与项目左栏拥挤均为既有问题，本次未改。
- 未跑服务端全量套件；本次无服务端改动。

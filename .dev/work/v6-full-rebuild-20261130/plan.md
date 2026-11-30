# v6 全面重构

日期：2026-11-30  
状态：契约已定，实施未开始  
验证档：`broad`  
原因：这是整层公共 UI 重做，涉及路由外壳、设计系统、数据层、全部页面与 API 消费面。

## 目标

把 v6 从“能用的骨架”重做成唯一正式前端。每个页面整页交付：视觉、交互、状态、空态、错误态、移动端、键盘、i18n 全部完成。

权威契约：[docs/technicalnew/v6-rebuild.md](../../../docs/technicalnew/v6-rebuild.md)

## 范围

- 重建 v6 全部页面与组件。
- 重建数据层、路由、项目上下文、通知、错误处理。
- 允许新增只读聚合接口；不新增业务状态。
- classic 页面在 v6 对齐后退役。

## 明确不做

- 不改主管/Task/待办/结算业务语义。
- 不新增业务状态枚举或第二套权限层。
- 不在前端发明业务事实。
- 不做移动端 Tab Bar。
- 不做深色主题重设计。

## 步骤

| 步骤 | 责任 | 结果 |
|---|---|---|
| 1. 契约 | 主管 + 设计 | 本 Plan 与 v6-rebuild.md |
| 2. Design System + App Shell + Data Layer | developer | 令牌、基础组件、路由、API 客户端 |
| 3. Chat 页整页 | developer | 会话列表、转录、Composer、Task 账本 |
| 4. Project 页整页 | developer | 看板、任务表、模块、待办详情 |
| 5. Files 页整页 | developer | 目录树、源码、Markdown、Worktree 切换 |
| 6. Workspace 页整页 | developer | main/Worktree/残留/清理 |
| 7. Settings 页整页 | developer | Providers/Models/Usage/Appearance |
| 8. Inbox + Welcome | developer | 待决定与首次使用 |
| 9. 整体回归 | reviewer + tester | 全局跳转、通知、断线、移动端 |
| 10. v6 切默认 + classic 退役 | developer | 路由与构建产物 |

## 验收

按 [v6-rebuild.md](../../../docs/technicalnew/v6-rebuild.md) 的页面契约执行。每页至少覆盖：

- 正常、空、加载、失败态。
- 关键交互。
- 320 / 390 / 1100 / 1440 无横向溢出。
- 刷新后状态正确。
- i18n 键一致。
- v6 目录不 import classic。

## 验证

- 开发自查：typecheck、build、页面级浏览器路径、固定视口截图。
- 独立 Review：对照契约与设计原型，不看开发自评。
- 独立 Test：真实浏览器覆盖本 Plan 验收与关键回归。
- `broad` 允许全量套件与跨页面 E2E。

## 风险

| 风险 | 处理 |
|---|---|
| 设计原型是静态假数据 | 一律以真实 API 为数据权威 |
| SSE 状态复杂 | 先做可靠快照 + 事件合并 |
| 页面间数据依赖 | 明确 view model 边界 |
| 工作量大 | 按页整页交付，不并行铺开 |

## 需要用户决定的事项

无。

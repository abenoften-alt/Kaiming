# 独立 Test：移动端 v6 兼容层

日期：2026-12-06
执行者：独立 Test agent（不读开发聊天）
结论：**PASSED**，无阻塞问题。

## 命令与结果

| 命令 | 结果 |
|---|---|
| `npm --prefix kaiming/webapp run typecheck` | pass，0 诊断 |
| `npm --prefix kaiming run build` | pass，280 modules |
| `npx playwright test browser/v6-mobile.spec.ts --project=chromium` | **2/2 passed** |
| `npx playwright test browser/v6-html.spec.ts browser/v6-scroll-follow.spec.ts browser/v6-scroll-switch.spec.ts --project=chromium` | **16/16 passed** |
| `npx vitest run test/v6`（webapp） | **10 files / 42 tests passed** |
| 独立负向探针（临时 spec，已删除） | **6/6 + 3 follow-ups passed** |

说明：Plan/Implementation 里写的 `npm --prefix kaiming/webapp test -- test/v6-*.test.tsx` 会被 vitest 当作字面过滤，实际 0 文件；正确命令是 `npx vitest run test/v6`（42 tests）。

## 负向控制

同一页面切换视口：

- 1440×900：`v6-rail` 可见、`v6-mobile-nav` 不存在、设置按钮可见、移动菜单按钮不存在、文档横向溢出 ≤1。
- 390×844：反向成立（nav 可见、rail 不存在、设置按钮不存在、移动菜单可见），溢出 ≤1。
- 390 → 1440 → 390 实时翻转，证明是 `matchMedia` 生效而不是首屏偶然。
- 边界：820 进入移动壳；821 保持桌面 rail。

## 已检查

- Chat 流式前后、Workspace、Files、Project、Inbox、Settings 在 390/430/768/820/821 下无横向溢出。
- 会话抽屉：打开、关闭；点击会话后关闭并回到 Chat；改名输入可见；非当前会话的四项操作（改名/分叉/归档/清理）均为 32×32 且无 hover 依赖；二次点击清理可移除。
- 账本：390 宽时全屏 sheet（x=0，宽 390，y=48），关闭按钮 32×32；完整阶段列表与耗时在账本内，Task 条隐藏的信息可恢复。
- Task 条：id、当前阶段、状态、暂停均在 390 内，右边缘 382，无溢出。
- 平板：1000×800 时账本仍是右侧 364px，不被移动规则放大。
- 移动 CSS 指标：Composer 16px、transcript 14px gutter、底栏 56px、`.km` 高度 844。
- `--km-vh` 在 932/1024 视口设置，并在 resize 后更新为 600px。
- 390 下 Settings 深链可打开、无移动底栏、无溢出；TopBar home 可回 Chat 并恢复底栏。

## 非阻塞发现

1. 抽屉 `aria-modal` 但没有焦点管理：打开后焦点仍在触发按钮，首个 Tab 落到对话框外的 `v6-home`，Escape 不关闭。触屏可用；键盘/读屏弱。
2. 无项目时移动菜单按钮仍显示，但抽屉被 `workspace.project !== null` 挡住，点了无反应。
3. `/v6/settings/*` 上底栏整体消失，只能靠 TopBar home 回去；不是死路，但范围比“设置不作为移动入口”更大。
4. 底栏和顶栏共用 `shell.aria.top`（“工作台”）作为 landmark 名称，建议专用标签。
5. Implementation 报告里的 `webapp test -- test/v6-*` 命令实际 0 文件；正确命令已在上表。

## 未覆盖

- 真实 iOS Safari 键盘、`visualViewport` 滚动与安全区；只在 Chromium 触摸视口验证 resize。
- 真实 Git worktree/residual 卡片与清理/合并 sheet；临时项目非 Git，仅验证 main 卡和页面布局。
- 成员全屏聊天：脚本 Task 无成员，未打开。
- Android、刘海、DPR>1、横屏未跑。

## 审查后复跑（PASS）

修复后再次独立执行：

- `npm --prefix kaiming/webapp run typecheck`：pass，0 errors。
- `npm --prefix kaiming run build`：pass，280 modules。
- `npx playwright test browser/v6-mobile.spec.ts --project=chromium`：**2/2 passed**。
- `npx playwright test browser/v6-html.spec.ts browser/v6-scroll-follow.spec.ts browser/v6-scroll-switch.spec.ts --project=chromium`：**16/16 passed**。
- `cd kaiming/webapp && npx vitest run test/v6`：**10 files / 42 tests passed**。
- 独立探针 4/4：1440/390 双向负控、820/821 边界、430/768 无横向溢出；抽屉焦点/Escape/改名 Escape/跨断点复位；无项目抽屉可打开添加项目；Files header 74.19px 且 body 在 121.19 之后；context bar 24px 不收缩；账本 390×796 且内部可滚动。

剩余非阻塞：抽屉仍不是完整焦点陷阱（Shift+Tab 可到背景顶栏），关闭后焦点不回到菜单按钮；真实 iOS 键盘/安全区、真实 Git worktree 卡片与清理弹窗未执行。

# 结算：移动端 v6 兼容层

日期：2026-12-06
基线：`b41acff`
验证档：`broad`
状态：实现、独立 Review（首轮 needs_fix，修复后 pass）、独立 Test（首轮与修复后均 pass）、文档更新、代码提交完成。

## 结论

v6 现在在 `≤820px` 进入移动形态，复用同一套 React 应用、RPC、流式会话与 Git 工作区接口，不新建移动端项目、不改后端核心逻辑。桌面 `>820px` 布局与行为不变。

移动端可完成：

- Chat：发送、流式阅读、回答问题、全屏 Task 账本、全屏成员会话、切会话保持尾部。
- 会话：顶部菜单打开全屏抽屉；改名、分叉、归档/恢复、清理均为常显 32px 触屏操作。
- Git 工作区：main/worktree/residual 卡片、打开会话/文件、清理与合并提示；清理/合并弹窗为可滚动底部 sheet。
- 导航：底部五项：对话 / 等你决定 / 项目 / 文件 / Git 工作区。
- 设置：不作移动端一等入口；`/v6/settings/*` 深链仍渲染。

## 实际改变

- 新增 `shell/useMobile.ts`：820px 断点、`visualViewport` → `--km-vh`。
- 新增 `shell/MobileNav.tsx`：五项底部导航。
- `App.tsx`：移动端隐藏 rail、渲染底栏、全屏会话抽屉；抽屉打开聚焦关闭、Escape 关闭，改名 Escape 不关抽屉；跨 820 复位；无项目也可打开“添加项目”；路由变化关闭。
- `TopBar.tsx`：移动菜单、隐藏设置齿轮。
- `ProjectRail.tsx`：`touch` 模式常显会话操作。
- `ChatScreen.tsx`：移动端标题操作收进抽屉；账本 sheet 与成员会话全屏。
- `TaskStrip.tsx`：移动端当前阶段摘要，完整阶段留在账本。
- `styles.css`：移动壳、Chat、账本、成员、Composer、安全区、`--km-vh`；移动 header 规则只作用于 Chat，不压坏 Files/BacklogDrawer。
- `files/pages.css`：Git 工作区卡片、操作下移、底部 sheet。
- `browser/v6-mobile.spec.ts`：390×844 移动验收 + Task 条。
- 文档：`ui-design.md` 移动壳契约；`gap-register.md` M1–M4 已实施、M5 真机待走查；`validation.md` 验证记录。

## 验证

| 检查 | 结果 |
|---|---|
| `npm --prefix kaiming/webapp run typecheck` | pass |
| `npm --prefix kaiming run build` | pass（web-static 已刷新） |
| `npm --prefix kaiming/webapp test` | 32 files / 196 tests passed |
| `browser/v6-mobile.spec.ts` | 2/2 passed |
| `v6-html` + `v6-scroll-follow` + `v6-scroll-switch` | 16/16 passed |
| webapp `npx vitest run test/v6`（独立 Test） | 10 files / 42 tests passed |

独立负向控制：

- 1440×900：rail 可见、移动底栏/菜单按钮不存在、设置按钮可见。
- 390×844：反向；820 进移动壳、821 回桌面。
- 430/768 无横向溢出；Chat/Workspace/Files/Project/Inbox 均通过。
- 抽屉：关闭按钮获焦、Escape 关闭、改名 Escape 仅取消改名、跨断点复位；无项目抽屉可打开添加项目。
- 账本：390×796，内部滚动；Files header 与 body 不重叠；context 占用条 24px 不收缩。

## 审查修复

- 移动账本原未限高，长账本超出视口；改为 `.ledger-sheet` flex + height 100%，`.ledger` height 100% / min-height 0。
- 移动 `.hd` 规则原同时命中 Files header，导致三行 header 被压到 52px；改为仅 `[data-testid="v6-chat-header"]`。
- 抽屉焦点/Escape、改名 Escape、跨断点复位、无项目菜单、底栏 landmark、context 摘要/占用条均已修。

## 提交

`7b9d19c feat: add mobile v6 shell for chat and workspace`（19 个文件：代码、移动 spec、三份正式文档、Plan/Implementation/Review/Test）。

## 完成条件

移动 Chat 与 Git 工作区验收、桌面回归、独立 Review、独立 Test、文档与提交均完成。

## 边界

- 未在真实 iOS Safari/Android 真机执行；键盘适配基于 `visualViewport` 与 Chromium 触摸视口，安全区只验证 CSS 预留。
- 浏览器验收使用非 Git 临时项目，只验证 main 卡与页面布局；真实 worktree/residual 卡片和清理/合并弹窗未驱动。
- 成员全屏聊天未在脚本 Task 中打开。
- 抽屉仍不是完整焦点陷阱（Shift+Tab 可到背景顶栏），关闭后焦点不回到菜单按钮。
- 根 `kaiming` typecheck 仍有既有 12 条诊断（webapp catalog 模块扩展名、`test/web-i18n-keys` 索引签名），非本轮引入。

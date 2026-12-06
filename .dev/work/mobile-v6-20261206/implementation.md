# 实现：移动端 v6 兼容层

日期：2026-12-06
基线：`b41acff`
验证档：`broad`

## 交付

### 1. 移动壳

- 新增 `kaiming/webapp/src/v6/shell/useMobile.ts`
  - `useIsMobile(820)`：`matchMedia` 断点，桌面不受影响。
  - `useMobileViewport`：监听 `visualViewport`，把壳高度写入 `--km-vh`，键盘弹起时 Composer 仍可见。
- 新增 `kaiming/webapp/src/v6/shell/MobileNav.tsx`
  - 五项底栏：对话、等你决定、项目、文件、Git 工作区。
  - 复用现有 `.tbar`/`.tbi` 原语。
- `App.tsx`
  - 移动端隐藏左侧 248px rail，渲染 `MobileNav`。
  - 顶部菜单打开全屏会话抽屉，复用 `ProjectRail`；导航后自动关闭。
  - `km.mobile` 标记；Toast 抬升避开底栏。
  - 设置页仍可深链访问，但不进入移动导航。
- `TopBar.tsx`
  - 移动端增加菜单按钮，隐藏设置齿轮；项目标签保持横向滚动。
- `ProjectRail.tsx`
  - 新增 `touch` 模式：会话改名/分叉/归档/清理不再依赖 hover，按钮 32px。

### 2. Chat

- `ChatScreen.tsx`
  - 移动端标题旁 rename/fork 收进会话抽屉；上下文压缩入口保留并压缩显示。
  - 账本改为全屏 sheet（`.ledger-sheet`），成员会话全屏。
- `TaskStrip.tsx`
  - 移动端新增当前阶段摘要；隐藏桌面阶段轨道、进度条和耗时，保留 Task id、状态、暂停/恢复。
- `styles.css`
  - 移动端 transcript/Composer 留白、16px 输入字号、代码/表格横向滚动、安全区、账本/成员全屏、任务成员行压缩。
  - `scroll-latest` 保持固定，不遮挡输入框。

### 3. Git 工作区

- `files/pages.css`
  - `<= 820px`：main/worktree/residual 从表格变卡片；分支、路径、Task、状态、dirty、预期合并在同一卡片；操作按钮下移，触屏可达。
  - 清理/合并弹窗在移动端为底部全宽 sheet，可滚动，按钮最小 38px。
- `WorkspacePage.tsx` 数据逻辑未改；沿用 `project.worktrees` 与 `task.workspace.remove`。

## 未改

- 后端协议、数据库、Git 合流语义。
- 设置页重排；仅从移动导航移除，`/v6/settings/*` 深链保留。
- 未新增 Git 历史/tree。
- 不做 Service Worker/PWA manifest。

## 验证

- `npm --prefix kaiming/webapp run typecheck`：通过。
- `npm --prefix kaiming run build`：通过（web-static 已刷新）。
- `npm --prefix kaiming/webapp test`：**32 files / 196 tests passed**。
- `npx playwright test browser/v6-mobile.spec.ts`：**2/2 passed**。
  - 390×844：移动底栏、无桌面 rail、无设置入口、无横向溢出；Composer 在底栏上方。
  - 会话抽屉打开、触屏操作可见、关闭。
  - 账本全屏宽度 > 340；发送后流式回复出现。
  - Git 工作区、文件页、设置深链均可访问；设置页无移动底栏。
  - Task 条显示当前阶段“开发”，桌面阶段轨道隐藏。
- `npx playwright test browser/v6-html.spec.ts browser/v6-scroll-follow.spec.ts browser/v6-scroll-switch.spec.ts`：**16/16 passed**（桌面回归，含滚动修复）。

## 审查后修正


审查后修正：

- 移动账本改为内部滚动：`.ledger-sheet` flex + `height:100%`，`.ledger` `height:100%; min-height:0`；高账本不再超出视口。
- 移动 48px header 规则只作用于 `[data-testid="v6-chat-header"]`，不再压坏 Files/BacklogDrawer 的自适应 header。
- 会话抽屉打开时 close 按钮 `autoFocus`，Escape 关闭；改名输入 Escape 使用 `defaultPrevented` 守卫，只取消改名不关抽屉。
- `navOpen` 在跨越 820px 桌面断点时复位；无项目时抽屉仍可打开“添加项目”。
- 底栏使用独立 `shell.aria.mobileNav`；上下文占用条 `flex:none` + 24px，摘要字号 10px。
- 移动 spec 增加抽屉焦点/Escape/改名 Escape、账本高度上限、Files header 与 body 不重叠断言。

## 已知边界
- 未在真实 iOS Safari/Android 真机执行；键盘适配基于 `visualViewport` 与 390×844 Chromium 触摸视口。
- 真实 worktree 卡片由 CSS 与现有工作区接口覆盖；本轮浏览器验收使用非 Git 临时项目，只验证 main 卡与页面布局。
- 设置页移动端未做专门排版，只保证深链可打开。
- 根 `kaiming` typecheck 仍有既有 12 条诊断（webapp `catalog.ts` 模块扩展名与 `test/web-i18n-keys` 索引签名）；本轮 webapp typecheck 与构建通过，未新增诊断。

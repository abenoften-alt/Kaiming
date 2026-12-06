# 移动端 v6 兼容层

日期：2026-12-06
基线：`b41acff`
验证档：**broad**（共享壳层、全局响应式样式、Chat 与 Git 工作区交互；桌面必须不回归）
状态：实现、两轮独立 Review（首轮 needs_fix 已修，复审 pass）、两轮独立 Test、文档更新、提交完成；桌面 16/16 回归，移动 2/2。

## 目标

在不复制业务、不改后端核心逻辑的前提下，让 v6 在手机上可用：

- 手机底部导航：对话、收件箱、项目、Git 工作区。
- 会话列表从左侧栏改为可触屏的抽屉；改名、分叉、归档、清理均可用。
- Chat 可发送、流式阅读、回答问题、查看 Task 账本和成员会话；切会话仍保持底部跟随。
- Git 工作区可查看 main/worktree/residual，打开会话/文件，执行清理和查看合并提示。
- 管理设置不作为移动端一等入口：移动端不显示设置按钮；`/v6/settings/*` 深链保留，避免模型错误提示死路。

## 非目标

- 不新建 `/m`、第二套 React 应用或原生 App。
- 不改后端协议、数据库或 Git 工作区语义。
- 不新增 Git 历史/tree 功能。
- 不做设置页的移动端重排；只保证桌面入口与深链不被破坏。
- 不做 Service Worker 离线缓存；PWA manifest 留到后续。

## 断点与形态

- 手机/小平板：`max-width: 820px`，`.km.mobile`。
- 平板窄屏仍沿用现有 Chat 账本 `< 1279px` 浮层逻辑；手机将其扩为全屏。
- 桌面 `> 820px` 保留左侧 248px rail、顶部项目标签与现有布局。

## 范围

移动壳：

- `kaiming/webapp/src/v6/App.tsx`
- `kaiming/webapp/src/v6/shell/TopBar.tsx`
- 新增 `kaiming/webapp/src/v6/shell/MobileNav.tsx`
- 新增 `kaiming/webapp/src/v6/shell/useMobile.ts`
- `kaiming/webapp/src/v6/shell/ProjectRail.tsx`（触屏操作）
- `kaiming/webapp/src/v6/design/Icon.tsx`（菜单图标）
- `kaiming/webapp/src/v6/styles.css`

Chat：

- `kaiming/webapp/src/v6/chat/ChatScreen.tsx`
- `kaiming/webapp/src/v6/chat/TaskStrip.tsx`
- `kaiming/webapp/src/v6/chat/TaskLive.tsx`
- `kaiming/webapp/src/v6/chat/Composer.tsx`（仅样式范围，不新增业务）
- 相关移动样式在 `styles.css`

Git 工作区/文件：

- `kaiming/webapp/src/v6/workspace/WorkspacePage.tsx`（仅必要的 class 标注；数据逻辑不改）
- `kaiming/webapp/src/v6/files/pages.css`
- Files 页沿用现有 860/560 断点，移动端做回归。

## 实现

1. 新增 `useIsMobile(820)` 与 `useMobileViewport`：监听 `matchMedia`、`visualViewport`，把壳高度写入 `--km-vh`，处理 iOS 键盘与安全区。
2. `App` 在移动端隐藏 `ProjectRail`，新增 `MobileNav` 与全屏会话抽屉；抽屉复用 `ProjectRail`，调用导航后关闭。
3. `TopBar` 移动端增加菜单按钮，隐藏设置齿轮；项目标签保持横向滚动；容量/沙箱沿用现有窄屏隐藏。
4. `ProjectRail` 增加 `touch` 模式：会话动作不再依赖 hover，按钮至少 32px，抽屉内可用。
5. Chat：
   - 移动端隐藏标题旁 rename/fork（抽屉已提供），保留上下文压缩入口并压缩显示。
   - Task 条移动端显示当前阶段、Task id、状态和控制按钮；完整阶段列表留在账本。
   - 账本 `< 820px` 全屏 sheet；成员聊天全屏；底部安全区。
   - 输入框 16px 防止 iOS 聚焦缩放；附件/代码/表格横向滚动；transcript 左右 14–16px。
   - `scroll-latest` 保持固定在输入框上方，不遮挡 Composer。
6. Git 工作区：`<= 820px` 表格变卡片；名称、状态、预期合并、操作分组；清理/合并弹窗可滚动，危险按钮触屏可达。
7. 设置页不纳入移动导航；直接访问仍由现有 `SettingsPage` 渲染。

## 验收

移动视口 `390×844`、`430×932`、`768×1024`：

- 登录后看到 Chat 与底部导航；无横向页面溢出。
- 发送消息出现流式输出；运行中切会话，尾部跟随不抖动。
- 问题卡片可回答；长说明可滚动；输入框聚焦后仍可见。
- Task 条显示当前阶段；点开账本全屏；成员聊天全屏。
- 会话抽屉可打开/关闭；改名、分叉、归档、清理可点。
- Git 工作区卡片显示 main/worktree/residual；打开会话/文件；清理弹窗可操作。
- 设置按钮不在移动导航/顶栏；`/v6/settings/providers` 直接访问不崩。
- 桌面 `1440×900` 回归：左侧 rail、顶部项目标签、右侧 Task 账本、现有 Chat 滚动行为不变。

验证命令：

- `npm --prefix kaiming/webapp run typecheck`
- `npm --prefix kaiming/webapp test`（全量单测）或 `cd kaiming/webapp && npx vitest run test/v6`（相关单测）
- `npm --prefix kaiming run build`
- `npx playwright test browser/v6-mobile.spec.ts`（新增）
- 既有 `browser/v6-scroll-follow.spec.ts`、`browser/v6-scroll-switch.spec.ts`、工作区/文件相关浏览器用例。

## 风险

- iOS 键盘与 `visualViewport` 行为必须真机/模拟视口验证；CSS `100dvh` 单独不够。
- 触屏没有 hover：所有会话操作必须有静止可见入口。
- 固定层 `inset: 48px` 依赖顶栏高度；移动端统一用 48px 与安全区变量。
- 长项目名、长 Task 条、长 branch/path 必须截断或横向滚动，不能撑破页面。
- 桌面滚动修复（`b41acff`）不能被移动端样式覆盖。

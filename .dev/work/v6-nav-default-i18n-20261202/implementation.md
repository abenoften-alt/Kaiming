# v6 项目导航 / 默认入口 / 多语言 Implementation

- Task: `v6-nav-default-i18n-20261202`
- Plan: `.dev/work/v6-nav-default-i18n-20261202/plan.md`
- Baseline: `ea1cda1`

## 入口

- `webapp/src/main.tsx`：`/` 与 `/v6*` 挂载 `V6App`；`/classic`、`/project`、`/settings/*`、`/requirements`、`/files` 继续挂载 classic `App`。
- `webapp/src/app/router.ts`：classic shell 在 `/classic` 下保留前缀；`parsePath` 去掉前缀后解析页面，`hrefOf` / `navigate` 在 classic 入口下重新加前缀，因此 chat reload 不会被规范回 `/`；直接 `/project` 等旧地址仍规范到自身。

## 顶栏项目导航

- `webapp/src/v6/shell/TopBar.tsx`：
  - 删除按当前/运行/最近活动重排的 `pickProjectTabs`。
  - 新增 `stableProjectTabs(projects, projectTabIds)`：只按用户集合顺序解析行，切换项目不改变集合或位置。
  - 新增 `+ 项目`（打开切换器并追加标签）与 `− 项目`（收起一个非当前标签，不删除项目/会话/数据）。
  - 标签保持同字重、同 padding；选中只改背景与 `aria-current`，不改变宽度。
- `webapp/src/v6/App.tsx`：维护用户项目标签集合。初始集合取项目列表前 4 并加入当前项目；active-project effect 等 `projectTabIds` 初始化后再追加，打开新项目成功后才出现标签，失败不改集合；reload 不塌缩。
- `webapp/src/v6/styles.css`：标签 `flex:none`、`+/-` 控件样式；窄屏隐藏容量/沙箱与非必要文字，顶栏内部横向滚动，不撑宽页面。

## i18n

- 新增 `webapp/src/v6/i18n/`：
  - `I18nProvider.tsx`：`storedLocale` / `detectLocale` / `persistLocale`；浏览器 `zh-*` → `zh-CN`，其他 → `en`；`localStorage['kaiming.locale']`；同步 `<html lang>`。
  - `catalog.ts`：合并模块 catalog；`format()` 支持 `{name}`；`diffCatalogs()` / `checkCatalog()` 做两语 key 与负向对照。
  - `messages/common.ts`、`shell.ts`、`chat.ts`、`pages.ts`、`settings.ts`：按页面拥有者拆分，避免单文件合并冲突。
- `App.tsx` 包 `I18nProvider`；登录页、外壳、项目栏、切换器、无会话页、设置/欢迎、聊天、项目/Inbox/文件/工作区全部用户可见文案迁移；技术事实（路径、Task/分支/模型/Provider id、服务端错误原文、文件字节）不翻译。
- 设置 → 外观语言按钮启用；切换即时生效并持久化，不再显示“v6 只有中文”。
- 共享标签函数（`phaseLabel`、`taskStatusLabel`、`sessionStatusLine`、`roleLabel`、`memberNote`）改为显式接收 `Translate`，调用方传当前 `t`，避免全局可变语言。

## 验证与边界

- 单元：`v6-i18n` 两语对齐 + 负向控制；`v6-project-tabs` 稳定顺序；`app-router` classic 前缀解析/地址保持；chat 标签/compact/transcript；页面定向。
- 浏览器：`/` 默认 v6、两个项目切换标签 bounding box 不变、`+/-`、`−` count/移除/恢复、reload 保留多标签、语言即时切换；classic 用例改走 `/classic`。
- 边界：`− 项目` 只收起顶栏标签，不删除项目；项目标签集合不持久化到服务端；classic 仍保留兼容入口和旧业务路由，不删除 classic 代码。

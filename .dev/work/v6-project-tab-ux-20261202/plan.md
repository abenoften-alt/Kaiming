# v6 项目标签轻量化

- Task: `v6-project-tab-ux-20261202`
- Kind: `implement`, verification profile `focused`
- Baseline: `e00c7d7`
- Goal: remove the global `+ 项目 / − 项目` controls. Each tab removes only itself from navigation; the project switcher adds a project to navigation from a per-row `+`.

## 范围

- `kaiming/webapp/src/v6/shell/TopBar.tsx`
- `kaiming/webapp/src/v6/shell/ProjectSwitcher.tsx`
- `kaiming/webapp/src/v6/App.tsx`
- `kaiming/webapp/src/v6/styles.css`
- `kaiming/webapp/src/v6/i18n/messages/shell.ts`
- `kaiming/webapp/test/v6-project-tabs.test.ts`
- `kaiming/browser/v6-html.spec.ts`
- `docs/technicalnew/ui-design.md`
- `docs/technicalnew/v6-rebuild.md`
- `docs/technicalnew/gap-register.md`
- `docs/technicalnew/validation.md`
- `.dev/work/v6-project-tab-ux-20261202/`

## 交互语义

- `×` 是“从导航移除”，不是删除项目；项目、会话、数据不变。
- 非当前标签：立即移除。
- 当前标签：先打开相邻标签（优先右侧），成功后才移除旧标签；打开失败时保留旧标签。
- 至少保留一个标签；最后一个标签的关闭按钮禁用。
- 切换器里未加入导航的项目右侧显示 `+`；点击只加入导航，不切换页面，弹层保持打开。
- 最多 4 个标签；已满时 `+` 禁用并给出上限说明。
- 标签顺序稳定；打开项目不会把已有标签移到最前。

## 验收

1. 顶栏不再有全局 `+ 项目` / `− 项目`。
2. 每个标签有独立关闭按钮；关闭非当前标签只移除它；关闭当前标签切到相邻项后移除旧项；最后一项不可关闭。
3. 切换器的未加入项目有 `+`；加入后标签出现且当前项目不切换；满 4 个时禁用。
4. 项目/会话/数据不因移除标签被删除；reload 后保留标签集合与当前项目。
5. 单元测试 + `browser/v6-html.spec.ts` 一条真实路径通过；typecheck/build 通过。

## 验证档与边界

`focused`：开发者跑定向单元测试和一条真实浏览器路径；独立 Review/Test 覆盖本验收与相关回归，不要求全量套件。无后端/数据库改动；仅新增浏览器 `localStorage['kaiming.projectTabs']` 导航偏好，无新 RPC、状态机或协议。

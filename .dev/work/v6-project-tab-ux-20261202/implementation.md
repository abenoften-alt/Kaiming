# v6 项目标签轻量化 Implementation

- Task: `v6-project-tab-ux-20261202`
- Plan: `.dev/work/v6-project-tab-ux-20261202/plan.md`
- Baseline: `e00c7d7`

## 改动

- `TopBar.tsx`：删除全局 `+ 项目` / `− 项目`；每个标签改为 `project-tab-wrap`（主按钮 + 独立 `×` 关闭按钮），关闭按钮 `disabled` 于最后一个标签。`onRemoveProjectTab(projectId)` 精确按 id 移除。
- `App.tsx`：
  - `openProject` 返回 `Promise<boolean>`，失败时恢复原地址并返回 false。
  - 关闭非当前标签立即移除；关闭当前标签先打开相邻标签（右侧优先），成功后才移除旧标签，失败保留旧标签。
  - `addProjectToNav` 使用 `addProjectTabToNav`，只追加、不在满 4 个时驱逐。
  - `ProjectSwitcher` 接收 `projectTabIds`、`canAddProjectTab`、`onAddProjectTab`。
- `ProjectSwitcher.tsx`：项目行拆成主按钮与行尾 `+`；未在导航中的项目可加入，`+` 不触发切换、弹层保持打开；满 4 个时禁用并提示上限。
- `shell.ts`：删除未使用的全局 `+ 项目` / `− 项目` key；新增标签关闭、加入导航与上限文案，中英 key 对齐。
- `styles.css`：标签 active 底边移到 `project-tab-wrap.on`，新增独立关闭按钮和切换器 `+` 样式。
- `App.tsx` 初始化时读取 `localStorage['kaiming.projectTabs']`，按已知项目过滤、截断 4 个并加入当前项目；集合变化时写回；storage 被阻止时回退到项目列表前 4 + 当前。

## 语义

- `×` 是“从导航移除”，不删除项目、会话或数据。
- 当前标签关闭先打开相邻项；最后一个标签不可关闭。
- 切换器 `+` 只加入导航，不切换当前页；满 4 个时禁用。
- 标签顺序仍稳定，不因切换或加入重排。

## 验证

- `npm --prefix kaiming/webapp run typecheck`：通过。
- 定向单元：`v6-project-tabs` 7、`app-router` 4、`v6-i18n` 5，共 16 通过。
- `web-i18n-keys`：4/4 通过。
- `npm --prefix kaiming run build`：通过（仅既有 chunk size warning）。
- `browser/v6-html.spec.ts`：14/14 通过；现有路径覆盖关闭非当前、切换器加入、reload、关闭当前切相邻、最后一个禁用。

## 边界

- 移除标签不是删除项目；标签集合保存在 `localStorage['kaiming.projectTabs']`，只影响本机导航；刷新后按已知项目过滤并保留，不写服务端。
- 最多 4 个标签；满额时切换器 `+` 禁用，不做隐式替换。
- 当前标签打开相邻项目失败时保留旧标签；没有新增回滚状态或新 RPC。

# v6 项目标签轻量化 Settlement

- Task: `v6-project-tab-ux-20261202`
- Kind: `implement`; verification profile `focused`
- Plan: `.dev/work/v6-project-tab-ux-20261202/plan.md`
- Implementation: `.dev/work/v6-project-tab-ux-20261202/implementation.md`
- Test: `.dev/work/v6-project-tab-ux-20261202/test.md` — independent `PASS`
- Review: `.dev/work/v6-project-tab-ux-20261202/review.md` — independent `PASS`
- Baseline: `e00c7d7`
- Delivery commit: this settlement's commit

## 已落地

- 顶栏删除全局 `+ 项目 / − 项目`；每个项目标签右侧 `×` 精确移除该导航项，最后一个标签不可关闭。
- 关闭非当前标签立即移除；关闭当前标签先打开右侧邻居（否则左侧），成功后才移除旧标签，失败保留。
- 切换器每个未加入导航的项目有行尾 `+`；加入只改导航，不切换页面，弹层保持打开；满 4 个时 `+` 禁用并显示上限提示。
- 标签集合保存到 `localStorage['kaiming.projectTabs']`；初始化按已知项目过滤、截断 4 个并加入当前项目；storage 被阻止时回退，不白屏。
- 标签顺序稳定；移除不删除项目、会话或数据；不新增服务端状态、RPC、角色或状态机。

## 验证

| 检查 | 结果 |
|---|---|
| webapp `tsc --noEmit` | 通过 |
| 定向单元 `v6-project-tabs` / `app-router` / `v6-i18n` | 16/16 通过 |
| `test/web-i18n-keys.test.ts` | 4/4 通过 |
| webapp build | 通过（仅既有 chunk size warning） |
| `browser/v6-html.spec.ts`（Chromium） | 14/14 通过 |
| 独立 Chromium 探针 | 移除持久化、切换器加入不切换、最后标签禁用、5 项目 cap、未知 id 过滤均通过 |
| 负向控制 | 最后标签移除 no-op、非 tab id no-op、满 4 不追加、禁用关闭不能移除 |
| 独立 Review | `PASS` |

## 边界

- 标签集合是 profile 级 `localStorage`；多窗口无 `storage` 事件同步，last write wins。
- 启动时不在 `project.list` 的已存 id 会被剪除并立即写回；瞬时不完整项目读取可能丢掉该标签（未触发）。
- 左邻居回退、关闭当前标签的打开失败保留、满额 UI 的浏览器路径未全部覆盖；已由代码与独立探针部分覆盖。
- 打开项目列表外的第 5 个项目仍会通过 `addProjectTab` 驱逐最后一个标签；这是既有 4 标签上限行为，且现在会持久化。
- 只影响导航，不删除项目/会话/数据；未跑全量服务端/浏览器套件。

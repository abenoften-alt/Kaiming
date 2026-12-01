# v6 Git 工作区入口视觉修正 Plan

- Task: `v6-workspace-entry-20261201`
- Profile: `visual`（只改左栏 Git 工作区入口的链接样式；无事件、状态、请求或数据变化）
- 范围：`kaiming/webapp/src/v6/styles.css`、`kaiming/webapp/src/v6/shell/ProjectRail.tsx`

## 现状

`ProjectRail` 的左栏底部入口是普通 `<a>`，只有 `row` 类，没有 `text-decoration:none`，因此浏览器默认给“Git 工作区”加下划线。原型 `workbench-v6/01-chat.html` 中该入口是带 `text-decoration:none` 的卡片：`margin:0 2px; padding:8px 10px; border-radius:6px; background:var(--sf); box-shadow:0 0 0 1px var(--ln)`。

## 改动

- `.rail-footer` 顶部间距改为 10px。
- `.rail-footer a`：无下划线、左右 2px 外边距、8px/10px 内边距、6px 圆角、`--sf` 底、`--ln` 1px 外框；保留已有 `.on` 选中底色。
- 分支符号改为 12px、`--fg`，与原型一致。

## 验收

- 左栏底部“Git 工作区”不再有下划线，显示为原型的独立卡片；`main + 0 个 Worktree` 与箭头位置不变。
- 当前工作区 active 状态仍使用 `.on` 底色。
- 无路由、点击行为或宽度变化；390 无横向溢出。

## 非目标

- Git 历史/分支图是独立讨论项，本次不实现。

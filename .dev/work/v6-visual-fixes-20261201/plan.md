# v6 视觉修正 Plan

- Task: `v6-visual-fixes-20261201`
- 范围：`kaiming/webapp/src/v6/shell/TopBar.tsx`、`kaiming/webapp/src/v6/design/Icon.tsx`、`kaiming/webapp/src/v6/shell/ProjectRail.tsx`、`kaiming/webapp/src/v6/styles.css`、`kaiming/webapp/src/v6/settings/settings.css`、`kaiming/webapp/src/v6/settings/SettingsPage.tsx`
- 验证 profile：`visual`（只改图标、页面几何与会话行排版；无事件、状态、请求或数据变化）

## 现状

1. 顶栏设置按钮使用 `gear` 图标，但图标是“圆 + 八条放射线”，视觉上像太阳。用户要求改成可识别的设置/齿轮。
2. 左栏会话行的 `taskId`（如 `t-b7341fb55934`）在 248px 栏内从连字符处换行，导致状态与分支被挤到下一行。要求不换行、截断。
3. 设置页根节点带 `row`，其 `align-items:center` 覆盖 `.stg-shell` 的 `stretch`，导致左栏/主区在视口内垂直居中；同时 `.stg-rail` 宽度被基础 `.rail` 的 248px 覆盖，未达到设计的 264px。

## 改动

1. `Icon` 的 `gear` 路径改为齿轮轮廓 + 内圆；不改图标名称或其他调用点。
2. 会话行元数据保持单行：task id 使用 `.mono.ell` + 限宽，状态可截断，分支保持短标签；标题仍单行省略。
3. 设置页根节点去掉 `row`，由 `.stg-shell` 自己声明 `display:flex; gap:8px; align-items:stretch`；设置左栏用更高特异性的选择器固定 264px。

## 验收

- 顶栏设置图标是齿轮，不再是太阳；按钮 aria-label/title 仍为“设置”，点击仍进入 Provider 设置。
- 真实 prepdex 会话行三行信息（标题、task id/状态/分支）不因 task id 换行；task id 超宽时省略，鼠标悬停可见完整值。
- 设置页从顶栏下沿铺满视口高度；左栏 264px、设置内容从顶部 24px 开始；底部“回到项目”在左栏底部。
- 1440px 与 390px 截图无横向溢出；不改变任何路由、请求、状态或权限。

## 边界

- 不做会话行的交互重排、不新增行动作；不重构设置页数据读取。
- 设置页只改几何，不改变设置写入或模型选择逻辑。

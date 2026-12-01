# Review · v6 视觉修正

- Task: `v6-visual-fixes-20261201`
- Verdict: **passed**
- Scope: `kaiming/webapp/src/v6/design/Icon.tsx`、`kaiming/webapp/src/v6/shell/ProjectRail.tsx`、`kaiming/webapp/src/v6/settings/SettingsPage.tsx`、`kaiming/webapp/src/v6/settings/settings.css`
- Profile: `visual`；Review 独立读取 diff、截图与代码，未读开发聊天，未修改源码或用户数据，未重启 4173。

## 结论

无阻塞问题。三项验收都有截图或几何证据，未发现本次补丁引入的行为回归。

## 证据

- **设置图标**：`Icon.tsx:60` 现在是 8 齿齿轮轮廓 + 内圆，不再是“圆 + 放射线”。唯一调用点 `TopBar.tsx:88-90` 的 `aria-label`/`title` 仍为“设置”，onClick、`data-testid="v6-settings-button"` 与路由未变；两张截图显示齿轮。
- **会话行**：`ProjectRail.tsx:202-206` 强制 `nowrap`；task id 用 `.mono.ell` 限宽 72px 并保留 `title={task.taskId}`；状态用 `.ell`，分支限宽 76px 并保留 `title`。`chat-1440.png` 中标题一条、元数据一条：task id 在 `t-b7341f…` 处省略，状态与 `main` 不换行，墨迹不越过 248px 左栏右内边距。
- **设置页桌面**：`SettingsPage.tsx:163` 去掉 `row`，`settings.css:6-21` 自己声明 `display:flex`、`gap:8px`、`align-items:stretch`；`.v6 .stg-shell .stg-rail` 为 0,3,0，胜过全局 `.rail` 的 248px 与 `.row` 的居中。`settings-1440.png` 中 rail 边框在 ≈263.2px、贯穿 900px 视口；main 文本起点 x≈304 = 264+8+32、y≈78 = 48+24，完整高度且顶部对齐。
- **设置页移动端**：`settings.css:478-507` 的 column/row 选择器都提升到 `.v6 .stg-shell ...`（0,3,0），胜过基础 `.col`/`.rail`；`settings-390.png` 中 rail 占满 390px 宽、约 50px 高，head/note 消失、tabs 横排，页面无横向溢出。
- **静态检查**：`npm --prefix webapp run typecheck` 通过；Review 未重跑 build。

## 非阻塞、既有问题

- 390px 顶栏的品牌/运行状态/项目标签仍会在固定 48px 高度内换行（`TopBar.tsx:29-34`，本次未改）。
- 390px 设置页的“回到项目”仍只显示箭头（`settings.css:499-501`，本次未改）。

两项都不影响本次三项验收。

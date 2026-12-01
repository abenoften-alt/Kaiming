# v6 视觉修正 Implementation

- Task: `v6-visual-fixes-20261201`
- Profile: `visual`

## 改动

1. **设置图标**：`Icon.tsx` 的 `gear` 由“圆 + 八条放射线”改为 8 齿齿轮轮廓 + 内圆。`TopBar` 的按钮、aria-label、title、路由与 data-testid 未变。
2. **会话行**：`ProjectRail.tsx:202-207` 的元数据行显式单行；task id 用 `.mono.ell` 限宽 72px 并保留 `title` 全文；状态继续用 `.ell` 收缩；分支限宽 76px 并保留 `title`。实测 231px 行宽下高度 55.8px，task id/状态/分支都在一行。
3. **设置页几何**：`SettingsPage.tsx:163` 根节点去掉 `row`（`row` 的 `align-items:center` 覆盖了 `stg-shell`）；`settings.css` 给 `.stg-shell` 自己声明 `display:flex; gap:8px; align-items:stretch`，并用 `.stg-shell .stg-rail` 的更高特异性把左栏定为 264px。移动端同选择器恢复 100% 宽，并把 `.stg-tabs`、隐藏 rail head/note 的规则提升到同一层级，避免被全局 `.col`/`.row` 覆盖。

## 证据

- `npx tsc --noEmit`：通过。
- `npm --prefix webapp run typecheck`：通过。
- `npm --prefix webapp run build`：成功；`web-static/assets/index-CtduidGY.css`、`index-BRqxZfu-.js`。
- 1440 设置页：shell `y=48 h=852`，rail `w=264 h=852`，main `y=48 h=852`；不再垂直居中，左栏铺满且“回到项目”在底部。
- 390 设置页：rail `h=51`、head/note `display:none`、tabs `row`；`body.scrollWidth=390`，无横向溢出。
- 会话行：标题 1 行，元数据行 `14px` 高、无换行；task id 截断为 `t-b7341f…`，完整值在 `title`。
- 截图：`chat-1440.png`、`settings-1440.png`、`settings-390.png`。

## 边界

- 未改任何 RPC、状态、路由或设置读写；只改图标 path、会话行排版与设置页几何。
- 390px 顶栏本身的紧凑布局仍是既有问题（品牌与运行状态会换行），本次未改顶栏结构。

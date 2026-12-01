# v6 设置页细节修正 Implementation

- Task: `v6-settings-polish-20261201`
- Profile: `visual`

## 改动

1. **分段按钮**：`SettingsPage.tsx` 中 11 个分段按钮去掉 `btn sm`，只保留 `stg-seg-btn`；`settings.css` 的 `.stg-seg-btn` 自行声明 `inline-flex`、26px 高、`0 8px` 内边距、12px 字号、无边框/无圆角/透明底（与原型 `.btn.sm` 一致）。组外层 `.stg-seg` 的 1px 外框和选中项 `var(--sel)` 底色保留。覆盖模型作用域、用量作用域、外观主题/语言/密度。
2. **用量面板**：`SettingsPage.tsx:1281` 去掉 `row`，`settings.css` 的 `.stg-usage-panels` 自己声明 `display:flex; gap:16px; align-items:flex-start`；`.stg-usage-panel` 用 `flex:1 1 0` + `width:0` 保证等宽。移动端仍由既有 media query 纵向堆叠、100% 宽。
3. **设置左栏说明**：标题改为“启动时的环境变量，界面只读”；`沙箱` 改为 `沙箱模式`，`专业名额` 改为 `专业并发上限`；两个环境变量名单独成行、10.5px 等宽字体并保留全文，`title` 解释作用；底部补一句“沙箱限制命令执行边界；专业并发上限控制同时运行的专业会话数。修改后重启工作台生效；当前状态见顶栏。”

## 证据

- `npx tsc --noEmit`：通过。
- `npm --prefix webapp run typecheck`：通过。
- `npm --prefix webapp run build`：成功。
- 1440 外观页：组外框 `h=28`、按钮 `h=26`、按钮 `border=0`、内边距 `0 8px`；选中项有 `--sel` 底色。三个组都不再有独立按钮边框。
- 1440 用量页：两卡 `x=304/864`、`w=544`、`y=262.375` 完全一致；容器 `gap=16`、`align-items=flex-start`。原左卡下移约 99px的问题消失。
- 390 用量页：面板 `flex-direction=column`，两卡 `w=358`，`body.scrollWidth=390`。
- 截图：`appearance-1440.png`、`usage-1440.png`、`usage-390.png`。

## 边界

- 未改普通 `.btn`（Providers 表单等）的边框；本次只处理分段选择器。
- 未改用量字段、排序、统计口径、路由、RPC 或设置读写。
- 设置左栏仍只读显示启动参数，不提供前端修改。

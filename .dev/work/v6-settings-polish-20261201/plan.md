# v6 设置页细节修正 Plan

- Task: `v6-settings-polish-20261201`
- 范围：`kaiming/webapp/src/v6/settings/SettingsPage.tsx`、`kaiming/webapp/src/v6/settings/settings.css`
- 验证 profile：`visual`（按钮外观、用量列表布局与静态说明文案；无事件、状态、请求或数据变化）

## 现状

1. 分段选择器的每个按钮同时带 `btn sm stg-seg-btn`。全局 `.btn` 在 `styles.css` 中后加载，覆盖了 `.stg-seg-btn` 的 `border:0`，所以每个按钮都有 1px 边框、圆角和 26px 高；按钮彼此紧贴，形成双层边框。原型中只有外层组边框，组内按钮是无边框、选中项带 `--sel` 底色。
2. 用量页左右面板容器仍是 `row stg-usage-panels`。全局 `.row` 的 `align-items:center` 与 `gap:8px` 覆盖了 `flex-start`/`16px`，所以按角色卡片在按模型卡片下方垂直居中；同时面板的宽度依赖 flex 分配。原型要求两卡等宽、顶部对齐、间距 16px。
3. 设置页左栏底部直接显示 `KAIMING_SANDBOX` 与 `KAIMING_MAX_CONCURRENT_SPECIALISTS` 两个环境变量名，没有说明其作用；用户无法从界面理解这两个“标识”。

## 改动

1. 所有分段按钮去掉 `btn sm`，只保留 `stg-seg-btn`；在 `.stg-seg-btn` 内补齐无边框、内边距、字号、行高和 flex 居中，保持组外层 1px 边框与选中底色。覆盖 Models 作用域、Usage 作用域、外观主题/语言/密度。
2. 用量面板容器去掉 `row`，由 `.stg-usage-panels` 自己声明 `display:flex; gap:16px; align-items:flex-start`；面板加 `width:0` + `flex:1 1 0`，保证两栏等宽。移动端继续纵向堆叠。
3. 左栏说明改为可读中文：`沙箱模式`、`专业并发上限`，各自的环境变量名前加“环境变量”，并补一句两者作用与重启要求；环境变量行增加 `title` 解释。保留原值来源与只读语义。

## 验收

- 1440 外观页：三个分段组的组内按钮无独立边框/圆角，选中项有底色；组仍是 1px 外框，按钮高度和原型一致。
- 1440 用量页：按角色与按模型卡片等宽、顶部对齐、间距 16px；行数不同时高度可不同，但顶边一致。
- 设置左栏能读懂“沙箱模式”“专业并发上限”分别是什么、对应哪个环境变量、修改后需重启。
- 无路由、RPC、状态、设置读写或权限变化；390px 无横向溢出。

## 边界

- 不调整 Providers 表单、模型表格等普通按钮的边框；它们不是分段选择器。
- 不改用量数据字段、排序或统计口径。
- 设置页说明仍是只读事实，不增加前端运行参数编辑。

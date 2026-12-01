# Review · v6 设置页细节修正

- Task: `v6-settings-polish-20261201`
- Verdict: **passed**
- Scope: `kaiming/webapp/src/v6/settings/SettingsPage.tsx`、`kaiming/webapp/src/v6/settings/settings.css`
- Profile: `visual`；Review 独立读取 diff、截图、运行时契约，未读开发聊天，未修改源码或用户数据。

## 结论

无阻塞问题。第一次 Review 的 non-blocking 指标差异（30px/10px vs 原型 26px/8px）已由第二轮 delta 修复并复核；最终没有引入行为回归。

## 证据

- **分段按钮**：11 个按钮已去掉 `btn sm`；`.stg-seg-btn` 为 `inline-flex`、26px 高、`0 8px` 内边距、12px 字号、`border:0`、`border-radius:0`，与原型 `.btn.sm` + 内联置零一致。组外框实测 28px（26px 按钮 + 2px 边框），选中项 `--sel`，禁用项 0.55 透明度；没有任何内层边框或圆角。
- **用量双栏**：`usage-1440.png` 中两卡边框为 304→847.2 与 864→1407.2，均 544px，间距 16px；两卡 header 顶边均为 y≈261.6，已从垂直居中改为顶部对齐且等宽。390 截图已重新生成：两卡 `w=358`、纵向堆叠，`body.scrollWidth=390`。
- **左栏说明**：标题为“启动时的环境变量，界面只读”，显示“沙箱模式：auto”“专业并发上限：4”；两个环境变量名单独成行、10.5px 等宽字体，最长名实测完整显示（`scrollWidth=clientWidth`）；底部说明其作用与重启要求。`KAIMING_SANDBOX` 的 auto/strict/off 与 `KAIMING_MAX_CONCURRENT_SPECIALISTS` 的主管/恢复调查豁免均与运行时实现一致。
- **变更面**：diff 仅 className/text/`title`/CSS；无事件、状态、路由、RPC 或设置读写变化。`npm --prefix webapp run typecheck` 通过。

## 非阻塞、既有问题

- 用量表头“成本/请求数”在窄列中自动换行，以及 `r-gateway` 被拆成两行，是既有表格自动布局结果；本次表格 CSS 未改。
- 390px 顶栏仍是既有紧凑布局问题。

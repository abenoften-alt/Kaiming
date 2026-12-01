# v6 设置页细节修正 settlement

- Task: `v6-settings-polish-20261201`
- Plan: `.dev/work/v6-settings-polish-20261201/plan.md`
- Implementation: `.dev/work/v6-settings-polish-20261201/implementation.md`
- Review: `.dev/work/v6-settings-polish-20261201/review.md`（独立 `V6PolishReview` 两轮 `passed`）
- Verification profile: `visual`；不设独立 Test、不跑全量套件，使用类型/构建检查与真实浏览器截图。
- Completion gate: 待本次提交完成。

## 稳定事实

- 分段选择器只有一层组边框；组内按钮无独立边框/圆角，26px 高、8px 横向内边距，选中项用 `--sel` 底色，禁用项 0.55 透明度。覆盖 Model 作用域、Usage 作用域、外观的主题/语言/密度，共 11 个按钮。
- Usage 页两卡等宽 544px、间距 16px、顶边同为 y=262.375；按角色卡不再垂直居中。390px 下两卡纵向堆叠、宽 358px、无页面横向溢出。
- 左栏说明解释启动参数：
  - `KAIMING_SANDBOX`：服务端启动环境变量，控制 bash 的 OS 沙箱模式，`auto|strict|off`，默认 `auto`。
  - `KAIMING_MAX_CONCURRENT_SPECIALISTS`：同时运行的专业会话上限，当前 4；主管与 `investigator(expectedKind='recovery')` 不占名额。
  - 两项在启动时读取，界面只读；修改后需重启工作台。
- 路由、RPC、状态、设置读写与权限未变。

## 验证

- `npx tsc --noEmit`：通过。
- `npm --prefix webapp run typecheck`：通过。
- `npm --prefix webapp run build`：成功。
- 1440 外观页：组高 28px、按钮 26px、按钮 `border=0`；选中/禁用状态正常。
- 1440 用量页：两卡 `x=304/864`、`w=544`、`y=262.375`、`gap=16`。
- 390 用量页：两卡 `w=358`、纵向堆叠、`body.scrollWidth=390`。
- 环境变量名完整显示：最长名称 `scrollWidth=clientWidth=227`，无省略/换行。
- 截图：`appearance-1440.png`、`usage-1440.png`、`usage-390.png`。
- 独立 Review：两轮 `passed`，无阻塞项。

## 已知边界

- 用量表头“请求数/成本”和 provider 字符串在窄列下由表格自动布局换行；本次未改表格 CSS。
- 390px 顶栏的品牌/运行状态换行仍是既有问题，不在本次范围。
- 普通 `.btn`（Providers 表单等）的边框不变；本次只处理分段选择器。

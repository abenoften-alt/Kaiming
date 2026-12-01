# Chat 流体验修正（v6）

- Task: `chat-stream-ux-20261201`
- Type: `write` / frontend presentation + interaction
- Verification profile: `broad`（共享 Chat 布局与 Task 状态呈现，改动跨 transcript、Task strip、Task ledger、CSS 动效）
- Scope: `kaiming/webapp/src/v6/**`、v6 浏览器/单元测试、`docs/technicalnew/ui-design.md` / `v6-rebuild.md` 的 Chat 体验契约；不改服务端协议、Task 状态机、持久化与权限。

## 用户问题（2026-12-01）

1. 思考块占一大块，和下方内容时紧时松；Codex / Claude 的思考是一行、很快、很轻。
2. 运行中没有动态反馈，用户不知道模型/Task 现在处于哪一步。
3. Chat 与 Task 区域副标题太多，右侧账本目标文字太长。
4. 右侧是 Task 区域，但 Chat 流里看不到“当前运行的是哪个 Task / 哪一步 / 哪个成员”。
5. Task 结束后右侧如何表现没有定义；不能让状态默默消失或让用户猜。
6. UI 原型是样式标准，不是业务标准；Chat 流所有类型都要统一走查，尤其是本项目独有的 Task 事件、派发、审核、测试、结算、问题、排队、失败、终止。

## 设计决定

### 1. 思考：一行、可展开
- 流式中：`● 思考中 · <最后 50 字预览>`，一行，run 色，点/三个呼吸点持续动；预览 ellipsis。
- 完成后：`思考 · N 字`，一行，暗色斜体；默认折叠；展开才显示全文，用 1px 虚线左边线，不再用整块卡片。
- 高度目标：折叠 ≤ 26px；与正文/工具行间隔统一 8px。
- 思考 live 判定：该 thinking 块是当前消息的最后一个内容块且消息仍在流式；否则视为完成。

### 2. 整轮运行反馈
- `data-testid=v6-chief-working` 在 transcript 末尾，只要 `busy` 不是 `idle` 就存在：
  - processing：三个 run 色圆点依次上浮 + `主管运行中 · 等待模型或成员`。
  - stopping：圆点静止变暗 + `正在停止…`。
  - queued：静态等待符号 + `已排队，等待当前输入结束`。
- 指示属于整轮运行，不因 assistant message 正在 streaming 而消失。
- `prefers-reduced-motion` 下所有点/呼吸/光标动画静止，但文字与状态仍可见。

### 3. Task 条（header 下方，始终可见）
- 运行中 Task（active / waiting / pausing / paused）显示：
  - Task id（点击打开账本）· 当前阶段 · `n/m 已结束` · Task 用时 · 状态词。
  - `flowOf` 的阶段轨道：done 实心✓、当前呼吸点、plan 虚线空心；当前步骤整段 run 色。
  - 暂停/继续按钮；`task.status=paused` 显示继续。
  - 完成后整条消失；终态由 Chat 末尾的 TaskLive 与右侧账本保留。
- 不重复成员清单；Task 条只给“现在在哪一步”。

### 4. TaskLive（transcript 末尾）
- 运行中：
  - header：Task id · 当前阶段（含轮次）· `n/m 已结束` · 状态词 · 用时。
  - 当前步骤的成员行：角色、成员 label、耗时、状态词；running 行用 run 色底/呼吸 glyph；failed/缺报告用 block 色；完成用 done。
  - 没有成员：`等待主管派发这一步`。
  - `data-testid=v6-task-live`、`v6-task-live-members`、`v6-task-member-row`、`v6-task-elapsed`。
- Task 结束（completed / cancelled / failed）：
  - 同一位置变为终态摘要卡：`Task t-x 已完成/已取消/失败` · 用时 · 报告数 · 审核/测试结论。
  - 明确写 `右侧账本保留为记录`，提供 `查看账本`。
  - 不再显示 pause/cancel，不再 pretend running；右侧账本同步显示终态和“本 Task 已结束”。
- TaskLive 是 Chat 流里唯一实时成员状态来源；历史派发卡保持一行。

### 5. 右侧 Task 账本
- goal 最多 2 行，超出 ellipsis；完整 goal 进 `title`。
- header 增加 Task 用时；终态显示 `Task 已结束 · 账本保留为记录`。
- 终态隐藏暂停/取消；完成条件、报告、范围检查保留。
- Task 结束后账本不自动清空；新 Task 建立时由 `taskDetail` 替换。
- 成员耗时用独立 `Elapsed` 每秒刷新，不整块重渲染。

### 6. 竖向节奏与所有 Chat 类型
- transcript 外层固定 gap 10px；assistant 内块固定 gap 8px；移除段落默认 margin 造成的双间距。
- 工具卡 / Task 事件：安静的一行（无大白卡、无整块边框）；hover 有底色；运行中才加 run tint；展开详情在行下缩进。
- 用户气泡、正文、思考、工具、Task 事件、派发、阶段更新、问题卡、排队、运行指示、终态卡全部走同一间距和状态语法。
- 不新增业务规则；只把已有 `TaskDetail` / `flowOf` / `rosterGroupsOf` / 事件数据画清楚。

### 7. 小修
- Token 百分比格式化为整数，去掉 `60.30720000000001%`。
- 运行中 Task 的动画只做三处：运行指示、当前阶段节点、运行成员/思考；不做全屏闪动。
- `prefers-reduced-motion` 统一关闭动画。

## 实现文件

- 新：`chat/TaskStrip.tsx`、`chat/TaskLive.tsx`、`chat/ThinkingBlock.tsx`、`chat/WorkingLine.tsx`、`chat/task-view.ts`、`chat/Elapsed.tsx`
- 改：`chat/ChatScreen.tsx`、`chat/TranscriptView.tsx`、`chat/MessageView.tsx`、`chat/TaskLedger.tsx`、`styles.css`
- 测试：`webapp/test/v6-chat-live.test.tsx`、`browser/v6-html.spec.ts`（真实 stub Task / 流式 / 终态 mock）
- 文档：`docs/technicalnew/ui-design.md`、`docs/technicalnew/v6-rebuild.md`

## 验收

- 折叠思考块 ≤ 26px；live 思考一行内可见“思考中”和尾预览；展开有全文。
- 从发送到 `processing` 结束，`v6-chief-working` 一直可见；消息流式期间不消失；`idle` 时消失；三圆点存在；reduced motion 静止。
- 真实 Task 运行：Task 条可见，阶段轨道有 done/current/plan 三态；当前节点呼吸；TaskLive 列出当前步骤成员；点击 Task 号打开账本；刷新后仍在。
- 终态：Task 条消失；TaskLive 显示终态摘要与账本入口；右侧账本显示终态、用时、2 行 goal、无暂停/取消；刷新后仍保留。
- 所有 Chat 行类型间距一致；工具/Task 事件不再每个都是大卡片；运行行有动态且不被颜色单独承载。
- `prefers-reduced-motion` 下无动画但状态可见。
- 窄屏 390px 无横向溢出；右侧账本抽屉行为不变。

## 非目标

- 不改变 Task 生命周期、报告通过判定、成员状态推导、SSE/RPC 协议。
- 不引入新的全局设计 token 或第二套状态色。
- 不做 v6 默认切换/退役。
- 不把 UI 原型没有的业务状态省略；终态与运行态按真实数据画。

## 验证计划

- `npm --prefix webapp test -- --run`（含新增 live 测试）
- `npm --prefix webapp run build`
- `npx tsc --noEmit`
- `npx playwright test browser/v6-html.spec.ts`（v6 全量，含新增 Task/动态/终态）
- 手工截图：1440 运行中 Chat（思考 + Task 条 + TaskLive + 账本）/ 终态 Chat；390 窄屏。
- 独立 Review + 独立 Test；本任务结算写回 `ui-design.md` 与 `v6-rebuild.md`，证据进验证记录或任务 settlement。

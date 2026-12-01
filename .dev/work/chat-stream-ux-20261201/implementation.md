# Chat 流体验修正 implementation

- Task: `chat-stream-ux-20261201`
- Plan: `.dev/work/chat-stream-ux-20261201/plan.md`
- Verification profile: `broad`

## 改了什么

### 1. 思考：从卡片改成一行
- 新 `chat/ThinkingBlock.tsx`：流式中一行 `● 思考中` + 最后 50 字预览；完成 `✻ 思考 · N 字`；默认折叠，展开用虚线左边线。
- `chat/MessageView.tsx` 只在 thinking 块是当前消息最后一块且消息仍 streaming 时传 `live`；其他情况按完成态。
- `styles.css` 删除 `.thinking-row` 卡片规则；新增 `.think` 24px 行高、无边框、无底色。

### 2. 整轮运行反馈
- 新 `chat/WorkingLine.tsx`：`processing` 三圆点 + `主管运行中 · 等待模型或成员`；`stopping` 圆点静止 + `正在停止`；`queued` 静态等待 + `已排队`；`idle` 不渲染。
- `ChatScreen` 把 `WorkingLine` 放在转录末尾；不再由 `TranscriptView` 的旧条件控制。
- CSS `v6-dotpulse` 1.4s 三圆点、`v6-caret` 光标、`prefers-reduced-motion` 全部关闭。

### 3. Task 条
- 新 `chat/TaskStrip.tsx`：header 下方，active/waiting/pausing/paused/cancelling 显示 Task 号、`flowOf` 阶段轨、真实进度、Task 耗时、状态、暂停/继续；pausing/cancelling/waiting 状态词一致，cancelling 不提供控件；终态隐藏。
- 阶段轨：done ✓、当前 `v6-breathe` 呼吸点、plan 虚线圈；class 改为 `v6-phase`/`v6-prog` 等唯一名，classic `.phases`/`.prog` 不再匹配；`prefers-reduced-motion` 用同 specificity 关闭当前点动画。
- `flowMembersOf(detail)` 把 latest verdict 代入 `flowOf`；`currentStepIndex` 以 `task.phase`（最后一轮）为当前，pending question 不再把第一个阶段误当当前。
- 状态词覆盖 active/waiting/pausing/paused/cancelling；cancelling 或 `controlBusy='cancel'` 不渲染暂停/继续按钮，避免取消落地前被暂停。

### 4. TaskLive / 终态
- 新 `chat/TaskLive.tsx`：转录末尾；
  - active：当前阶段/轮次、`n/m 已结束`、Task 耗时、当前步骤成员（角色、label、耗时、状态）；running 行 run 底 + 呼吸状态符号；failed/缺报告 block；done 绿；当前步骤与 strip 共用 `currentStepIndex`/`flowMembersOf`。
  - terminal（completed/cancelled/failed）：同一位置 `v6-task-ended` 摘要，显示 Task 状态、最终审核/测试结论、结算/报告数、最后一步成员，并明确 `右侧账本保留为记录；新 Task 建立后自动切换。`。
- 新 `chat/task-view.ts` 统一 `memberGlyph/memberNote/roleLabel/statusKindOf/taskEndedAt` 和 latest result 读取；`TaskLedger` 改用它，避免两处状态词不一致。
- 新 `chat/Elapsed.tsx` 每秒只刷新数字；Task 条、TaskLive、账本成员行共用。


### 5. Task 特有事件
- `task(op=control|end|adopt|recover|continue)` 现在都进入 Task 业务事件行，而不是通用工具活动：结束显示 `Task 结束 · 已完成/已取消`，控制显示 `Task 控制 · 暂停/继续/取消`；`task(op=get)` 仍不是业务事件。

### 6. 终态不丢失
- 新 `lastTaskId(messages)`：从真实 Task 事件行取最后一个 taskId。
- `useSession` 增加 `taskDetailRef`：直播中已读到的 Task detail 在 `session.get.currentTaskId` 清空后仍保留；刷新时若没有 ref，则从快照历史 `lastTaskId` 重新 `task.get`。
- 结果：Task 完成后，Task 条消失；TaskLive 和右侧账本保留完成记录，不被快照清空，也不再显示暂停/取消。
- 账本完成条件改用**最后一个** review/test verdict；历史失败轮次仍保留在成员/报告历史里。

### 7. 账本与细节
- `TaskLedger` goal 最多 2 行，完整值进 `title`；header 增加 Task 耗时；终态显示 `Task 已结束 · 账本保留为记录`；终态隐藏暂停/取消。
- `TokenChip` 百分比改为整数（去除 `60.30720000000001%`）。
- 工具/Task 事件行改为安静单行：透明背景、无边框、hover 底色；运行行才加 run tint；展开详情缩进。
- transcript 外层 gap 10px；assistant 内块 gap 8px；段落/引用/表格/pre/文档卡 margin 归零。

### 8. 连接与首轮 Task
- `SessionStream` 新增 `onOpen`；`useSession` 新增 `streamReady`。
- Composer 只有 `status === connected && streamReady` 才启用。快照到达不等于 SSE 已连接；否则首轮 `task` invalidate 会在订阅建立前丢失，Task 条/账本永远不出现（浏览器测试实测）。
- 401 登录页的短暂错误保留原行为，不影响 streamReady。

## 文件

- 新：`webapp/src/v6/chat/{ThinkingBlock,WorkingLine,TaskStrip,TaskLive,Elapsed,task-view}.tsx/ts`
- 改：`ChatScreen.tsx`、`MessageView.tsx`、`TranscriptView.tsx`、`TaskLedger.tsx`、`styles.css`、`data/stream.ts`、`data/useSession.ts`、`chat/transcript.ts`、`chat/task-flow.ts`
- 测试：`webapp/test/v6-chat-live.test.tsx`、`webapp/test/v6-transcript.test.ts`、`browser/v6-html.spec.ts`
- 文档：`docs/technicalnew/ui-design.md`、`docs/technicalnew/v6-rebuild.md`、`docs/technicalnew/validation.md`

## 验证（本开发会话）

- `npx tsc --noEmit -p webapp/tsconfig.json`：通过。
- `npm --prefix webapp test -- --run`：24 文件 / 161 用例通过。
- `npm --prefix webapp run build`：通过。
- `npx playwright test browser/v6-html.spec.ts`：11/11 通过（含新增 live Task、terminal Task、390px 溢出检查；原 9 项回归）。
- 负向控制：
  - `ThinkingBlock` 完成态不含 `think live`，空闲 `WorkingLine` 不含 `v6-chief-working`。
  - 终态 TaskLive fixture 先放失败 review/test、再放通过版本；如果沿用“任意失败”旧逻辑会显示未通过，新逻辑显示通过。
  - `lastTaskId` 对 `task(op=get)` 非业务事件返回 null。
  - 终态 TaskStrip 不渲染。
  - `pausing` 显示暂停中、`cancelling` 显示取消中且无暂停/继续按钮；等待回答时 current 仍是 `task.phase`（review），不是第一个 develop。
  - `TaskStrip` 的 review 成员带 failed verdict 时是 block，不是 done。
  - `task(op=end)` 是 `Task 结束 · 已完成`，`task(op=control, command=cancel)` 是 `Task 控制 · 取消`；`lastTaskId` 指向该 Task。
  - `controlBusy='cancel'` 时 TaskStrip 显示取消中且无暂停/继续按钮；pausing 的断言同时拒绝旧 fallback `1 名成员运行中`。
- 视觉证据：
  - `.dev/work/chat-stream-ux-20261201/chat-live.png`（active Task 条 + TaskLive + 运行指示 + 账本，1440）。
  - `.dev/work/chat-stream-ux-20261201/chat-terminal.png`（终态 TaskLive + 右侧账本保留、目标 2 行、最终审核/测试结论）。
  - `.dev/work/chat-stream-ux-20261201/live-compact-thinking.webp`（真实 prepdex 会话：`思考 · N 字` 单行列表 + 终态账本）。

## 边界

- v6 仍在 `/v6`，本轮不做默认切换/退役。
- 390px 只验证无横向滚动溢出；项目左栏仍固定 248px，桌面比例在手机宽屏会压缩 Chat 区，移动端重排是后续独立工作。
- 未改服务端 Task 生命周期、报告判定、SSE 协议；未跑全量服务端套件（本改动没有服务端生产代码路径）。
- classic `.phases/.prog/.note` 已通过 v6 唯一 class 隔离；v6 仍加载 classic base.css，但不再命中这些 Task 组件。
- 历史失败轮次继续显示在账本成员/报告历史；终态摘要只取最终 verdict。
- 浏览器自动化不覆盖待办抽屉、清理对话框、项目切换浮层、排队/停止；本轮新增的是 Chat Task 运行/终态路径。

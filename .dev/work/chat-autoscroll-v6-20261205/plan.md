# V6 chat 流式自动跟底修复

日期：2026-12-05
基线：`3748077`
验证档：`focused`（ChatScreen 局部滚动行为 + 一条真实浏览器路径）
状态：已复现 red、实现 green、独立 Review passed、独立 Test passed；文档与提交收口中。

## 目标

修复 V6 Chat 在模型流式输出、Tool/Task 行增长时不能自动保持在底部的问题；用户向上滚动后仍不抢焦点，回到尾部或提交新输入后恢复跟随。

## 复现

- 真实浏览器 + `slow_text` stub，V6 `/v6` 会话。
- 每帧采样 `.chat-main .transcript` 的 `scrollHeight` 与 `scrollHeight - scrollTop - clientHeight`。
- 内容增长且离尾部 > 0 的帧即“落后”；当前实现预计大量出现。

## 根因（待复现确认）

`ChatScreen` 的 follow effect 只依赖 `rows.length`、pending 数和 busy；流式文本在同一个 row 内增高时这些依赖不变，effect 不执行。`transcript` 是滚动容器，内容增长不触发 `scroll` 事件，因此 `atBottom` 也不会更新。

## 修复方向

- 在 `ChatScreen` 内观察 transcript 内容尺寸变化（ResizeObserver），内容增长且用户仍在尾部时同步 `scrollTop = scrollHeight`。
- 用同步 ref 记录尾部意图，避免程序滚动事件/React 状态延迟误判用户上滚。
- 保留用户上滚释放、`scroll-latest` 按钮、提交时重新跟底。
- 不改变消息渲染、数据层或 classic 实现。

## 范围

- `kaiming/webapp/src/v6/chat/ChatScreen.tsx`
- `kaiming/browser/v6-scroll-follow.spec.ts`（新增）
- 文档：`docs/technicalnew/ui-design.md`、`validation.md`
- 工作记录：`.dev/work/chat-autoscroll-v6-20261205/`

## 不做

- 不引入与 classic 共享的外部 import（V6 isolation 禁止）。
- 不改变用户主动上滚后的阅读位置。
- 不跑全量套件（focused）。

## 验收

- 流式长答案期间，内容增长的每个绘制帧都保持在尾部（gap 不超过尾部阈值）。
- 用户上滚后，输出继续增长但视图不移动，`scroll-latest` 可见。
- 点击 `scroll-latest` 或提交新输入后回到尾部并继续跟随。
- 真实浏览器回归通过；webapp typecheck 通过；相关测试不回归。

## 验证

- 先在当前代码上运行新增浏览器回归，确认失败（red）。
- 修复后同命令 green。
- `npm --prefix webapp run typecheck`
- `npm --prefix webapp test -- test/v6-chat-live.test.tsx test/v6-transcript.test.ts`
- `npm run build` + `npx playwright test browser/v6-scroll-follow.spec.ts`

## 风险

- ResizeObserver 回调与滚动事件竞态；必须用同步意图 ref，程序滚动不能解锁。
- 观察 transcript-inner 而不是 transcript（容器高度固定，scrollHeight 变化不触发布局尺寸变化）。
- 只修复 V6，classic 保持现有 `createAutoscroll`。

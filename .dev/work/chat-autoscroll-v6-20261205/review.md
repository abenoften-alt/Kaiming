# Review：V6 chat 流式自动跟底修复

- 基线：`3748077`（HEAD 为 `865cf9e`，仅动 `docs/technicalnew/gap-register.md`，与本次无关）
- 审查对象：工作区未提交改动
  - `kaiming/webapp/src/v6/chat/ChatScreen.tsx`（+52 / −10）
  - `kaiming/browser/v6-scroll-follow.spec.ts`（新增，未跟踪）
- 方法：diff + 全文 + 数据层（`slot.ts`/`useSession.ts`）+ V6 样式 + harness/stub 逐段核对；本文复核的是 Main 应用 P2 修复后的最新工作区。作者复跑：webapp typecheck、build、`browser/v6-scroll-follow.spec.ts` 1/1（据 Main 报告；review 不重复触发构建）。

## 结论

`passed`。此前唯一 P2（小幅上滚后 `scroll-latest` 消失、跟随被关且无入口）已按建议修复，回归测试同时补上该路径；未发现新的状态机或时序回归。

## 已修复项（P2，2026-12-05 delta）

**`scroll-latest` 在“小幅上滚”后消失，跟随被关且无入口**

- 原问题：上滚 >1px 即关闭 `followTailRef`，而 `atBottom` 用 40px 阈值。上滚 1–39px 时 follow 已关、`atBottom` 仍为 true，控件（只在 `!atBottom` 渲染）不可见；流式增长不触发 scroll 事件，`useLayoutEffect`/ResizeObserver 又因 follow=false 直接 return，形成无入口死区。
- 修复（已核对，`ChatScreen.tsx:453`）：`setAtBottom(atTail && followTailRef.current);`。follow=false 时立即显示入口；回尾时 `atTail && follow` 才隐藏。状态机自洽，未改变“滚回尾部恢复跟随”的既有语义。
- 回归补齐：`browser/v6-scroll-follow.spec.ts:63` 改为 `mouse.wheel(0, -24)`，`65` 行断言 pill 立即可见，`66-69` 行断言继续增长时 gap 增大（不抢阅读位），`70-72` 行点击后回尾并保持跟随。即原先未覆盖的 1–39px 释放区间现在有真实浏览器覆盖。

## 逐项核对（文件/行证据）

1. **单行内流式增长不落后于绘制**：`message_update` 每个 delta 产生新的 `items` 数组与新的 message 对象（`kaiming/webapp/src/v6/data/slot.ts:557-590`），`rows` 的 `useMemo` 随之重算（`ChatScreen.tsx:170`），`useLayoutEffect` 以 `rows` 为依赖在提交后、绘制前 `scrollTop = scrollHeight`（230-236）。不带 rows 变化的增长（queued 行、`TaskLive`、`pendingEcho`、图片/Markdown 重排）由 `transcript-inner` 的 ResizeObserver 覆盖（242-249）。
2. **上滚同步锁跟随、不被 RO 覆盖**：释放发生在 scroll 回调内同步改 ref（450 行）；RO 回调先检查该 ref（243 行）。按渲染更新顺序 scroll 事件先于 ResizeObserver 派发，同帧 RO 看到的是已释放状态。回尾控件与提交重钉分别走 `followTail('smooth')`（463 行）和 `onSubmit` 的 `followTail()`（508 行），两者都同步置 ref/state。
3. **会话/项目切换回尾并清空旧意图**：`[projectId, sessionId]` 的 layout effect 重置 `followTailRef=true`、`lastScrollTopRef=0`、`atBottom=true` 并在绘制前滚到底（209-215）。`useSession` 在切换时先 `reset` 再等快照（`kaiming/webapp/src/v6/data/useSession.ts:192-197`），后续 rows 提交会再次钉底，旧会话的滚动位置不会泄漏。
4. **composer/question 面板与异步布局**：两者都在 `.transcript` 之外，改变 `.transcript` 的 flex 高度，由 `observer.observe(element)`（247 行）覆盖；图片/Markdown 异步增高由 `observer.observe(inner)`（248 行）覆盖。question 出现/消失还会改变 `pending.length`，额外触发 230 行的 layout effect。
5. **生命周期 / StrictMode / 隔离**：effect 有 `observer.disconnect()` 清理（249 行）；StrictMode 双跑为幂等（重新创建 observer、重新钉底）。`v6-isolation.test.ts` 扫描 `webapp/src/v6`，本次只新增 `react` 的 `useLayoutEffect` 导入，未跨出 V6 树；`webapp/src/chat` 无改动。observer 只 setUp 一次；`.transcript-inner` 是 `.transcript` 的稳定首个子元素，当前不会被替换。
6. **浏览器回归**：`kaiming/browser/v6-scroll-follow.spec.ts` 用 `slow_text` 每帧采样 `scrollHeight - scrollTop - clientHeight`，先断言增长帧 gap 全 0，再 24px 上滚断言 pill 出现且 gap 继续增大，点击后 poll gap < 4。基线 3748077 的 effect 只依赖 `[rows.length, pending.length, busy, atBottom]`（基线 206-210 行），单行内文本增长不会触发，样例中的 +432…+1193 落后帧与基线行为一致，红灯可信。覆盖 follow/release（含小幅上滚）/return；会话切换与提交重钉仍为代码路径核对。

## 非阻塞备注

- plan 的“范围”列出 `docs/technicalnew/ui-design.md`、`validation.md`，工作区与 implementation.md 均未包含；属交付文档缺口，不影响运行时正确性。
- 释放判定依赖“方向”而非“程序滚动标记”（classic `createAutoscroll` 使用 `beginProgrammatic`）。目前所有会让滚动范围缩小的路径（pill 卸载、面板/composer 尺寸变化、窗口 resize）都伴随被观察元素尺寸变化，RO 在 paint 前把 `lastScrollTopRef` 修正为钳制后的值，因此未发现可复现的误释放；若后续出现不改变被观察元素尺寸的滚动钳制，可再考虑显式标记或 `overflow-anchor` 处理。

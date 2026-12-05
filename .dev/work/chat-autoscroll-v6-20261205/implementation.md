# Implementation：V6 chat 流式自动跟底修复

日期：2026-12-05
基线：`3748077`
验证档：`focused`

## 实际改变

- `webapp/src/v6/chat/ChatScreen.tsx`：
  - 用同步 `followTailRef` 记录尾部意图，`onScroll` 依据滚动方向与尾部距离更新；用户上滚立即释放跟随。
  - `useLayoutEffect` 在每次 rows/pending/busy 提交后、绘制前滚到底部。
  - `ResizeObserver` 观察 transcript 容器和 `transcript-inner`，覆盖流式文本、图片/Markdown 布局、composer/question 面板导致的尺寸变化；程序滚动不会解锁。
  - `atBottom` 同时要求 `followTailRef`，1–39px 的轻上滚也会显示 `scroll-latest`，不会出现“已释放但无回尾按钮”的死状态。
  - 切换 project/session 时重置同步跟随意图并滚到新会话尾部，避免上一会话的上滚状态泄漏。
  - `followTail()` 统一处理提交新输入和“回到最新”；`scroll-latest` 使用平滑滚动，但同步先标记跟随。
- 新增 `browser/v6-scroll-follow.spec.ts`：真实 V6、`slow_text` stub，每帧采样内容增长与尾部距离；覆盖流式跟随、24px 轻上滚释放与持续增长、`scroll-latest` 回尾。

## TDD / 复现证据

修复前同一浏览器回归在旧代码上失败，记录了大量增长帧的尾部距离（示例）：

```text
+ 432, + 454, + 477, ... + 1193
```

修复后：

```text
browser/v6-scroll-follow.spec.ts (1 test) 1 passed
```

## 执行检查

- `npx playwright test browser/v6-scroll-follow.spec.ts`：**1/1 passed**
- `npm --prefix webapp test -- test/v6-chat-live.test.tsx test/v6-transcript.test.ts test/v6-slot-bound.test.ts`：**3 files / 13 tests passed**
- `npm --prefix webapp run typecheck`：通过
- `npm run build`：通过（web-static）
- 独立 Test：**passed**；真实 Chromium 采样 58 个增长帧 0 个尾部违规；24px 轻上滚后内容继续增长且 scrollTop 不动、scroll-latest 可见，点击后 gap 回到 0。

## 边界

- 只修 V6；classic 继续使用现有 `createAutoscroll`，未共享 V6 外部 import。
- 不改变用户上滚后的阅读位置；只有用户回到尾部、点击 `scroll-latest` 或提交新输入才恢复跟随。
- 未跑全量 webapp/服务端套件（focused）；未在 Linux/其他浏览器复跑。
- ResizeObserver 语义依赖现代浏览器；现有 V6 目标环境已使用 ResizeObserver 兼容的 Chromium。

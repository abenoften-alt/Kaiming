# Settlement：V6 chat 流式自动跟底修复

日期：2026-12-05
基线：`3748077`
验证档：`focused`
状态：实现、独立 Review、独立 Test 完成；文档与本次工作记录随提交收口。

## 实际改变

- `kaiming/webapp/src/v6/chat/ChatScreen.tsx`：
  - `followTailRef` 同步记录用户是否仍在尾部；上滚（含 1–39px 轻上滚）立即释放并显示 `scroll-latest`。
  - `useLayoutEffect` 在 rows/pending/busy 提交后、绘制前滚底。
  - `ResizeObserver` 观察 transcript 容器与 `transcript-inner`，覆盖流式文本、异步 Markdown/图片布局、composer/question 面板高度变化。
  - 提交新输入、点击 `scroll-latest` 同步回尾；切换 project/session 重置跟随并回到新会话尾部。
- `kaiming/browser/v6-scroll-follow.spec.ts`：真实 V6 Chromium，每帧采样尾部距离；覆盖流式跟随、24px 轻上滚释放且持续增长、回尾。
- `docs/technicalnew/ui-design.md`：新增“转录跟底”交互契约。
- `docs/technicalnew/validation.md`：新增本工作包证据与边界。

## 验证

- 旧代码上新增浏览器回归失败，出现大量增长帧尾部距离（432、454…1193），复现用户报告。
- 修复后：`browser/v6-scroll-follow.spec.ts` **1/1 passed**。
- 独立 Test：Chromium 58 个增长帧 **0 尾部违规 / max gap 0**；24px 上滚后 900ms 内 height 1846→1981、scrollTop 固定 1281、gap 70→205、pill 可见；点击后 gap 0 并继续跟随。负向控制用错误 gap 期望失败。
- `npm --prefix webapp test -- test/v6-chat-live.test.tsx test/v6-transcript.test.ts test/v6-slot-bound.test.ts`：**3 files / 13 tests passed**。
- webapp typecheck、`npm run build` 通过；独立 Review 首轮 P2 已修并复审 **passed**。
- 详见 `implementation.md`、`review.md`、`test-independent.md`。

## 未解决 / 边界

- 只修 V6；classic 的 `createAutoscroll` 未改动。
- 未跑全量 webapp/服务端套件（focused）；未在 Linux/Firefox/WebKit、后台标签节流或真实外部模型输出下复跑。
- session/project 切换、异步图片/Markdown/panel resize 已静态实现，浏览器探针未逐项驱动。
- ResizeObserver 依赖现代 Chromium；现有 V6 目标环境满足。
- `docs/technicalnew/gap-register.md` 的用户未提交改动未触碰。

## 生效前提

前端修复需先 `npm --prefix kaiming run build`，再重启/刷新工作台使用新的 web-static。

## 完成条件

Plan、实现、独立 Review/Test、文档、结算与提交一并保存；提交后本工作包收口。

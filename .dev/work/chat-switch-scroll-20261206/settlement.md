# 结算：V6 切换运行中会话的滚动抖动

日期：2026-12-06
基线：`1a76b2e`
验证档：`focused`
状态：实现、两轮独立 Review、两轮独立 Test、文档与提交完成。

## 结论

修复已交付。切换到带长历史和等待问题的运行中会话时，浏览器因装入更短快照/内容变短而把 `scrollTop` 钳制到新的最大值；旧逻辑把这个 clamp 当成用户上滚，释放尾部跟随，`scroll-latest` 随后自增高并停留。现在只释放“向上且仍未到尾部”的滚动；落在尾部的 clamp 保持跟随，并保留旧的向下近尾部恢复规则。

## 实际改变

- `kaiming/webapp/src/v6/chat/ChatScreen.tsx`
  - `onScroll` 计算 `gap`、`atEnd = gap < 1`、`goingUp`/`goingDown`。
  - `goingUp && !atEnd` 才释放跟随；`atEnd` 或 `goingDown && atTail` 恢复跟随。
  - `atTail = gap < 40` 继续只负责 1–39px 轻上滚时显示 `scroll-latest`。
- `kaiming/browser/v6-scroll-switch.spec.ts`（新增）
  - A/B 两会话各 80 行长历史；B 停在 `question` 卡片。
  - 从点击 B 之前开始逐帧采样，面板可见后再采 2s；每帧断言 gap≤1 且无 `scroll-latest`。
  - 负向控制：上滚 120px 仍出现按钮；点击后回尾。
- `docs/technicalnew/ui-design.md` 转录跟底行补“切换装入更短快照/内容变短的钳制不是用户上滚”。
- `docs/technicalnew/validation.md` 增加 2026-12-06 验证条目。
- `.dev/work/chat-switch-scroll-20261206/`：Plan、Implementation、Review、独立 Test。

## 验证

- `npx playwright test browser/v6-scroll-follow.spec.ts browser/v6-scroll-switch.spec.ts`：**2/2 passed**（最终工作区）。
- `npx playwright test browser/v6-scroll-switch.spec.ts --repeat-each=3`：**3/3 passed**；4/4 次修复态运行采样 0 帧 `pill`/`gap>1`。
- 旧条件 bundle（仅把 onScroll 恢复为 `top < last - 1`）上同一断言：**120 帧 / 60 个 pill 帧，首坏帧第 1 帧**，稳定红灯；当前 bundle 0 坏帧。
- `npm --prefix webapp test -- test/v6-chat-live.test.tsx test/v6-transcript.test.ts`：**2 files / 12 tests passed**。
- `npm --prefix webapp run typecheck`：通过。
- `npm run build`：通过；最终 bundle `index-DMcIowzP.js` 与工作区源码一致。
- 真实运行中会话（本机 4173）补充采样：修复前 724 帧中 717 帧 pill，最后 gap=46；修复后最终 gap=0。真实 data 的早期布局帧不计入 harness 验收。

## 独立 Review / Test

- Review 两轮 **passed**，无阻塞项；非阻塞项中“钳制机制注释错误、向下恢复跟随、采样窗口前移、清理 catch”均已修，另有 delta passed。报告 `review.md`。
- 独立 Test 两轮 **passed**。真实 Chromium 独立探针：切换 clamp 1377→0 被忽略、125 帧 0 pill/0 gap>1；wheel -120 后 gap166/pill1 且故意错误期望失败；点击回尾稳定。旧 bundle 证伪 60 帧 pill。报告 `test-independent.md`。

## 生效

前端构建已刷新到 `kaiming/web-static/`；浏览器重新加载页面即可，无需重启 Kaiming Server。若浏览器有旧 chunk，强刷一次。

## 提交

`ac7c231 fix: keep v6 chat pinned after session switch clamps`（8 个交付文件：ChatScreen、浏览器回归、ui-design、validation、Plan/Implementation/Review/Test）。

## 完成条件

行为验收、独立 Review、独立 Test、文档与提交完成。残余边界：project 切换、clamp 落点 `gap>0`、面板关闭、缩放/分数 `scrollTop`、1px 上滚未实测；classic 壳未改。focused 档未跑全量套件。

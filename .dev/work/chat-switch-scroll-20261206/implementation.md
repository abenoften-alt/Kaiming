# 实现：V6 切换运行中会话的滚动抖动

日期：2026-12-06
基线：`1a76b2e`
验证档：`focused`

## 实际改变

- `kaiming/webapp/src/v6/chat/ChatScreen.tsx`
  - `onScroll` 同时计算 `gap` 与 `atEnd = gap < 1`。
  - 只有“top 变小且仍未到尾部”才把 `followTailRef` 置 false。
  - 落在尾部的滚动（浏览器因容器缩小/内容变短钳制 scrollTop）保持跟随。
  - `atTail = gap < 40` 继续只负责 1–39px 轻上滚时显示 `scroll-latest`。
- `kaiming/browser/v6-scroll-switch.spec.ts`（新增）
  - 两会话各 80 行长历史；目标会话停在 `question` 卡片。
  - A → B 切换后、问题面板可见起逐帧采样 2s：每帧 gap≤1 且无回尾按钮（终态断言不能稳定区分旧代码的瞬时 pill）；再向上滚 120px 断言按钮出现；点击后回尾。
- `docs/technicalnew/ui-design.md` 转录跟底行补“容器/内容钳制到尾部不是用户上滚”。

## 复现与修复对照

旧代码切到目标会话后：

```text
h=1872 c=495 top=1377 gap=0      // A 尾部
h=168  c=168 top=0    gap=0      // 问题卡出现，容器缩小
h=208  c=168 top=0    gap=40 pill=1  // 跟随释放，pill 自增高后卡住
```

新代码同一路径：

```text
SUMMARY {"firstContent":0,"maxGapAfterLoad":0,"last":{"top":0,"h":168,"c":168,"gap":0,"pill":0}}
```

真实运行中会话（本机 4173，修复前基线）回归采样：

- 修复前：724 帧中 `pillFrames=717`，最后 gap=46、pill 常驻。
- 修复后：同一切换 `pillFrames=2`，最终 gap=0；其余帧在尾部。

## 执行检查

- `npx playwright test browser/v6-scroll-follow.spec.ts browser/v6-scroll-switch.spec.ts`：**2/2 passed**。
- `npx playwright test browser/v6-scroll-switch.spec.ts --repeat-each=3`：**3/3 passed**；采样从点击前开始，4/4 次修复态运行 0 帧 pill/gap>1。
- 旧条件 bundle（仅把 onScroll 恢复为 `top < last - 1`）上强化回归 **120 帧 / 60 pill 帧，首坏帧第 1 帧**，稳定红灯；当前 bundle 0 坏帧。
- `npm --prefix webapp test -- test/v6-chat-live.test.tsx test/v6-transcript.test.ts`：**2 files / 12 tests passed**。
- `npm --prefix webapp run typecheck`：通过。
- `npm run build`：通过（web-static 已由本轮构建刷新）。

## 风险

- `gap < 1` 是浏览器整数 scrollTop 的尾部判据；用户滚动 1px 会形成 gap≥1 并释放。
- 用户真实上滚后仍由 `scroll-latest` / 新输入恢复；未改数据层或 classic。
- 本轮是 focused，不跑全量浏览器/服务端套件。

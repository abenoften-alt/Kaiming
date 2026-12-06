# V6 切换运行中会话的滚动抖动修复

日期：2026-12-06
基线：`1a76b2e`（工作区含本轮 P2/P3 提交后的 HEAD）
验证档：`focused`（ChatScreen 局部滚动行为 + 一条真实浏览器路径）
状态：实现、两轮独立 Review、独立 Test、结算完成；聚焦档，未跑全量。

## 目标

修复 V6 在切换到“运行中且有等待问题”的会话后，切换装入更短快照/内容变短使浏览器把 `scrollTop` 钳制到新最大值，被误判为用户上滚，导致尾部跟随释放、`scroll-latest` 闪现并停留的问题。

## 复现

真实 V6 + stub 模型：

1. 会话 A 有长历史；会话 B 也有长历史并停在 `question` 卡片。
2. 从 A 切到 B：问题卡出现，`.transcript` 的 clientHeight 从 495 缩到 168，浏览器把 `scrollTop` 从 A 的尾部钳回 0。
3. 该 scroll 事件满足 `top < lastScrollTop`，旧代码将 `followTailRef` 置 false；B 内容 208px、视口 168px，`scroll-latest` 出现后把差距固定在 40px。
4. 面板停止变化后画面停在“离底部 40px + 回尾按钮”，即用户看到的抖动后停止。

复现脚本采样（修复前）：

```text
h=1872 c=495 top=1377 gap=0      // A 尾部
h=431  c=431 top=0    gap=0      // 切换后短暂布局
h=168  c=168 top=0    gap=0      // 问题卡出现，容器缩小
h=208  c=168 top=0    gap=40 pill=1  // 跟随已释放，pill 自增高度后卡住
```

## 根因

`onScroll` 只按 `top < lastScrollTop` 判定“用户上滚”，无法区分：

- 用户真的向上滚动（离开尾部，gap > 0）；
- 浏览器因容器变矮或内容变短把 `scrollTop` 钳制到新的最大值（刚好在尾部，gap = 0）。

问题卡出现属于后者。释放跟随之后，`scroll-latest` 作为滚动内容的一部分再增加高度，gap 变成 40px，状态无法自行恢复。

## 修复

在 `kaiming/webapp/src/v6/chat/ChatScreen.tsx`：

- 计算 `gap` 与 `atEnd = gap < 1`。
- 只有 `top < lastScrollTopRef.current - 1` **且不在尾部** 才释放跟随。
- 落在尾部（无论 top 是否因 clamp 变小）保持/恢复跟随。
- 保留 `atTail = gap < 40` 只用于 `scroll-latest` 的 1–39px 上滚可见性。

不改变：用户真实上滚仍立即释放；点击回尾、提交新输入仍恢复跟随；数据层、classic 壳和滚动容器结构不动。

## 范围

- `kaiming/webapp/src/v6/chat/ChatScreen.tsx`
- `kaiming/browser/v6-scroll-switch.spec.ts`（新增）
- 文档：`docs/technicalnew/ui-design.md` 的 V6 滚动契约补一句“布局钳制不等于用户上滚”
- 工作记录：`.dev/work/chat-switch-scroll-20261206/`

## 不做

- 不把 `scroll-latest` 移出滚动内容（另一次结构改动；本轮用钳制判定解决）。
- 不改 classic `createAutoscroll`。
- 不跑全量套件（focused）。

## 验收

- 切到带长历史和等待问题的运行中会话后 2s：`.transcript` gap = 0，`scroll-latest` 不存在。
- 同一视图向上滚 120px：`scroll-latest` 出现。
- 点击 `scroll-latest`：按钮消失，gap ≤ 1。
- 既有流式跟随回归仍通过。

## 验证

- 新增 `browser/v6-scroll-switch.spec.ts`，在旧代码上失败（gap 40 / pill 1），修复后通过。
- `npx playwright test browser/v6-scroll-follow.spec.ts browser/v6-scroll-switch.spec.ts`
- `npm --prefix webapp run typecheck`
- `npm run build`

## 风险

- `gap < 1` 是浏览器整数滚动位置的尾部判据；用户滚动 1px 仍会形成 gap≥1 并释放，不影响既有 24px 上滚验收。
- 若未来出现“容器变小且内容仍长”的钳制，落点不在尾部（gap>0）时仍会释放；这是当前可观察行为，需要新的复现再扩大规则。

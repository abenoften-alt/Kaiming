# 独立 Review：移动端 v6 兼容层

日期：2026-12-06
执行者：独立 Review agent（不读开发聊天）
最终结论：**pass**

## 首轮 needs_fix

1. **移动账本未限高**：`.ledger-sheet` 只设宽度，`.ledger` 无高度，长账本内容超出视口且内部不滚动（390×844：ledger 1036px，progress scroller 850/850）。已修为 `.ledger-sheet` flex + `height:100%`、`.ledger` `height:100%; min-height:0`。
2. **移动 `.hd` 压坏 Files header**：`≤820px` 的 `.hd { height:48px }` 同时命中 `.hd.fv-header`，在 360/390/560 把三行 header 压到 52px，工具行覆盖文件树 26px。已把规则收窄为 `[data-testid="v6-chat-header"]`；Files header 恢复 93px，body 从 93px 开始。

## 复审

- 高 8 阶段/8 成员账本：390×844 sheet/ledger 796px，progress scroller 538/850，可滚动；conditions footer 底部 844；430×932 同样有界；768 内容适配。
- Files header 360/390/560 为 93px，`.fv-tools` 结束 85，`.fv-body` 从 93 开始；768/820 保持 52px。
- 抽屉 close `autoFocus` 与 Escape 关闭通过；改名输入 Escape 不再关闭抽屉（`defaultPrevented` 守卫）；`navOpen` 跨 820 复位；无项目时菜单仍能打开带“添加项目”的抽屉。
- 底栏独立 `aria-label`；context chip 摘要 10px、24px 占用条不收缩，360/390 不压住账本按钮。
- 桌面 >820 无回归；桌面 16/16 通过。821–1279 平板账本仍保持既有 364px 右侧抽屉，移动限高不影响。

## 检查

- `npm --prefix kaiming/webapp run typecheck` pass
- build 新鲜度确认（web-static 晚于源文件）
- `browser/v6-mobile.spec.ts` 2/2
- `browser/v6-html.spec.ts` + `v6-scroll-follow.spec.ts` + `v6-scroll-switch.spec.ts` 16/16

## 非阻塞 / 未覆盖

- 320px 聊天 header 仍可能裁掉账本按钮（低于 390 验收下限）。
- 真实 iOS Safari 键盘、真实 worktree/residual 卡片、成员全屏聊天未驱动。
- 821–1279 平板账本仍为既有 auto-height 行为，本补丁只处理手机会话。

# Review · v6 Git 工作区入口视觉修正

- Task: `v6-workspace-entry-20261201`
- Verdict: **passed**
- Scope: `styles.css`、`ProjectRail.tsx`
- Profile: `visual`；Review 独立读取 diff、原型与截图，未读开发聊天，未修改源码或数据。

## 结论

无阻塞问题。下划线已移除，入口卡片与原型几何一致，active 状态和点击行为未变。

## 证据

- `.v6 .rail-footer a` 的 `text-decoration:none`（0,2,1）覆盖 UA 下划线；hover/`.on` 均未重新加装饰。截图中两行文字下无连续深色下划线；3× 放大确认干净卡片。
- `.v6 .rail-footer a.on`（0,3,1）仍高于新规则，workspace 路由的 `on` 与 `aria-current` 正常。
- 原型 footer 链接为 `margin:0 2px;padding:8px 10px;gap:8px;border-radius:6px;text-decoration:none;background:var(--sf);box-shadow:0 0 0 1px var(--ln)`，外层 `padding-top:10px`；本次值与之一致。截图测量卡片 x≈10、w≈227、h≈56，位于分隔线上方 10px，rail 右侧留 3px。
- 宽度构成 248−16（rail padding）−1（border）−4（margin）=227，没有新增固有宽度；390 不产生横向溢出。
- `ProjectRail.tsx` 只改分支符号 13→12px、`--fg`；href/onClick/aria-current 未动。CSS 只改两条 footer 规则，颜色走 `--sf`/`--ln`，dark 模式一致。
- 截图时间晚于源码，反映最终状态。

## 非阻塞、既有

- footer 右侧 chevron 仍继承 `--fg`，原型是 `.f3` 灰色；本 diff 未触及，记录为后续细节。
- 有残留数时 badge 的尺寸/字号与原型略有差异（既有）。

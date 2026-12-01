# v6 Git 工作区入口视觉修正 Implementation

- Task: `v6-workspace-entry-20261201`
- Profile: `visual`

## 改动

- `styles.css`：`.rail-footer` 顶部间距 8→10px；`.rail-footer a` 增加 `margin:0 2px`、`padding:8px 10px`、6px 圆角、`--sf` 底、`--ln` 1px 外框与 `text-decoration:none`，对齐原型 `01-chat.html` 的入口卡片。
- `ProjectRail.tsx:134`：分支符号从 13px 改为 12px 且使用 `--fg`，与原型一致。
- 路由、点击行为、宽度和文本不变。

## 证据

- `npx tsc --noEmit`、`npm --prefix webapp run typecheck`、`npm --prefix webapp run build` 通过。
- 1568 实测 `.rail-footer a`：`x=10 y=813.015625 w=227 h=55.98`，`textDecoration=none`，padding `8px 10px`，margin `0 2px`，背景 `rgb(255,255,255)`，外框 `0 0 0 1px rgb(224,227,232)`。
- 390 实测 `body.scrollWidth=doc.scrollWidth=390`，rail 248，footer link 227，无横向溢出。
- 截图：`rail-footer-1568.png`。

## 边界

- 仅修正左栏 Git 工作区入口；Git 历史/分支图是讨论项，未实现。
- 未改页面宽度、RPC、状态或权限。

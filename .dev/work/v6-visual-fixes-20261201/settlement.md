# v6 视觉修正 settlement

- Task: `v6-visual-fixes-20261201`
- Plan: `.dev/work/v6-visual-fixes-20261201/plan.md`
- Implementation: `.dev/work/v6-visual-fixes-20261201/implementation.md`
- Review: `.dev/work/v6-visual-fixes-20261201/review.md`（独立 `V6VisualReview`，`passed`）
- Verification profile: `visual`；按 profile 不设独立 Test、不跑全量套件，使用真实浏览器截图与类型/构建检查。
- Completion gate: 待本次提交完成。

## 稳定事实

- 顶栏设置入口现在使用 8 齿齿轮轮廓 + 内圆的 `gear` 图标；按钮的 aria-label/title“设置”、点击路由与 `data-testid` 未变。
- 248px 项目左栏的会话行：标题一行；Task id/状态/工作区一行。task id 最长 72px 后省略，完整值在 `title`；状态自适应收缩；分支最长 76px 后省略。`t-b7341fb55934` 不再在连字符处换行。
- 设置页桌面：根节点不再带 `row`；`.stg-shell` 自己建立 `display:flex; gap:8px; align-items:stretch`，从顶栏下沿铺满视口。左栏 264px，main 顶部对齐。
- 设置页 390px：左栏变横排、高约 51px；head/note 隐藏；tabs 横排；页面无横向溢出。
- 路由、RPC、状态、设置读写与权限均未变。

## 验证

- `npx tsc --noEmit`：通过。
- `npm --prefix webapp run typecheck`：通过。
- `npm --prefix webapp run build`：通过（`index-CtduidGY.css`、`index-BRqxZfu-.js`；仅既有 chunk 体积警告）。
- 1440 浏览器实测：settings shell `x=0 y=48 w=1440 h=852`；rail `w=264 h=852`；main `y=48 h=852`。
- 390 浏览器实测：rail `h=51`；`stg-rail-head/note` 为 `none`；tabs `row`；`body.scrollWidth=390`。
- 会话行实测：行宽 231px，高度 55.8px；标题一行、元数据一行；task id 宽 72px、状态与分支均未换行。
- 截图：`chat-1440.png`、`settings-1440.png`、`settings-390.png`。
- 独立 Review：`V6VisualReview` `passed`，无阻塞项；仅记录两项既有移动端问题（顶栏换行、回到项目只剩箭头）。

## 已知边界

- 390px 顶栏的固定 48px 高度内品牌/运行状态/项目标签仍会换行；本次未改顶栏结构。
- 390px 设置页“回到项目”仍是箭头加文本但文本被横向菜单压缩，属既有移动端布局。
- 未重启 4173；后端无改动，静态构建已更新，刷新页面即可看到本次 UI 修正。

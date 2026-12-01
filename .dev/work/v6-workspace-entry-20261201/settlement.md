# v6 Git 工作区入口视觉修正 settlement

- Task: `v6-workspace-entry-20261201`
- Plan: `.dev/work/v6-workspace-entry-20261201/plan.md`
- Implementation: `.dev/work/v6-workspace-entry-20261201/implementation.md`
- Review: `.dev/work/v6-workspace-entry-20261201/review.md`（独立 `FooterReview`，`passed`）
- Profile: `visual`；无独立 Test、无全量套件，使用类型/构建与实际截图。
- Completion gate: 本次提交完成后生效。

## 稳定事实

- 左栏底部“Git 工作区”不再有下划线；入口是原型中的独立卡片：`margin:0 2px`、`padding:8px 10px`、6px 圆角、`--sf` 底、1px `--ln` 外框。
- 分支符号改为 12px `--fg`；点击、路由、active `.on` 与 `aria-current` 未变。
- 1568 实测卡片 x=10、w=227、h≈56；390 页面无横向溢出。
- 原型来源：`workbench-v6/01-chat.html`。

## 验证

- `npx tsc --noEmit`、`npm --prefix webapp run typecheck`、`npm --prefix webapp run build` 通过。
- 截图：`rail-footer-1568.png`。
- 独立 Review：无阻塞；仅记录既有 chevron 颜色与残留 badge 尺寸差异。

## 已知边界

- 右侧 chevron 仍继承 `--fg`，原型为 `.f3` 灰色；本次未改，记录为后续细节。
- Git 历史/分支图只做了方案讨论，未实现；不改 RPC、数据或页面结构。

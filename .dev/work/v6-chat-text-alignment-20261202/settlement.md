# v6 chat text alignment settlement

- Task: `v6-chat-text-alignment-20261202`
- Plan: `.dev/work/v6-chat-text-alignment-20261202/plan.md`
- Implementation: `.dev/work/v6-chat-text-alignment-20261202/implementation.md`
- Review: `.dev/work/v6-chat-text-alignment-20261202/review.md`（独立 `AlignmentReview`，`passed`；F1 已修正）
- Profile: `visual`（无 Test）
- Completion gate: 本次提交完成后生效。

## 稳定事实

- 顶层 Markdown 列表文字与段落/标题共用 `.msg-body` 左边缘；标记留在左侧 gutter。
- 成员抽屉 20px gutter 放不下外挂数字标记，它的顶层列表保留 22px 缩进；主 chat 不受影响。
- 嵌套列表仍保留 22px 缩进层级，不重叠。
- 只改样式；Markdown 渲染、消息结构、字体、行宽和行为均未改。

## 验证

- typecheck、build 通过。
- 1365px：`p`、`h2`、顶层 `ul/ol`、`li` 内容框均为 `x=304`；长 bullet 换行同边缘。
- 900px：仍为 `x=304`，标记未裁切。
- 实际 Markdown 嵌套列表：顶层 `li x=450.5`、嵌套 `li x=472.5`。
- 截图：`alignment-1365.png`、`alignment-900.png`。
- 成员抽屉合成结构：顶层 `ol` 计算 `22px`，`li` 从内容框内开始，标记不越界。

## 已知边界

- 390px 沿用既有未完成移动端外壳，不是本次范围。
- 未改 classic 页面、Task 账本 Plan 或文件查看器中的 Markdown。

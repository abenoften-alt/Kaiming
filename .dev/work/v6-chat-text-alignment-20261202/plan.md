# v6 chat text alignment Plan

- Task: `v6-chat-text-alignment-20261202`
- Profile: `visual`（纯样式；不改事件、状态、请求或数据，不改共享布局/令牌）
- 依据：用户截图；`src/v6/styles.css` 的 `.msg-body` 与列表规则。

## 现状

`src/v6/chat/Markdown.tsx` 把每个 markdown 文本块渲染进 `.msg-body > div`。CSS 中段落/标题从 `.msg-body` 左边缘开始，而顶层 `ul`/`ol` 有 22px `padding-left`；列表文字因此比正文右移，截图中表现为“整段 chat 流文字没有对齐”。

## 改动

- 顶层列表（`.msg-body > div > ul/ol` 以及可能的直接子列表）取消 22px 左内边距，让列表文字与段落/标题同一起点。
- 列表标记保留在左侧 gutter（默认 `list-style-position: outside`）；嵌套列表仍保留 22px 缩进。
- 不改 Markdown 渲染、消息结构、字体、行宽、tool/think 行。

## 验收

- 1365px 浏览器中，同级段落、标题、顶层无序/有序列表文字共享同一左边缘，标记在左侧 gutter，不遮挡正文。
- 嵌套列表仍比父级多缩进，不重叠。
- 窄屏（约 900px）无标记被裁切或覆盖侧栏。
- typecheck/build 通过；独立 visual Review 通过。

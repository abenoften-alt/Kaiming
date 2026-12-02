# v6 chat text alignment implementation

- Task: `v6-chat-text-alignment-20261202`
- Profile: `visual`

## 改动

`src/v6/styles.css`：顶层列表（`.msg-body` 的直接子列表，及 Markdown 包装的 `.msg-body > div > ul/ol`）取消 22px 左内边距，列表文字与段落/标题共用 `.msg-body` 左边缘；列表标记保留默认 `list-style-position: outside`，落在左侧 gutter。嵌套列表仍沿用原 22px 缩进。成员抽屉只有 20px gutter，顶层列表恢复 22px 缩进，避免高位数字标记被滚动容器裁切。

没有改 Markdown 渲染、消息结构、字号、行宽或任何事件/状态/请求。

## 验证

- `npm run typecheck`、`npm run build` 通过。
- 1365px 实测：同一消息的 `p`、`h2`、顶层 `ol`、顶层 `ul`、`li` 内容框均为 `x=304`；长 bullet 换行后与首行同一左边缘。
- 900px 实测：列表内容仍为 `x=304`，标记未被裁切。
- 实际 Markdown 中嵌套列表：顶层 `li` `x=450.5`，嵌套 `li` `x=472.5`，保留 22px 层级，不重叠。
- 截图：`alignment-1365.png`、`alignment-900.png`。
- 成员抽屉（`.member-body .transcript-inner` 20px gutter）合成结构实测顶层 `ol` 为 `22px`、`li` 从内容框内开始，标记不再越界；主 chat 不受影响。
- 390px 窄屏仍沿用既有未完成的移动端外壳（左栏占 248px），不是本次改动范围；顶层标记仍在内容左侧、未覆盖正文。

# v6 聊天文件链接打开文件页 Implementation

- Task: `v6-chat-file-links-20261201`
- Profile: `focused`
- 决策：导航到现有文件页，不做弹框。

## 实现

- 新增 `src/v6/files/link-target.ts`：v6 自有解析器，支持宿主绝对路径、`file://`、相对路径、外链、锚点、项目外路径；路径末尾 `:24` 解析为 `line: 24`，`AGENTS.md:0` 保留为路径、不伪造行号。`fileHref` 生成 `/v6/files?project=…&task=…&path=…&line=…`。
- 新增 `src/v6/files/file-links.ts`：`useMarkdownFileLinks` 统一处理点击。项目内路径导航文件页；项目外 toast 明确提示；真外链新标签；锚点交还浏览器。
- `chat/Markdown.tsx` 增加可选 `onLink`，只在锚点点击时调用；返回 `true` 时阻止浏览器把宿主路径当路由。
- 接入聊天正文、成员会话、Task 账本 Plan/报告、项目页报告正文。
- `FilesPage` 改用同一解析器，文档内链接带行号时也打开源码并定位；删除页面内重复解析函数。
- 独立 Review 的 F1/F2 已修：相对链接解析回项目根时保留 `.`；`file://localhost/Users/...` 走 URL pathname，不再误判为项目相对路径。

## 证据

- `cd kaiming && npm --prefix webapp test -- v6-link-target.test.ts v6-transcript.test.ts v6-chat-live.test.tsx v6-isolation.test.ts`：4 文件 / 22 用例通过。
- `npm --prefix webapp run typecheck` 通过。
- `npm --prefix webapp run build` 通过。
- 实际 4173/prepdex 已完成会话点击「一级规则」：地址从聊天变为
  `http://127.0.0.1:4173/v6/files?project=p-58ad582e022a&path=AGENTS.md&line=24`，
  文件页标题为 `AGENTS.md`，源码第 24 行为 `## 一级约束：指定原型必须沿用`。
- 截图：`click-agens-24.png`。

## 边界

- 聊天和报告里的相对链接按项目根解析；本次用户路径是宿主绝对路径，文档内链接仍按所在文档目录解析。
- 不改服务器文件接口、字节路由、权限或 classic 页面。

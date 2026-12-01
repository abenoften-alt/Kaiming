# v6 聊天文件链接打开文件页 Plan

- Task: `v6-chat-file-links-20261201`
- Profile: `focused`（链接解析 + 点击路由一个局部行为；不跑全量套件）
- 用户决定：导航到文件页，不做弹框。

## 现状与根因

- 聊天、Plan、报告正文的 Markdown 直接渲染，没有拦截 `<a>` 点击。宿主绝对路径被浏览器当成当前站点路由，例如 `/Users/.../AGENTS.md:24` 变成 `http://127.0.0.1:4173/Users/...`，返回 404。
- v6 `FilesPage` 已支持 `?path=<relative>&line=<n>`，但链接解析器只覆盖路径，不识别末尾 `:24` 行号；且只在文件页自己的 Markdown 里生效。
- 项目契约 U11 要求“唯一全屏查看器”，不做弹框。

## 范围

- 新增 `kaiming/webapp/src/v6/files/link-target.ts`：v6 自有的链接解析，支持宿主绝对路径、`file://`、相对路径、外链、锚点、项目外路径，并把路径末尾 `:24` 解析为 `line: 24`。
- 新增 `kaiming/webapp/src/v6/files/file-links.ts`：把解析结果转成 `/v6/files?project=...&task=...&path=...&line=...` 的导航回调；项目外路径提示，外链新标签。
- `FilesPage` 改用公共解析器；文档内链接若带行号，也定位到源码行。
- `Markdown` 增加可选 `onLink`；聊天正文、Plan、报告、成员会话、项目页报告的 Markdown 接入同一回调。
- 测试：`kaiming/webapp/test/v6-link-target.test.ts`，覆盖绝对/相对/file://、`:24`、外链端口、项目外、无行号。

## 非目标

- 不做弹框或第二套查看器。
- 不改服务器文件读取、字节路由或路径权限。
- 不改 classic 页面。
- 不做 Git 历史。

## 验收

- 聊天中的 `/Users/<project>/AGENTS.md:24` 点击后进入文件页，打开 `AGENTS.md` 源码并定位第 24 行；地址栏是 `/v6/files?project=...&path=AGENTS.md&line=24`，不是 `/Users/...`。
- 相对链接 `docs/a.md:7`、`file://...` 同规则；`https://example.com:8443/x` 保持外链，不把 `:8443` 当行号。
- 项目外路径显示明确提示，不导航到 404。
- 文件页原本的文档内链接行为不回归。
- `npm --prefix webapp run typecheck`、`npm --prefix webapp test -- v6-link-target.test.ts`、`npm --prefix webapp run build` 通过；浏览器点击路径实测。

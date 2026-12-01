# v6 聊天文件链接打开文件页 settlement

- Task: `v6-chat-file-links-20261201`
- Plan: `.dev/work/v6-chat-file-links-20261201/plan.md`
- Implementation: `.dev/work/v6-chat-file-links-20261201/implementation.md`
- Review: `.dev/work/v6-chat-file-links-20261201/review.md`（独立 `LinksReview`，`passed`）
- Test: `.dev/work/v6-chat-file-links-20261201/test.md`（独立 `LinksTest`，`passed`，含真实失败负向控制）
- Profile: `focused`；定向测试、typecheck、build 与一次浏览器路径。
- Completion gate: 本次提交完成后生效。

## 稳定事实

- 聊天、成员会话、Task Plan/报告、项目页报告里的宿主绝对路径与 `file://` 路径在点击时解析，不再让浏览器导航到 `/Users/...`。
- 路径末尾 `:24` 转成 `line=24`；`AGENTS.md:0` 保留原路径，不伪造行号。
- 项目内路径导航 `/v6/files?project=…&task=…&path=…&line=…`，复用现有全屏文件页；项目外路径明确提示；外链新标签；弹框未做。
- `FilesPage` 改用同一解析器，文档内链接也把行号交给源码定位。
- 项目根相对链接保留 `path=.`；`file://localhost/...` 走 URL pathname。

## 验证

- `npm --prefix kaiming/webapp test -- v6-link-target.test.ts v6-transcript.test.ts v6-chat-live.test.tsx v6-isolation.test.ts`：4 文件 / 22 用例通过。
- typecheck、build 通过。
- 浏览器：prepdex 会话点击「一级规则」→ `/v6/files?project=p-58ad582e022a&path=AGENTS.md&line=24`；源码第 24 行为 `## 一级约束：指定原型必须沿用`；无 `/Users/` 请求。
- 负向控制：临时副本移除 `splitLine`，预期断言以 `path:"AGENTS.md:24", line:null` 失败。
- 截图：`test-click.png`、`click-agens-24.png`。

## 已知边界

- 不改 classic `/` 页面；独立 Test 记录 classic FileViewer 对 `AGENTS.md:24` 仍不识别行号，属本次非目标。
- 聊天/报告里的相对链接按项目根解析；文档内链接按所在文档目录解析。
- 不改服务器文件接口、字节路由、权限或弹框形态。

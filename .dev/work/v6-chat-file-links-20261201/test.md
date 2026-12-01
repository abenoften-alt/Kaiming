# v6 聊天文件链接独立测试

- 任务：`v6-chat-file-links-20261201`
- 执行者：`LinksTest`
- 环境：现有 `http://127.0.0.1:4173` 服务，**未重启**；未修改实现源码与项目数据。
- v6 shell：`/v6`（根路径 `/` 是 classic App，`main.tsx` 按 pathname 分流）。测试在 v6 shell 内完成。
- 项目：`prepdex`，`projectId=p-58ad582e022a`，真实路径 `/Users/huyaohua/huyh/work/prepdex`。
- 会话：现有 prepdex 会话，侧栏按钮文本以 `先初始化这个项目` 开头。

## 1. 定向测试与类型检查

仓库根目录没有 `webapp/`，`webapp` 实际位于 `kaiming/webapp`；按实际路径执行：

```bash
cd /Users/huyaohua/huyh/work/aigrouptool
npm --prefix kaiming/webapp test -- v6-link-target.test.ts v6-transcript.test.ts v6-chat-live.test.tsx v6-isolation.test.ts
```

实际结果：

```text
✓ test/v6-link-target.test.ts (6 tests) 4ms
✓ test/v6-transcript.test.ts (5 tests) 7ms
✓ test/v6-isolation.test.ts (3 tests) 45ms
✓ test/v6-chat-live.test.tsx (7 tests) 22ms

Test Files  4 passed (4)
     Tests  21 passed (21)
  Duration  615ms
```

```bash
npm --prefix kaiming/webapp run typecheck
```

实际结果：`tsc --noEmit` 通过，无诊断输出，退出码 0（3.61s）。

补充：按任务原文的 `npm --prefix webapp ...` 从本仓库根目录执行会报：

```text
npm error code ENOENT
npm error path /Users/huyaohua/huyh/work/aigrouptool/webapp/package.json
```

这是路径问题（`webapp` 不存在于仓库根目录），不是测试失败；使用 `kaiming/webapp` 后全部通过。

## 2. 浏览器验收（v6 聊天 → FilesPage）

浏览器 tab 名 `v6links`，未重启服务。流程：

1. 打开 `http://127.0.0.1:4173/v6?project=p-58ad582e022a`。
2. 侧栏存在现有会话按钮，文本为
   `先初始化这个项目，包括 AGENTS.md；这个项目要实现一个prep dex；文档在 docs中，其他文件proto…讨论`
   （class `ss on`）；点击后 URL 保持
   `http://127.0.0.1:4173/v6?project=p-58ad582e022a`，正文出现 `一级规则`。
3. 唯一匹配锚点：
   ```html
   <a href="/Users/huyaohua/huyh/work/prepdex/AGENTS.md:24">一级规则</a>
   ```
   点击前 URL：`http://127.0.0.1:4173/v6?project=p-58ad582e022a`。
4. 点击该锚点后实际 URL：
   ```text
   http://127.0.0.1:4173/v6/files?project=p-58ad582e022a&path=AGENTS.md&line=24
   ```

解析后的地址栏参数：

```json
{
  "pathname": "/v6/files",
  "project": "p-58ad582e022a",
  "path": "AGENTS.md",
  "line": "24",
  "task": null
}
```

源码行验证（FilesPage 源码视图 DOM）：

```json
{
  "sourceLine24": "## 一级约束：指定原型必须沿用",
  "gutterLine24": "24",
  "line24Exact": true
}
```

页面报告 `48 行 markdown`，`.fv-srcscroll` 的 `scrollTop=226`，第 24 行在可视区域内。

“浏览器没有导航到 `/Users/...`”的证据：

- 最终 `location.pathname` 为 `/v6/files`，`location.href.includes('/Users/')` 为 `false`。
- 浏览器请求列表中没有 URL 含 `/Users/` 的请求；文件内容通过 `/api/v1/rpc` 200 读取。
- 地址栏/页面未出现 404 路由。

截图：`.dev/work/v6-chat-file-links-20261201/test-click.png`（PNG，1800×1125，448723 bytes；显示 AGENTS.md 源码视图，行号 24 为 `## 一级约束：指定原型必须沿用`）。

范围说明：classic `/` 页面点击同链接会打开 classic `FileViewer` 并提示 `AGENTS.md:24 does not exist in this project`；plan 将 classic 页面列为非目标，v6 `/v6` 内的验收通过。

## 3. 反向对照（负向控制，确认测试会因预期原因失败）

临时目录在仓库外：`/tmp/v6-link-negative.gtpFcg`。

```bash
cp kaiming/webapp/src/v6/files/link-target.ts /tmp/v6-link-negative.gtpFcg/link-target.mutated.ts
```

变异（副本第 66 行，原文件 137 行，仅一处）：

```diff
-  const split = splitLine(path);
+  const split = { path, line: null };
```

断言脚本对三个用例做精确 JSON 比较：

```bash
node --experimental-strip-types /tmp/v6-link-negative.gtpFcg/check-link.mjs <module>
```

其中目标断言为：

```js
resolveLink('/Users/me/work/prepdex/AGENTS.md:24', '/Users/me/work/prepdex')
=== { kind: 'project', path: 'AGENTS.md', line: 24 }
```

### 变异副本：失败（预期）

```text
FAIL acceptance-line 24: /Users/me/work/prepdex/AGENTS.md:24
  expected: {"kind":"project","path":"AGENTS.md","line":24}
  actual:   {"kind":"project","path":"AGENTS.md:24","line":null}
PASS external-port: https://example.com:8443/x
  expected: {"kind":"external","href":"https://example.com:8443/x"}
  actual:   {"kind":"external","href":"https://example.com:8443/x"}
PASS outside-host: /etc/hosts
  expected: {"kind":"outside","path":"/etc/hosts"}
  actual:   {"kind":"outside","path":"/etc/hosts"}
1 FAILED
exit=1
```

失败原因正是变异预期：跳过 `splitLine` 后 `:24` 留在路径里，行号为 `null`。

### 未变异源码：通过（对照）

```text
PASS acceptance-line 24: /Users/me/work/prepdex/AGENTS.md:24
  expected: {"kind":"project","path":"AGENTS.md","line":24}
  actual:   {"kind":"project","path":"AGENTS.md","line":24}
PASS external-port: https://example.com:8443/x
  expected: {"kind":"external","href":"https://example.com:8443/x"}
  actual:   {"kind":"external","href":"https://example.com:8443/x"}
PASS outside-host: /etc/hosts
  expected: {"kind":"outside","path":"/etc/hosts"}
  actual:   {"kind":"outside","path":"/etc/hosts"}
ALL PASSED
exit=0
```

### 清理

```bash
rm -rf /tmp/v6-link-negative.gtpFcg
test ! -e /tmp/v6-link-negative.gtpFcg && echo 'temp dir removed'
```

实际输出：`temp dir removed`。仓库内除本报告与 `test-click.png` 外没有测试临时文件。

## 4. 外链与项目外路径

对未变异源码的直接断言结果（同上一节）：

- `https://example.com:8443/x` → `{"kind":"external","href":"https://example.com:8443/x"}`，端口未被误判为行号。
- `/etc/hosts` → `{"kind":"outside","path":"/etc/hosts"}`，不会被当作项目内文件。
- `file:///etc/hosts` 在 `v6-link-target.test.ts` 中同样断言为 `outside`。

`src/v6/files/file-links.ts` 的点击处理与断言一致：

- `external`：`window.open(target.href, '_blank', 'noopener,noreferrer')`，返回 `true`，不改当前页路由。
- `outside`：`toast('该路径不在当前项目内：' + target.path, 'error')`，返回 `true`，不导航。
- `project`：`onNavigate(fileHref(projectId, target.path, target.line, taskId))`。

## 5. 接线抽查（代码阅读）

- `v6/chat/Markdown.tsx`：锚点 click 时调用 `onLink(href)`，返回 `true` 时 `event.preventDefault()`。
- `v6/chat/ChatScreen.tsx`：构造 `openChatLink` / `openTaskLink`，传给 TranscriptView、TaskLedger、MemberChat。
- `v6/project/ProjectPage.tsx`：报告 Markdown 使用 `openReportLink`。
- `v6/files/FilesPage.tsx`：第 5 行导入 `resolveLink`，第 976 行使用同一解析器。
- `v6/files/file-links.ts`：统一生成 `/v6/files?...` 的 `fileHref`。

## 结论

所有必需检查均实际执行并通过：21/21 定向测试、typecheck、v6 会话内真实点击到 `/v6/files?...&path=AGENTS.md&line=24` 且源码第 24 行精确匹配；负向控制按预期失败且未变异源码通过；外链与项目外路径解析正确，浏览器未导航到 `/Users/...` 或 404 页面。

verdict: passed

## 追加复测（边界修复后）

- 背景：相对根路径保留 `.`；`file://localhost/Users/...` 经 URL pathname 解析。
- `npm --prefix kaiming/webapp test -- v6-link-target.test.ts v6-transcript.test.ts v6-chat-live.test.tsx v6-isolation.test.ts`：4 文件 **22 用例通过**（v6-link-target 7 / v6-transcript 5 / v6-isolation 3 / v6-chat-live 7），645ms。新增用例覆盖 `./`、`../` → `{kind:"project", path:".", line:null}`，以及 `file://localhost/Users/me/work/prepdex/docs/a.md:7` → `{kind:"project", path:"docs/a.md", line:7}`。
- 浏览器（4173 未重启，v6 shell `/v6?project=p-58ad582e022a`）：点击现有会话行后，`一级规则` 链接仍到达
  `http://127.0.0.1:4173/v6/files?project=p-58ad582e022a&path=AGENTS.md&line=24`；
  `pathname=/v6/files`，`hrefHasUsers=false`，含 `/Users/` 请求 0；
  源码 gutter 第 24 行为 `24`，`.fv-pre` 第 24 行精确为 `## 一级约束：指定原型必须沿用`。
- 截图 `test-click.png` 已刷新（PNG 1800×1125，448723 bytes，22:40）。
- 未修改实现源码、未重启 4173、未重新构建。

verdict: passed

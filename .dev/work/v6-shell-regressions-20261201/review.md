# v6 三个入口回归修复 · 独立 Review

- Task: `v6-shell-regressions-20261201`
- Reviewer: `V6Review`（独立于实现）
- 日期: 2026-12-01
- 基线: `b96e183` + 工作区
- 方法: 阅读 plan/implementation，`git diff`/`git show` 对比 HEAD，阅读改动文件全文、`fs.browse`/`session.compact` 服务端契约、经典页面的同款压缩入口及相关测试。只读：未重跑 build/typecheck/test，未修改源代码或数据。

## 结论

**无阻塞问题；verdict: passed。** 三项用户回归的验收路径在代码上均成立，实现侧有浏览器证据（`switcher-browse.png`、implementation.md 的 4173 记录）。另有 2 条非阻塞建议（1 条失败回滚边角、1 条 Test 负向控制缺口）和 1 条范围提示。

## WP1 · 项目切换在当前页完成

- 已移除新标签页: `ProjectSwitcher.tsx:83-86` 的行点击只调用 `onOpenProject(project)` + `onClose()`，源码中不再有 `window.open('/v6...')`。全量搜索 `window.open` 只剩外链打开（`v6/files/file-links.ts`、`v6/files/FilesPage.tsx`、`MessageView` 的 `<a target="_blank">` 及 classic 页面），没有 `/v6` 新标签入口；`ProjectRail`/`WorkspacePage`/`WelcomePage` 的项目入口本来就是 `navigate`。
- 所有行（包括当前项目行）都经 App 的 `openProject`: `App.tsx:157` 把 `openProject` 传给 `ProjectSwitcher`，`App.tsx:139` 顶栏 tab 也复用同一回调，行为一致。
- URL 先于 `workspace.openProject` 推进: `App.tsx:97-103` 先记 `previous`、设 `opening.current`、`navigate(hrefOf({view:'chat'}, projectId))`，然后才打开目录。query effect（`App.tsx:70-77`）在这段中间状态下会看到“URL=新项目、state=旧项目”，但 `opening.current === queryProject` 使其直接返回；`workspace` 状态落地后二者相等，同样返回。原先 `openProject` 成功后 `navigate` 的顺序会在这里反向打开旧项目，本次顺序调整确实消除了该竞态。
- 失败回滚: `App.tsx:104-108` 在 catch 中 toast 并 `navigate` 回 `previous` 项目；因为 `workspace.openProject` 只在 `project.open` RPC 阶段失败（`applyProject` 内部已吞掉会话/列表读取错误），此时 `workspace.projectId` 仍是旧项目，回滚 URL 与状态一致。边角问题见非阻塞 F1。
- 浏览器证据: implementation.md 记录 aijuese 切换为当前标签页 `?project=p-bf1ebe130ae4`、未新增 tab；`switcher-browse.png` 中顶栏与左侧 rail 均为 aijuese。

## WP2 · 添加项目恢复目录浏览

- “浏览…”调用既有 `fs.browse`: `ProjectSwitcher.tsx:36-55`，空路径发 `{}`（服务端从用户 home 开始），非空发 `{ path }`；`browseSeq` 让迟到的响应失效，`closeBrowser` 同时作废在途请求并清空 `browse/browseBusy/browseError`（`62-67`）。服务端返回 `{ path, parent, directories }`（`read-methods.ts:161-204`），与本地 `BrowseEntry` 一致。
- 上一级/子目录/使用此目录: `enterDirectory`（`57-60`）处理根 `/` 与普通路径，“上一级”用 `browse.parent` 且根目录禁用（`157`），目录列表逐项列出（`159-167`），“使用此目录”只 `setPath(browse.path)` 再关闭面板（`171`），不调用 `onAdd`/`project.open`。
- 添加仍走原 `project.open`: 表单“添加”按钮逻辑未改，仍是 `onAdd(path.trim())`（`139-149`），App 侧 `onAdd` 为 `workspace.openProject(path)`（`App.tsx:158`）；浏览动作本身只读。
- 状态复位: 取消与成功都经过 `stopAdding`（`69-73`），`closeBrowser` 清空浏览态；弹框关闭即卸载，无残留。失败时保留输入与浏览面板，符合继续修正路径的预期。
- 浏览器证据: implementation.md 记录 picker 从 `/Users/huyaohua` 打开、进入 `.agents`、“使用此目录”回填 `/Users/huyaohua/.agents` 并关闭；`switcher-browse.png` 显示同一面板与目录列表，且项目数未变化（未新建项目）。

## WP3 · 恢复会话手动压缩入口

- 按钮位置: `ChatScreen.tsx:349-357`，位于上下文 chip 之后、账本之前。`TokenChip` 是 `<span className="chip">`（`562-578`），不是可点击控件，新按钮与 chip 相邻但互不嵌套，不存在误点 chip 触发压缩的问题。
- 禁用条件: `ChatScreen.tsx:298-307` 为 `!contextLive || processing/stopping || compactBusy || slot.compacting`；`contextLive = context !== null && context.live`。`title` 分别给出“本进程没有这个会话实例”“会话正在运行，停止后才能压缩”“正在压缩”的原因。与 classic `app/ContextMeter.tsx` 的同款入口禁用集合一致（`!live || running || compacting || busy`）。
- 点击即调用既有 API: `ChatScreen.tsx:282-291` 的 `compactNow` 先置 `compactBusy`，再 `session.compact()`；该 API 就是 `useSession.ts:391-398` 的 `session.compact` RPC（项目/会话来自当前 ref），服务端为 `write-methods.ts:223-236`，未改语义。
- “压缩中…”: 按钮文案由 `compactBusy || slot.compacting` 驱动（`356`），本地请求中与 SSE `compaction_start` 都会显示；成功后 `slot.compacting` 复位。
- 结果文案穷尽: `chat/compact.ts:11-25` 覆盖 `compacted/nothing/busy/recovery/unavailable/failed` 六态；服务端 `CompactionOutcome`（`runner.ts:86-96`、`428-443`）状态集合与 `CompactionResult`（`useSession.ts:22-27`）完全一致，`compacted` 的 `tokensBefore` 服务端恒为 number（`runner.ts:467-472`），`?` 兜底只是防御。`compactNow` 按失败/成功/信息分别 notify，没有枚举值直接暴露给用户。
- 用户可见结果: `session.notify` 落到 `ToastHost`（`App.tsx:151`），符合“显示状态文本”。实现侧浏览器记录确认无实例与运行中两种禁用原因，且未触发真实摘要。

## 测试与构建声明

- `test/v6-compact.test.ts:4-20` 覆盖六种状态文案与 `tokenShort`，包括 `estimatedTokensAfter: null`；未泄漏枚举名。
- 声明的 4 文件 / 17 用例与实际计数一致（v6-compact 2 + v6-chat-live 7 + v6-transcript 5 + v6-isolation 3 = 17）。
- build/typecheck 未由 Review 重跑（角色只读）；实现声明与现有代码结构没有发现矛盾，未发现可利用的反证。
- 缺口: `v6-compact.test.ts` 只测纯函数，未覆盖按钮的入口/禁用/点击门控；实现侧没有任何测试断言“禁用时不调用 `session.compact`”“浏览不触发添加”“行点击不调用 `window.open`”。独立 Test 的负向控制目前不存在（任务目录无 `test.md`），见非阻塞 F2。

## 回归与范围

- 服务端 RPC 语义未改: `fs.browse`、`session.compact`、`project.open` 的 handler 与类型均未在本次 diff 中出现；仅客户端新增调用面。
- classic 页面未改: `src/app`、`src/chat` 无 diff；`app/ContextMeter.tsx` 的手动压缩行为保持原样。
- 改动文件与实现声明一致: `App.tsx`、`shell/ProjectSwitcher.tsx`、`chat/ChatScreen.tsx`、新增 `chat/compact.ts`、`styles.css`、新增 `test/v6-compact.test.ts`，并有相关文档条目 `docs/technicalnew/validation.md`（新增 2026-12-01 记录）。
- 工作区还有与本任务无关的改动/未跟踪内容：`AGENTS.md`（文章工作流文案，mtime 22:57，早于本任务 plan 22:58）、`.agents/`、`Claude outputs/`、`docs/design/workbench-v6/`、`workbench-v6.zip`。它们不属于本次三项回归的修复，交付提交时应排除；`AGENTS.md` 内容还引用了 `.agents/skills/wechat-tech-article/SKILL.md`，与本任务无因果关系。

## 非阻塞问题

### F1 · 失败回滚只恢复项目参数，丢失原视图并多一条历史（P3）

`App.tsx:104-108` 在打开失败时统一 `navigate(hrefOf({ view: 'chat' }, previous))`。如果用户是在 `/v6/settings/models?project=old`、`/v6/files?project=old` 等非 chat 页面点选了另一个项目，失败后会被带到 `/v6?project=old`（chat），而不是原页面；同时成功前的 `navigate` 已 `pushState` 一次，catch 再 push 一次，历史里多出“失败目标 + 恢复”两个条目。三项用户验收不涉及失败路径，故不阻塞；若按 implementation.md“失败恢复旧 URL”的意图，建议恢复完整旧地址并替换而不是新增历史：

```ts
const previousHref = `${window.location.pathname}${window.location.search}`;
opening.current = project.projectId;
navigate(hrefOf({ view: 'chat' }, project.projectId));
void workspace.openProject(project.realPath)
  .catch((error: unknown) => {
    toast(error instanceof Error ? error.message : String(error), 'error');
    opening.current = null;
    navigate(previousHref, { replace: true });
  })
  .finally(() => { opening.current = null; });
```

### F2 · Test 负向控制缺口（P3，Test 阶段必须补）

实现自带测试只验证纯文案，无法证明“禁用即不动作”。按 plan“Test 必须有负向控制”，独立 Test 至少应做一次临时副本反向验证（不得改主源码）：(a) 把 `ProjectSwitcher` 行点击改回 `window.open('/v6?...')`，确认“当前页切换/单 tab”断言失败；(b) 移除 `opening.current === queryProject` 或把 `navigate` 移到 `openProject` 之后，确认换项目不来回跳的断言失败；(c) 去掉浏览面板的只读性（让“浏览…”调用 `onAdd`），确认“浏览不新建项目”断言失败；(d) 让 `compactDisabled` 恒为 false，确认无实例/运行中禁用与“禁用时不调用 `session.compact`”断言失败。当前任务目录尚无 `test.md`，该项仍待补。

### F3 · 浏览错误文案直接透出服务端原文（P3，可选）

`ProjectSwitcher.tsx:49-51` 直接把 RPC 错误 `message` 放进 `.err`，例如 “the directory /x does not exist or cannot be read”；同树的 `WelcomePage` 的 `openBrowser` 会加“读取目录失败：”中文前缀。中文界面里裸英文错误可理解但不是统一风格；不影响功能，可按需统一文案。

## 最终判定

- 阻塞: 无。
- 非阻塞: F1（失败回滚边角）、F2（Test 负向控制缺口）、F3（错误文案一致性）。
- **verdict: passed**

## Addendum — 最终树复核（F1/F3 修复与独立 Test）

- **F1 已修复。** `App.tsx:100` 现在在 `navigate` 前记录完整 `previousHref`（pathname + search + hash），失败分支 `App.tsx:107` 用 `navigate(previousHref, { replace: true })` 恢复原地址。原视图（Settings/Files/Project 等）与哈希都会回来，且 `replace` 用原地址覆盖失败目标的条目，失败目标不再留在历史中（恢复后仅多一个与原页等价的条目，Back 落到同一地址）；`opening.current` 在 catch 与 finally 中复位。此前 F1 的实际问题（丢失原视图、失败目标留在历史）已消除。
- **F3 已修复。** `ProjectSwitcher.tsx:49-51` 的浏览错误现在带“读取目录失败：”中文前缀，与 `WelcomePage` 同款文案一致；`.err` 仍只显示该条错误。
- **F2 已由独立 Test 关闭。** `.dev/work/v6-shell-regressions-20261201/test.md` 的结论为 `verdict: passed`：定向 4 文件 / 17 用例通过，typecheck 退出码 0；负向控制在仓库外临时副本真实失败（把 `compact.ts` 的 `case 'nothing'` 变异为错误文案后 `EXIT=1`，仓库源文件未改、临时目录已清理）。浏览器侧同时验证了：切换在当前标签页完成且页面 targetId 不变、浏览 picker/上一级/子目录/使用此目录且未新建项目、压缩按钮在运行中禁用并给出原因，且未触发真实摘要。该变异目标是结果文案纯函数，按钮/点击门控由浏览器断言覆盖而非变异覆盖——按 plan 的“Test 必须有负向控制”已满足，不再构成缺口。

**最终判定（最终树）：阻塞问题无；先前非阻塞 F1、F3 已修复，F2 的 Test 负向控制已补齐。verdict: passed。**

# Review · v6 导航与成员会话

- Task: `v6-nav-member-chat-20261201`
- Verdict: **passed**（无阻塞、无残留非阻塞代码问题）
- Scope: `ProjectRail.tsx`、`TopBar.tsx`、`TaskLive.tsx`、`TaskLedger.tsx`、`ChatScreen.tsx`、`WorkingLine.tsx`、新 `MemberChat.tsx`、`styles.css`、`browser/v6-html.spec.ts`、`test/v6-chat-live.test.tsx`，以及 `ui-design.md` v6 表、`v6-rebuild.md` §8.1/§8.2、`validation.md`。
- Review 未重跑构建/单测/浏览器套件（focused profile，验证由 Test 负责）。

## 首轮结论与 delta

首轮结论为 **passed**，并记录 3 个非阻塞问题（成员耗时冻结、对话页内切换会话断言空转、归档行缺 `aria-current`）。这三个问题在本轮已全部修复并复核：

1. **成员耗时/阶段实时化**：`ChatScreen.tsx:280-282` 新增 `memberChatMember`，每次渲染从当前 `task.members` 按 `sessionId` 取实时成员；`:491-494` 用其实时 label/phase/expectedKind/member 渲染抽屉。成员结束、开始或跨轮次变化时，`Elapsed` 与头部阶段都随 Task detail 更新；只有成员已从 detail 消失时才回退到打开时的快照（`:282` 的 `?? memberChat.member`），不会出现“已结束仍计时”或“开始后无耗时”。
2. **归档行 `aria-current`**：`ProjectRail.tsx:116` 的归档会话按钮现在带 `aria-current={row.sessionId === workspace.sessionId ? 'true' : undefined}`，与运行中/其他行及文档“当前行 `.on` + `aria-current=true`”一致。
3. **对话页内切换会话的真实断言**：`browser/v6-html.spec.ts:429-433` 先用 `evaluateAll` 找到第一个**未选中**的会话行，点击它，再断言该行获得 `.on` / `aria-current`。这不再是空转：即使点击处理器失效，断言也会失败。

## 已验证的实现点

- 会话点击：`ProjectRail.openSession` = `selectSession` + `onNavigate('/v6?project=…')`；运行中/其他/归档/新建/分支共用同一入口。`navigate()` 对相同 URL 直接返回，因此对话页内切换不重挂载 `ChatScreen`，不丢草稿。
- 菜单激活/焦点：左栏四项 `.ri.on` + `aria-current=page`，Git 工作区 footer `.on` + `aria-current=page`，顶栏 `.project-tab.on` + run 底边 + `aria-current=page`；`styles.css:354-357` 的 `:focus-visible` 覆盖所有 `a`/`button`，键盘可达。
- 成员抽屉：独立 `SessionStream`/`slotReducer`，只读（无 composer/发送/停止/队列）；`TranscriptView` 渲染历史与增量，`WorkingLine subject="member"` 显示“成员运行中”；关闭卸载即 `stream.stop()`；`projectId/sessionId` 变化自动关闭。
- 关闭/隔离：抽屉不再影响主管会话与 Task 轮询；TaskLive/账本成员行为原生 `button`（Enter/Space 可用），报告按钮仍是独立兄弟节点，`onLoadReport` 未受影响。
- 测试负向控制有效：从项目页点击会话（旧实现不导航则 `v6-chat` 不出现）、项目链接 `.on`（旧实现只有“对话”有 `.on`）、键盘 focus outline（旧 CSS 无 `:focus-visible`）、成员抽屉（旧实现无抽屉）均能在旧代码上失败。
- Delta：`MemberChat` 滚动 effect 依赖 `[slot.items, slot.busy]`（跟随流式增量），订阅/重置 effect 仍为 `[rpc, projectId, sessionId]`（不会逐帧重连）；已确认。

## 非阻塞备注（未验证项，非代码问题）

- 浏览器用例只覆盖“项目页→点击会话回对话”；文件页/工作区页共用同一处理器，但无独立用例。
- harness 为单项目，顶栏跨项目 tab 的视觉切换未实测。
- “关闭抽屉后主管转录不变”“抽屉无输入/发送/停止控件”“断流显示重连中”没有直接断言（仅断言“只读”文本）。
- 12/12 浏览器与 161 单测为 implementation/validation 声明，Review 未重跑；交由测试阶段确认。

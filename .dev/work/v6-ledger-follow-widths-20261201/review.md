# Review · v6 进展跟随与大屏宽度

- Task: `v6-ledger-follow-widths-20261201`
- Verdict: **passed**
- Scope: `TaskLedger.tsx`、`MessageView.tsx`、`styles.css`、`project-pages.css`、`files/pages.css`、`settings/settings.css`
- Profile: `broad`；Review 独立读取 diff、截图与生产构建，未读开发聊天，未修改源码或用户数据，未重启 4173。

## 结论

无阻塞问题。生产构建实测符合验收；仅有一个 StrictMode 开发模式下的初始滚动非阻塞问题。

## 证据

- **跟随触发**：effect 依赖只有 `[tab, activeKey, task.taskId]`；`activeKey = taskId + task.phase + active phase + round`。成员耗时/工具/流更新不改变依赖，不会滚动。打开账本挂载、Task 切换（`lastTaskId`）、切回进展（`lastActiveKey=null`）均触发；Plan/报告分支不调度滚动。`activeIndex` 来自 `currentStepIndex`，`stepRefs` 按同一 `flow.map` 索引注册，无错位。
- **居中与边界**：滚动公式为 `scrollTop + 目标偏移 - 半剩余空间`；`Math.max(0, top)` 与原生 `scrollTo` 截断处理末尾阶段（完成态 fixture `scrollTop=192`，当前结算完整可见）。手动滚动在 900ms 抑制窗口外才暂停；只有暂停且存在当前步骤时按钮出现；恢复后重新居中。
- **静态渲染**：render 阶段不访问 `window`；`renderToStaticMarkup` 的账本测试只执行 `currentStepIndex`/`flowOf`，新增类名不破坏断言。
- **宽度**：`.v6 .member-body .transcript-inner`（3 类）仍胜过新增 `.v6 .transcript-inner`（2 类）；1568 下基础 `max-width:720` 保持；≥1600 规则得到 transcript 920 / 正文 824 / composer 800。页面根节点是 `.row.sp` 的 `flex:1` 子项，`max-width` + `margin-inline:auto` 真正居中；项目 1440、文件 1600、工作区 1440、设置 pane 居中、Usage 1280；小屏媒体规则不覆盖这些上限。
- **截图/像素**：1568 账本 x=1505 宽 364；1920 账本 x=1556；项目内容右边界约 1776（1440 居中）；Usage 1280 居中；未出现横向溢出。
- **变更面**：仅本地 follow state/refs 与 CSS；无 RPC/事件/权限/数据变更。

## 非阻塞（开发模式）

- `TaskLedger.tsx:76-79`：dev StrictMode 首次 effect setup 会设置 `lastActiveKey` 并调度 rAF，StrictMode 模拟 cleanup 取消帧，第二次 setup 在 `activeKey === lastActiveKey` 守卫处返回，导致 `npm run dev` 下打开账本的第一次自动滚动丢失。生产构建（4173）不受影响。建议后续把 `lastActiveKey.current = activeKey` 放到 rAF 内，使取消的帧不消费该 key。

# v6 手动压缩对齐旧页面 · 独立 Review

- Task: `v6-compaction-parity-20261202`
- 基线: `7f2c961` + 当前工作区
- 方法: 只读阅读 plan/implementation、旧 `src/app/ContextMeter.tsx`、新 `src/v6/chat/ContextMeter.tsx`、`ChatScreen.tsx`、`styles.css`、`compact.ts` 与测试；对 4173 上已打开页面做只读 DOM/几何核对。未触发真实压缩摘要，未修改源码或数据。

## 结论

**无阻塞问题；verdict: passed。**

读数是按钮、面板内容、禁用集合、六态结果与“无独立压缩按钮”均与旧页面一致；运行中/无实例时入口仍可打开，仅动作禁用并显示原因。CSS 使用独立命名空间，面板高度实测为内容高度，不再受 classic `.ctx-pop` 的 `bottom` 规则影响。会话切换由 `key={sessionId}` 清空面板与旧结果。

## 核对记录

### 1. 入口与独立按钮

- 读数是按钮：`kaiming/webapp/src/v6/chat/ContextMeter.tsx:89-107`，`data-testid="v6-context-meter"`，带模型、占用条、`已用 / 窗口 · 百分比` 与 `▾`；点击切换面板。
- 独立压缩按钮已消失：`ChatScreen.tsx:322-329` 只渲染 `ContextMeter`；全文无 `compactBusy`/`compactNow`/`TokenChip`，`data-testid="v6-compact"` 仅出现在面板内部（`ContextMeter.tsx:118-127`）。
- 入口传参完整：`context={session.slot.context}`、`activity={session.slot.busy}`、`compacting={session.slot.compacting}`、`onCompact={session.compact}`（`ChatScreen.tsx:325-328`）。
- 4173 已打开页面上，头部无第二个压缩按钮；读数按钮存在，面板默认关闭。

### 2. 面板内容与禁用/原因

- 面板（`ContextMeter.tsx:108-131`）显示 `上下文`、`已用`、`窗口`、`占比`、`自动压缩`、估算说明、`立即压缩`；与旧页面字段对应。
- 禁用集合（`ContextMeter.tsx:62-71`）：`!context.live || processing/stopping || compacting || busy`，与旧页面 `src/app/ContextMeter.tsx:84-91` 完全一致。
- 读数按钮本身不禁用（`ContextMeter.tsx:89`），所以运行中/无实例时仍可打开面板；动作禁用并给出 `会话正在运行，停止后才能压缩` / `本进程没有这个会话实例，不能压缩`（`ContextMeter.tsx:65-69`）。`compacting` 时额外显示 `正在压缩`，旧页面只靠按钮文案，属于更明确的提示，不影响行为。
- 4173 页面实测：live 会话 `257k / 1.0M · 25.7%`，面板打开，`立即压缩` enabled；无实例 disabled 与原因来自同一分支。

### 3. 六态结果

- `kaiming/webapp/src/v6/chat/compact.ts:11-26` 穷尽 `compacted/nothing/busy/recovery/unavailable/failed`，未泄漏枚举名；`test/v6-compact.test.ts:11-19` 覆盖六态。面板用 `compactOutcome` 展示（`ContextMeter.tsx:73,129`），旧页面同款文案路径。
- 手动请求仍走既有 `session.compact`（`data/useSession.ts:391-398`），未改服务端语义；本次未调用真实摘要模型。

### 4. 会话切换与状态清理

- `ChatScreen.tsx:323` 的 `key={sessionId}` 使 `ContextMeter` 在会话切换时重新挂载，`open/busy/result`（`ContextMeter.tsx:27-29`）随之清空；再次打开面板不会看到上一会话的结果。

### 5. CSS 与布局

- `styles.css:94-101` 使用 `.v6 .v6-ctx-pop`，与 classic `.ctx-pop`（`theme/base.css:243-288`）不同名，`bottom` 规则不会命中；面板仅设 `top/right/width`，没有 `bottom`/`height`，实测高度约 209px，为内容高度。
- 面板未 portal，但实测在 `.km { overflow:hidden }` 内仍正常显示（fixed 元素不被祖先 overflow 裁剪，且祖先无 transform/filter）；不是阻塞问题。
- 已知差异（不阻塞）：窗口缩写沿用 v6 `tokenShort`（`1.0M`），旧页面为 `1M`；自动压缩行标签用 plan/implementation 约定的 `自动压缩`（旧页面 catalog 为 `Pi 兜底压缩`），两者不影响功能与验收。

### 6. 范围

- 服务端 `session.compact`、自动压缩设置、项目切换、目录浏览、文件链接均无 diff。
- `AGENTS.md`、`.agents/`、`docs/design/workbench-v6/`、`Claude outputs/`、`workbench-v6.zip` 与本任务无关，不属于本次实现。
- 新增 `kaiming/webapp/src/v6/chat/ContextMeter.tsx` 当前为未跟踪文件，交付时需显式纳入提交。

## 非阻塞问题

### F1 · 新组件缺少自动化交互覆盖（P3）

`test/v6-compact.test.ts:4-20` 只覆盖纯函数文案；没有任何测试断言“运行中/无实例时面板仍可打开、动作 disabled 且原因可见”“禁用点击不调用 `session.compact`”“空闲 live 时可调用”“`key={sessionId}` 清空旧结果”。当前仅靠 implementation.md 的手工/浏览器记录。建议补一个组件或浏览器用例，用 stub `onCompact` 验证上述门控；这不是本任务的阻塞条件。

### F2 · 新增文件未跟踪，交付需纳入（P3，交付卫生）

`ContextMeter.tsx` 是本次唯一的新源码文件，但 `git status` 显示为 `??`。若按 `git diff`/已跟踪文件交付会漏掉该文件并导致 `ChatScreen` import 失败；提交前需 `git add kaiming/webapp/src/v6/chat/ContextMeter.tsx`，同时排除工作区里无关的 `AGENTS.md`、`.agents/`、`docs/design/workbench-v6/`、`Claude outputs/`、`workbench-v6.zip`。

### F3 · 读数按钮的可访问名称退化为固定文案（P3）

`ContextMeter.tsx:95` 的 `aria-label="上下文占用与手动压缩"` 覆盖了按钮内可见的模型/已用/窗口/占比；旧 `src/app/ContextMeter.tsx:155-179` 的 `aria-label` 是包含读数与自动压缩状态的完整标题，并在 `.ctx` 上提供 `role="meter"`/`aria-valuenow`。屏幕阅读器现在必须先打开面板才能听到数值。建议用与旧页面相同的完整标题作为标签，并在读数 span 上加 meter 语义；不影响功能。

### F4 · 面板固定在 global TopBar 下方，覆盖右侧账本顶部（P3，可选）

`styles.css:98` 的 `top:56px` 是 48px 全局顶栏下方 8px，而不是 52px 会话头栏（y=48-100）下方。实测 1440/1800 宽度面板位于会话头栏右侧，不遮挡读数/账本按钮，但覆盖右侧账本面板顶部约 44px；1200 宽度面板起点为 x=844、头栏右边界 828，仍不压住头栏控件。若设计意图是“会话头栏下方展开”，应使用 `top:100px` 或按触发按钮几何定位；若只是顶栏弹出的浮层，可视为可接受样式。

## 最终判定

- 阻塞: 无。
- 非阻塞: F1（测试覆盖）、F2（未跟踪新文件/交付）、F3（可访问名称）、F4（面板定位可选）。
- **verdict: passed**

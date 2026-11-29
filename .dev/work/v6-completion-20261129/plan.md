# v6 完善波次

日期：2026-11-29  
状态：实施中  
验证档：`broad`  
原因：覆盖会话生命周期、多问题交互、流式转录与附件共享链路，属于公共 UI 行为与多个页面共同依赖。

## 用户决定

- 必须本轮做：会话管理、多问题卡可行方案、全面流式渲染优化、附件体验。
- 暂缓：Worktree 文件字节路由、待办“实施/讨论”预填、i18n、深色逐页设计。
- i18n 由用户在功能完备后统一通知更换。
- 深色放到最后。

## 目标

1. 左栏会话行具备完整生命周期动作：改名、分支、归档/恢复、清理；恢复检查可见且清理有二次确认。
2. 多个“等你回答”卡同时出现时，只有明确的活动卡响应键盘；其他卡可点击处理，不误答。
3. 流式渲染覆盖 Pi 事件的文本、思考、工具、图片、文档、错误、中断与重连；复杂内容不丢块、不重复、不乱序。
4. 附件支持选择与粘贴、消息内图片/文档展示、移除、上限与错误反馈。
5. classic 页面与后端业务语义不变。

## 范围

### 允许

- `webapp/src/v6/**`
- v6 专用 API/SSE 客户端
- v6 测试与截图证据
- 必要时新增纯前端组件/工具
- 只读调查 Pi 事件类型

### 禁止

- 不 import classic UI。
- 不改后端业务语义。
- 不实现 Worktree 原始字节路由扩展。
- 不接 i18n catalog。
- 不做深色逐页设计。
- 不实现待办预填。

## 实现契约

### 会话管理

- 左栏每个会话行悬停/键盘聚焦时展开动作。
- 动作：
  - 改名：调用 `session.rename`，使用当前 revision。
  - 分支：调用 `session.fork`，成功后切到新会话。
  - 归档/恢复：调用 `session.archive`，`archived: true/false`。
  - 清理：调用 `session.cleanup`，必须二次确认；成功后从列表移除并清空当前选择。
- 恢复检查：选择会话时调用 `session.recovery.inspect`，有 interrupted/pending 输入时在会话标题栏下方显示检查结果与后续入口。
- busy、空会话、非 chief 等服务端拒绝直接显示服务端原因；不伪造成功。
- 清理仅使用当前服务端 revision；VERSION_CONFLICT 后刷新列表并提示重试。

### 多问题卡

- ChatScreen 内维护 `activeInteractionId`。
- 默认取最早 pending interaction。
- 键盘：
  - 数字键/Enter/Esc 只作用于活动卡。
  - 输入框、文本域、select、contentEditable 内不触发全局快捷键。
  - 多张卡不并行作答。
- 非活动卡显示摘要和“处理”按钮；点击后成为活动卡。
- 活动卡支持选择题、确认题、自行输入；答复后刷新并推进到下一张。
- Inbox 页保持按钮操作即可，不引入全局键盘竞争。

### 流式渲染

- SSE 事件分类：
  - `message_start`：建立 streaming 条目。
  - `message_update`：按 `assistantMessageEvent.delta` 增量合并。
  - `message_end`：用权威最终 message 替换 streaming 条目。
  - `tool_call` / `tool_result`：生成或更新工具行。
  - `input` / `invalidate` / `blocked` / `context`：刷新会话状态、交互、错误、占用。
  - `stream.resync`：重新 prepare，不丢权威快照。
- 内容类型：
  - 文本：保留换行与段落。
  - thinking：流式显示、完成后可折叠。
  - toolCall：显示工具名和参数摘要，避免长 JSON 撑爆。
  - toolResult：文本、图片、错误、nestedCalls 摘要。
  - image/document：使用附件 URL 渲染。
  - 错误/中断：保留 lastInputError 或 terminal input 状态。
- 合并规则：
  - 以 `inputId` + entry id/toolCallId 定位。
  - 只对当前 streaming entry 应用 delta；终态帧替换。
  - 重连后以快照为准，丢弃旧 streaming buffer。
- 不用 `dangerouslySetInnerHTML`；Markdown 渲染为受控组件。

### 附件

- Composer：
  - 点击添加、粘贴剪贴板文件、拖拽可选。
  - 单条消息最多 6 个。
  - 图片显示缩略图，文档显示类型/文件名。
  - 可逐个移除；上传失败显示服务端原因。
  - 纯文本粘贴仍正常插入文本。
- 消息：
  - 图片块用 `/api/v1/attachments/<id>` 展示，缩略图最大 520×360。
  - 文档块显示文件卡片与提取文本状态；可展开提取文本。
  - 图片可打开原图；文档可下载。
- 附件上限/大小/无法提取等服务端拒绝原因原样显示。

## 验收

### 会话管理

- 会话行有可键盘聚焦的动作。
- 改名后标题立即变化。
- 分支后切到新会话。
- 归档会话进入“已归档”，可恢复。
- 清理必须确认；清理后列表不再包含该会话。
- 有 interrupted 输入时能看到恢复检查提示。
- 服务端拒绝不静默。

### 多问题卡

- 两张以上问题卡时，一次 Enter/数字键只影响活动卡。
- 点击“处理”可以切换活动卡。
- confirm 卡不会因 composer Enter 被误答。
- 输入框打字不触发数字选择。

### 流式渲染

- 文本/思考/工具/工具结果/图片/文档/错误/中断均有可见形态。
- 流式期间内容持续追加；完成后无重复行。
- 快照与实时流合并不出现重复消息。
- 重连后恢复权威快照。
- 长代码/表格/多段落/中英混排不撑破布局。

### 附件

- 文件选择、粘贴、拖拽均可加入。
- 超过 6 个附件被拒绝。
- 上传失败显示原因。
- 图片与文档在转录中可识别、可展开/打开。
- 刷新后从历史读回同一附件。

## 验证

- 开发自查：
  - `npm --prefix webapp run typecheck`
  - `npm --prefix webapp run build`
  - `npm --prefix webapp test`
  - 流式 reducer 单测覆盖增量、终态、重连、工具、图片/文档、错误。
  - 浏览器路径：会话动作、多卡交互、附件、流式渲染。
- 独立 Review：查 API 契约、事件合并、状态切换、误答风险。
- 独立 Test：真实浏览器执行上述验收；必要时用 harness stub 输入。

## 风险

| 风险 | 处理 |
|---|---|
| Pi delta 类型不确定 | 先只处理已确认字段；未知类型不猜测，用权威终帧刷新 |
| 清理误删 | 强制二次确认并显示 sessionId/title |
| 多卡误答 | 只允许活动卡响应键盘 |
| 附件重复 | 上传成功才加入 composer；消息按 attachment id 渲染 |

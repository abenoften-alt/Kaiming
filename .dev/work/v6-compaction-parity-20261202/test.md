# v6 手动压缩 parity — 验证记录

- Task: `v6-compaction-parity-20261202`
- 日期: 2026-12-02
- 被测服务: `http://127.0.0.1:4173`（未重启、未改源码/数据）
- 权威行为: classic `kaiming/webapp/src/app/ContextMeter.tsx`
- 新实现: `kaiming/webapp/src/v6/chat/ContextMeter.tsx` + `kaiming/webapp/src/v6/chat/compact.ts`
- 源码/数据编辑: 无

## 1. 定向测试与类型检查

命令（在仓库根执行；`kaiming` 为 webapp 工作目录）：

```sh
cd kaiming && npm --prefix webapp test -- v6-compact.test.ts v6-chat-live.test.tsx v6-transcript.test.ts v6-isolation.test.ts
cd kaiming/webapp && npm run typecheck
```

结果：

- Vitest: **4 files / 17 tests passed**（`v6-compact` 2、`v6-transcript` 5、`v6-isolation` 3、`v6-chat-live` 7）。
- `tsc --noEmit`: **通过**。
- 未额外运行 build：4173 已是构建产物，浏览器直接验证了新 UI；类型检查与定向测试足够覆盖本次改动。

## 2. 空闲 live 会话：面板与按钮

在 `/v6?project=p-58ad582e022a` 选择 prepdex 的 live idle 会话（标题以“先初始化这个项目…”开头），顶栏读数：

```text
auto-claude-opus-5-5   257k / 1.0M · 25.7%
```

点击 `[data-testid=v6-context-meter]` 后：

- 面板 `[data-testid=v6-context-panel]` 可见。
- 面板文本依次为：`已用 257k`、`窗口 1.0M`、`占比 25.7%`、`自动压缩 开`、估算说明、`立即压缩`。
- `[data-testid=v6-compact]`：`disabled` 属性为 `null`，`isEnabled === true`。
- 面板盒 `340 × 208.765625`，位于 `x=1084, y=56`；viewport `1440 × 900`。高度约为视口的 23%，**没有占满全高**（classic `.ctx-pop` 的 `bottom` 规则未泄漏到 v6）。
- Chromium tab 内 `tab.screenshot()` 连续超时；另开已认证 WebKit tab 对同一 4173/live 会话截图成功: `test-panel.png`（1440×900）。

## 3. 拦截 `session.compact` 并点击立即压缩

在页面安装 `window.fetch` 包装器：仅当 POST `/api/v1/rpc` 的 body `method === 'session.compact'` 时直接返回
`{ result: { status: 'compacted', tokensBefore: 257000, estimatedTokensAfter: 100000 } }`，其余请求透传原 fetch。

观察：

- 实际捕获到的 RPC body：
  `{"requestId":"compact-mx4yd9nd-41-278a00","method":"session.compact","params":{"projectId":"p-58ad582e022a","sessionId":"s-efd1108be983"}}`
- 面板结果：**`已压缩：257k → 100k`**（`[data-testid=v6-compact-result]` 可见）。
- 无真实服务端调用：先 `tab.clearRequests()`，再点击按钮；`window.__compactCalls` 计数 1 → 2，而
  `tab.requests({filter: '/api/v1/rpc'})` 返回 `[]`。说明 compact 请求在 fetch 层被截获，未落到网络/服务端。
- 未触发真实摘要模型调用。

## 4. 无实例会话

切换到 `未命名会话`（`— / 1.0M`，meter title = `本进程没有该会话实例`）：

- 点击 meter 后面板仍可打开。
- 文本：`已用 —`、`窗口 1.0M`、`占比 ?`、`自动压缩 ?`、`立即压缩`。
- `[data-testid=v6-compact]`：`disabled === true`（`isEnabled === false`）。
- 原因 `[data-testid=v6-compact-reason]`：**`本进程没有这个会话实例，不能压缩`**。
- 面板盒 `340 × 235.953125`，仍远小于 900 高视口。

切回 live 会话：

- `key={sessionId}` 使 ContextMeter 重新挂载。
- 面板关闭（`panelVisible === false`），上一会话结果清除（`resultVisible === false`），`aria-expanded=false`；
  读数恢复为 `257k / 1.0M · 25.7%`。

## 5. 运行中会话边界

UI 明确显示 `运行中 · 0` / `没有运行中的会话`，prepdex 当前没有可用的 running session。
未通过发送真实输入制造运行态（会触发真实模型调用）；因此运行中“按钮禁用 + `会话正在运行，停止后才能压缩`”的
浏览器断言作为**边界记录**，未做运行时验证。代码条件已核对：`activity === 'processing' || 'stopping'` 时
`disabled` 为 true，且 reason 为该文案。

## 6. 负向控制（compact.ts 文案变异）

临时目录在仓库外：`/tmp/v6-compact-neg`。

```sh
mkdir -p /tmp/v6-compact-neg && cp src/v6/chat/compact.ts /tmp/v6-compact-neg/compact.ts
# assert.ts: 断言 compactOutcome({status:'nothing'}) === '没有可压缩的内容'
node --experimental-strip-types /tmp/v6-compact-neg/assert.ts
```

- 未变异：`PASS: 没有可压缩的内容`，**exit 0**。
- 将临时副本中 `case 'nothing': return '没有可压缩的内容';` 改为 `case 'nothing': return '错误文案';` 后重跑：
  `FAIL: expected "没有可压缩的内容", got "错误文案"`，**exit 1**。
- 断言能捕获文案回归；`rm -rf /tmp/v6-compact-neg` 已清理。

## 7. 结论

**PASS（含一个运行中运行时边界）**

- 入口/面板结构与旧 `src/app/ContextMeter.tsx` 对齐：读数即按钮，面板含已用/窗口/占比/自动压缩/立即压缩。
- 空闲 live：按钮可用；六态文案由 `compactOutcome` 覆盖，模拟 `compacted` 为 `已压缩：257k → 100k`。
- 无实例：面板可开、按钮禁用、原因正确。
- 会话切换：面板与旧结果清空。
- 未发生真实 compaction/摘要调用；未修改源码与数据。

截图：`test-panel.png`（位于本 artifact 目录）。

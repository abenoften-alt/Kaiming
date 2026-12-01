# v6 三个入口回归 · 独立测试报告

- Task: `v6-shell-regressions-20261201`
- 测试日期: 2026-12-01
- 环境: `http://127.0.0.1:4173`（既有服务，未重启）；headless 浏览器（自动化标签 `v6test`，另有 reviewer 既有标签 `regress`）
- 范围: 只读测试，未修改 `src/`、未新建/修改真实项目、未触发真实会话摘要；仓库内只新增本报告与两张截图。

## 结论

**verdict: passed**

三条回归均通过：项目切换在当前标签页完成；添加项目目录浏览完整可用且未创建项目；压缩入口存在、文案正确、禁用原因正确，点击调用既有 `session.compact` 的代码路径已核实。负向控制真实失败（mutated 退出码 1），原始实现通过。

## 1. 自动化测试与类型检查

命令：

```bash
cd kaiming && npm --prefix webapp test -- v6-compact.test.ts v6-chat-live.test.tsx v6-transcript.test.ts v6-isolation.test.ts
```

结果：`Test Files 4 passed (4)` / `Tests 17 passed (17)`，耗时 `946ms`。

```text
 ✓ test/v6-isolation.test.ts (3 tests) 9ms
 ✓ test/v6-compact.test.ts (2 tests) 3ms
 ✓ test/v6-transcript.test.ts (5 tests) 6ms
 ✓ test/v6-chat-live.test.tsx (7 tests) 33ms
```

命令：

```bash
cd kaiming && npm --prefix webapp run typecheck
```

结果：`tsc --noEmit` 无输出，退出码 0。

## 2. 项目切换：当前标签页，不新开标签

操作：

1. 打开 `http://127.0.0.1:4173/v6`，初始 URL `?project=p-58ad582e022a`（prepdex），顶部/左侧均显示 prepdex。
2. 点击顶部 `其他 3 个项目` 打开 `切换项目` 弹框，项目行：`prepdex`、`aijuese`、`aistudy`、`aisuangua`。
3. 点击 `aijuese` 行。
4. 再从顶部 `prepdex 2 在跑` 切回 prepdex。

实测值：

| 阶段 | URL project | 页面数 | 自动化标签 targetId |
|---|---|---|---|
| 点击前 | `p-58ad582e022a` (prepdex) | 2 | `BA8781D32E5F4BA6233B954A9D824CB2` |
| 点击 aijuese 后 | `p-bf1ebe130ae4` (aijuese) | 2 | 同上（未变） |
| 切回 prepdex 后 | `p-58ad582e022a` (prepdex) | 2 | 同上（未变） |

- 切换后页面 rail 显示 `aijuese`、`/Users/huyaohua/huyh/work/aijuese`，弹框关闭；URL 与页面内容均切换，**未新增浏览器标签页**。
- 页面数 2 的构成是：本测试标签 `v6test` + reviewer 在测试开始前已存在的 `regress` 标签；本测试自身始终只有 1 个标签，且 targetId 未变。点击前后页面数均为 2，没有新页面出现。
- 未点击任何会新建项目的按钮。

代码佐证：`ProjectSwitcher` 项目行调用 `onOpenProject(project)` 后关闭弹框（`src/v6/shell/ProjectSwitcher.tsx:75-100`）；App `openProject` 先推进 URL 再 `workspace.openProject`（`src/v6/App.tsx:97-110`）。

## 3. 添加项目：目录浏览恢复

操作：切换项目弹框 → `添加项目` → `浏览…` → 进入目录 → `上一级` → `使用此目录` → 取消。

实测值：

- picker 出现：`pickerVisible=true`，当前路径 `/Users/huyaohua`，子目录按钮 **129** 个（样本：`.agentdev`、`.agents`、`.ai_completion`、`.aiquantbot`…），有 `上一级` 和 `使用此目录` 按钮。
- 点击 `.agents`：路径变为 `/Users/huyaohua/.agents`，子目录 **1** 个（`skills`），按钮仍在。
- 点击 `上一级`：路径回到 `/Users/huyaohua`，子目录恢复 129 个。
- 点击 `使用此目录`：picker 关闭（`pickerVisible=false`），路径输入框值被回填为 `/Users/huyaohua`。
- 点击 `取消`：添加表单关闭，`添加项目` 按钮重新出现；切换项目弹框仍打开；项目行数仍为 **4**，项目名仍为 `prepdex`、`aijuese`、`aistudy`、`aisuangua` —— **没有创建项目**。
- 最后点击弹框 `关闭`。全程未点击 `添加`，未复制/修改目录。

截图：

![目录浏览 picker](test-browse.png)

## 4. 手动压缩入口（`[data-testid=v6-compact]`）

打开 prepdex 运行中的会话行 `t-95837fc580ae`，等待 live 上下文到达后：

- 按钮存在：`[data-testid="v6-compact"]`，文本 `压缩`，`disabled=true`。
- 上下文 chip：`auto-claude-opus-5-5　172k / 1.0M · 17%`，chip title `占用是对下一次请求的估算`。
- 禁用原因（title）：`会话正在运行，停止后才能压缩`。
- 另一会话 `未命名会话 讨论`（无实例）：chip `未知模型　— / 1.0M`，chip title `本进程没有该会话实例`；按钮文本 `压缩`，`disabled=true`，title `本进程没有这个会话实例，不能压缩`。
- 未发现 live 且空闲（`context.live=true` 且非 processing/stopping）的会话；因此**没有点击压缩按钮**，未触发真实模型摘要。这是本次的测试边界。
- 点击路径静态核实：`ChatScreen.compactNow` 调 `session.compact()`，按 `compactOutcome` 用 `session.notify` 显示结果（`src/v6/chat/ChatScreen.tsx:282-292`）；`useSession` 的 `compact()` 调用 RPC `session.compact`（`src/v6/data/useSession.ts:391-397`）。按钮在压缩中显示 `压缩中…`（同文件 349-357 行）。

截图：

![压缩按钮禁用状态](test-compact.png)

## 5. 负向控制（真实失败）

把 `src/v6/chat/compact.ts` 复制到仓库外 `/tmp/v6compact-negative.pxAnyn/compact.ts`，用 Node 24.8.0 `--experimental-strip-types` 直接断言 `compactOutcome({ status: 'nothing' })` 与 `tokenShort(1_200_000)`。

原始副本：

```text
$ node --experimental-strip-types assert.mjs
PASS: compactOutcome/tokenShort match expected strings
EXIT=0
```

用 `edit` 将临时副本 `case 'nothing'` 改为返回 `'MUTATED wrong string'` 后：

```text
$ node --experimental-strip-types assert.mjs
FAIL: nothing outcome = "MUTATED wrong string"
ASSERTION FAILED
EXIT=1
```

- 变异后**真实失败**（退出码 1），证明断言不是恒真。
- 临时目录已清理；仓库源文件 `src/v6/chat/compact.ts:20` 仍为 `case 'nothing': return '没有可压缩的内容';`，未被修改。

## 6. 无新标签页代码与最终检查

```bash
$ grep -n "window.open\|_blank\|新标签" kaiming/webapp/src/v6/shell/ProjectSwitcher.tsx
NO window.open/_blank in ProjectSwitcher
```

无命中。全部浏览器操作前后页面数均为 2（本测试标签 1 个 + 既有 peer 标签），未新增页面；本测试标签 targetId 全程 `BA8781D32E5F4BA6233B954A9D824CB2` 未变。

## 证据文件

- `test.md`（本报告）
- `test-browse.png`（1800×1125，目录浏览 picker）
- `test-compact.png`（1800×1125，运行中会话的 chip 与禁用压缩按钮）

## 附录 · 最终树复测

初次测试后 Main 修复了 F1/F3，本附录记录最终树的复测结果（未修改 source，未触发压缩）。

- 最终树：`App.tsx` 切换失败时先保存 `previousHref`，失败回滚 `navigate(previousHref, { replace: true })`（`src/v6/App.tsx:105-110`）；`ProjectSwitcher` 目录读取错误统一加前缀 `读取目录失败：`（`src/v6/shell/ProjectSwitcher.tsx:51`）。Main 已复跑 typecheck/build 通过。
- 正常切换：新标签 `v6final`（targetId `1BCC584340E44867A56E6D358EC883C3`）中 prepdex → aijuese → prepdex，URL 依次 `p-58ad582e022a` → `p-bf1ebe130ae4` → `p-58ad582e022a`，均为同一个标签页，最终 UI 稳定回到 prepdex；页面数 2 → 2（本测试标签 + 既有 peer `regress` 标签），无新增页面。
- 正常浏览：picker 仍打开在 `/Users/huyaohua`（129 个子目录）；进入 `.agents`（1 个子目录 `skills`）；`上一级` 返回；`使用此目录` 回填 `/Users/huyaohua` 并关闭 picker；取消后添加表单关闭，项目行仍为 4 个（`prepdex`、`aijuese`、`aistudy`、`aisuangua`），未新建项目。
- 错误前缀实测：输入 `/definitely-not-a-dir-v6-test-1796140146324` 后点 `浏览…`，页面显示 `读取目录失败：the directory /definitely-not-a-dir-v6-test-1796140146324 does not exist or cannot be read`，无 picker。
- 定向测试最终树复跑：4 文件 / 17 用例通过（`Duration 729ms`，Start at 23:49:34）。本轮未点击压缩，压缩代码未改。

**最终 verdict 不变：passed。**

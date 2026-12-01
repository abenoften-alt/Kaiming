# v6 进展跟随与大屏宽度 —— 独立测试

- 日期：2026-12-01
- 测试者：独立测试 agent（非实现者）
- 环境：现有 4173 服务（PID 79717，未重启），真实 `.kaiming-data/state.db`，`/v6?project=p-58ad582e022a`（prepdex），管理型 Chromium 标签页；测试前 `curl` 健康检查返回 200。
- 数据边界：只执行读取与页面交互（打开会话、成员抽屉、Plan/报告页签、导航）；未提交任何设置、Task、项目或会话变更，未重启 4173。
- 对照实现：`TaskLedger.tsx`、`MessageView.tsx`、四个 CSS 文件；Plan/Implementation 已读。

## 1. 构建与测试命令

在 `/Users/huyaohua/huyh/work/aigrouptool/kaiming`：

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | 通过（exit 0，无输出） |
| `npm --prefix webapp run typecheck` | 通过（exit 0） |
| `npm --prefix webapp test -- --run` | 通过：24 个测试文件 / 161 个用例，exit 0 |
| `npm --prefix webapp run build` | 通过：vite 265 modules，exit 0；仅有既有的 “chunk > 500 kB” 提示 |

## 2. 「进展」跟随 —— 真实完成态 fixture

入口：项目左栏「其他会话」第二行（标题“先初始化这个项目…”；ledger 头部实测为 `t-b7341fb55934`，状态“已完成”，阶段 `settle`）。

### 2.1 打开时定位

在 1568×877：

- 进展滚动容器 `clientHeight=399`，`scrollHeight=591`，`max scroll=192`。
- 打开后 `scrollTop=192`（即 max），当前「结算」步骤 `top=567.3 / bottom=628.1`，滚动区可视范围 `243…642`；当前步骤完整可见。
- 因当前步骤是最后一步，居中目标受 `max scroll` 限制，最终停在底部而不是垂直正中；验收允许“居中/可见”，fixture 为后者。无「回到当前」按钮，说明初始程序化滚动没有被误判成手动滚动。
- 截图：`width-1568-chat-initial-follow.png`（与此前 `ledger-1568.png` 同尺寸同状态）。

### 2.2 手动滚动暂停 / 「回到当前」

- 鼠标移入进展列表，真实滚轮向上滚动 600px：`scrollTop` 192→0，「回到当前」出现（`data-testid="v6-ledger-current"`）。
- 停留 3s 后仍为 `top=0`、按钮仍在；打开并关闭成员会话抽屉（触发 ledger 重渲染/成员只读读取）后仍为 `top=0`、按钮仍在，没有被拉回。
- 点击「回到当前」：`scrollTop` 回到 192，按钮消失。
- 截图：暂停态 `width-1568-ledger-paused.png`。

### 2.3 页签切回 / 重开 / 切换 Task

| 操作 | 结果 |
|---|---|
| Plan → 进展 | `scrollTop=192`，按钮隐藏（重新定位到当前阶段） |
| 关闭账本 → 再打开 | `scrollTop=192`，按钮隐藏 |
| 切到「未命名会话」→ 切回 fixture 会话 | ledger 重新挂载，`scrollTop=192`，按钮隐藏 |
| Plan 页签 | 正常渲染 Plan Markdown |
| 报告页签 | 正常渲染 9 条结果 |
| 完成条件 | 仍在进展页内展开（`完成条件` 文本存在，5/5 项可见） |

### 2.4 程序化滚动 vs 用户滚动

- 可区分（已观察）：初始/恢复的 `scrollTo` 通过 900ms 抑制窗口未触发“暂停”；真实滚轮事件触发 `onScroll` 后进入暂停并显示按钮。
- 实现方式为 `onScroll` + `suppressScrollUntil` 时间窗，而非浏览器用户输入来源；这是启发式而非严格区分。

## 3. 大屏宽度

浏览器 viewport 模拟、CSS px；所有页面均在对应尺寸下重新加载并等待数据。`doc` 表示 `document.documentElement.scrollWidth / clientWidth`。

### 3.1 1568×877

| 页面/元素 | 宽度 | 位置 | 备注 |
|---|---:|---:|---|
| chat transcript `.transcript-inner` | 816 | x=318 | 左右各 62px，居中 |
| chat composer `.composer-inner` | 720 | x=366 | 居中 |
| chat message `.msg-body` | 720 | x=366 | 仍为 720 上限 |
| Task 账本 `.ledger` | 364 | x=1204 | 不变 |
| 项目 / 待办 inbox / 文件 / 工作区 | 1312 | x=256 | 填满主区；1440/1600 上限未触发，行为不变 |
| 设置 Usage `.stg-pane.usage` | 1180 | x=304 | 主区内容左侧（未居中），原宽度 |
| 设置 Appearance `.stg-pane.narrow` | 640 | x=304 | 左侧，原宽度 |
| 文档 | `1568/1568` | — | 无横向溢出 |

### 3.2 1920×1080

| 页面/元素 | 宽度 | 位置 / 边距 | 备注 |
|---|---:|---|---|
| chat transcript | 920 | x=442 | ≥1600 放宽 |
| chat composer | 800 | x=502 | ≥1600 放宽 |
| chat message | 824 | x=490 | 内容宽 920−2×48=824 |
| Task 账本 | 364 | x=1556 | 不变 |
| 项目页 | 1440 | x=368；主区起点 256，左右各 112 | 主区内居中 |
| inbox | 1440 | x=368；左右各 112 | 主区内居中 |
| 项目任务表（`tab=tasks`） | 1440 | x=368；左右各 112 | 主区内居中 |
| 文件页 | 1600 | x=288；左右各 32 | 主区内居中 |
| Git 工作区 | 1440 | x=368；左右各 112 | 主区内居中 |
| 设置 Usage | 1280 | x=456；左右各 184 | 主区内居中，max 1280 |
| 设置 Appearance | 640 | x=776；左右各 504 | 主区内居中 |
| 左栏 / 顶栏 / 设置左栏 | 248 / 48 / 264 | — | 未改 |
| 文档 | `1920/1920` | — | 无横向溢出 |

### 3.3 2560×1440

| 页面/元素 | 宽度 | 位置 / 边距 | 备注 |
|---|---:|---|---|
| chat transcript | 920 | x=762 | 保持阅读宽度 |
| chat composer | 800 | x=822 | 同左 |
| chat message | 824 | x=810 | 同左 |
| Task 账本 | 364 | x=2196 | 不变 |
| 项目 / inbox / 工作区 | 1440 | x=688；左右各 432 | 主区内居中 |
| 文件页 | 1600 | x=608；左右各 352 | 主区内居中 |
| 设置 Usage | 1280 | x=776；左右各 504 | 主区内居中 |
| 设置 Appearance | 640 | x=1096；左右各 824 | 主区内居中 |
| 文件 Markdown | `.fv-md` 760，`.fv-doc` 1308 | md x=1158；doc 内左右各 274 | 打开 `AGENTS.md`；Markdown 仍 760 且居中 |
| 左栏 / 顶栏 | 248 / 48 | — | 未改 |
| 文档 | `2560/2560` | — | 无横向溢出 |

### 3.4 断点与边界

- 1599×1000：transcript 816 / composer 720 / message 720 / ledger 364，`scrollWidth=1599`。
- 1600×1000：transcript 920 / composer 800 / message 824 / ledger 364，`scrollWidth=1600`；证明 `@media (min-width:1600px)` 边界正确。
- 所有实测页面（1568/1920/2560 各页面）均 `document.documentElement.scrollWidth == clientWidth == viewport width`。

截图（均为本次测试实际状态）：

- `width-1568-chat-initial-follow.png`
- `width-1568-ledger-paused.png`
- `width-1920-chat.png`
- `width-1920-project.png`
- `width-1920-usage.png`
- `width-2560-chat.png`
- `width-2560-files.png`
- `width-2560-project.png`
- `width-2560-usage.png`

## 4. 负向对照（断言可失败）

在 1568×877、fixture 会话上测得 `transcript width = 816`：

1. 故意断言 `transcript === 920`（错误期望）：断言抛出
   `expected transcript 920 at 1568, measured 816` —— 证明浏览器测量/断言能真实失败。
2. 恢复正确期望 `transcript === 816`：`PASS`。
3. 未修改任何应用源码；随后保持 1568 viewport 继续测试。

## 5. 结论与显式 Gaps

### 已通过

- 构建、root tsc、webapp typecheck、24 文件/161 测试、vite build 全部通过。
- 真实完成 fixture 打开即定位到当前（最后）阶段；因末步骤 `scrollTop=max:192`，当前步骤完整可见。
- 手动滚轮滚动暂停跟随、停留和重渲染后不回弹、显示「回到当前」；点击恢复并隐藏。
- Plan→进展、关闭→重开、切换 Task 后均重新定位；进展页签内 Plan/报告正常，完成条件未折叠。
- 1568 既有宽度不变；≥1600 transcript 920、composer 800、正文 824、ledger 364；项目/inbox/任务/工作区 1440、文件 1600、Usage 1280、Appearance 640，均按主区居中；Markdown 仍 760；全部无横向溢出。
- 负向对照证明断言确实可失败并能恢复。

### 显式 gaps / 限制

1. **没有可用的运行中 Task**：真实数据中当前项目只有已完成的 `t-b7341fb55934`（settle/terminal），因此没有在浏览器中观测到“阶段/轮次真实变化那一帧”的自动滚动。该项只能由代码证据推断：`activeKey = taskId:task.phase:activeStep.phase:round`，effect 依赖 `[tab, activeKey, task.taskId]`；[INFERENCE] 阶段/轮次变化会触发重定位，但没有实测录像。
2. **成员耗时/工具/流式更新未实测**：没有 live 会话可产生真实增量。已验证成员抽屉打开/关闭这类重渲染不会改变暂停状态（`top=0`、按钮保留），并从 effect 依赖排除成员/流数据推断不会触发；但“真实流式更新期间保持不动”只有代码级证据。
3. **末步骤居中**：fixture 当前步骤是最后一步，只能 `clamp` 到 `max scroll`；因此实测是“完整可见”而非严格垂直居中；非末尾阶段的居中公式未在真实活动 Task 上观测。
4. **程序化/手动滚动的区分是 900ms 时间窗启发式**：正常初始/恢复滚动未误报；但用户在程序化滚动后 900ms 内手动滚动不会被识别为暂停（本次未复现该边角）。
5. **1568 “不变”是行为/宽度核对，不是像素基线 diff**：由断点未触发（1440/1600 上限大于 1312）及实测宽度确认；没有在改动前构建上做逐像素对照。
6. **设置页仅实测 Usage/Appearance**（任务指定范围）；Providers/Models 只由同一条 `@media (min-width:1600px) .stg-pane { margin-inline:auto }` 覆盖，未逐页测量。
7. **无新增自动化测试覆盖 ledger follow**：161 个既有用例通过，但跟随/暂停/恢复行为目前只有本次浏览器手测和源码审查；后续改动可能回归。
8. **端口/工具边界**：使用 headless 管理型 Chromium 的 viewport 模拟（CSS px）；未在用户的实体 4K 显示器/Relay Chrome 上重复；4173 服务未重启，构建产物由磁盘静态资源热加载验证。
9. 入口描述与实际 UI 有差异：其他会话行显示的是会话标题（“先初始化这个项目…”），不直接显示 `t-b7341fb55934`；ledger 头部 `t-b7341fb55934` 已确认打开的确实是要求的 fixture。
10. 截图覆盖是代表性页面，不是 3 个尺寸 × 所有页面的全组合；全组合均有数值测量，截图见上。
11. **TaskLive/转写区未做独立回归场景**：源码 diff 只改账本进展滚动状态与宽度规则，转写/TaskLive 仍由原逻辑驱动；已目视检查转写和 TaskLive 布局，但没有单独构造 TaskLive 更新场景验证“账本跟随不会拉动转写”。


## 判定

**verdict: passed**

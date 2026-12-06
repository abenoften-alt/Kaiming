# 独立验证：V6 切换会话后的尾部跟随

日期：2026-12-06
范围：只读验证 `kaiming/webapp/src/v6/chat/ChatScreen.tsx` 的 `onScroll` 钳制判定 + 新增回归 `kaiming/browser/v6-scroll-switch.spec.ts`。
本人未修改产品代码、既有测试、文档；临时 spec 与 `test-results` 已删除。

## 环境

| 项 | 值 |
| --- | --- |
| 机器 | macOS darwin 25.5.0 arm64 |
| Node / npm | v24.8.0 / 11.6.0 |
| 测试运行器 | `npx playwright test`（kaiming 本地 `@playwright/test` 1.65.2） |
| 浏览器 | Playwright 自带真实 Chromium（Desktop Chrome profile，无 mocked scroll API） |
| 代码基线 | `dc58610` + 工作区改动（`ChatScreen.tsx`、`docs/technicalnew/ui-design.md`、新增 spec） |
| 服务 | 每个用例由 `browser/harness.ts` 启动真实 workbench（动态端口）+ `spikes/harness/pi-env.ts` 脚本模型 |
| 档位 | focused，只跑本工作包相关两个 browser spec + 两个临时 probe |

## 1. 两个既有 spec

命令：

```bash
cd kaiming
/usr/bin/time -p npx playwright test browser/v6-scroll-follow.spec.ts browser/v6-scroll-switch.spec.ts
```

结果（实测）：

```text
✓ 1 [chromium] › browser/v6-scroll-follow.spec.ts:12:1 › the V6 chat follows streaming growth without leaving the tail (21.4s)
✓ 2 [chromium] › browser/v6-scroll-switch.spec.ts:34:1 › switching to a running session with a question stays at the tail (3.7s)
2 passed (28.1s)
real 29.31s
```

exit code 0。`v6-scroll-follow.spec.ts` 的流式跟随、上滚 24px 释放、回尾恢复均在真实浏览器里通过。

## 2. 独立探针：A → B 切换 + 逐帧采样

临时 spec（已删除）在真实页面上用 `requestAnimationFrame` 逐帧记录 `scrollTop / scrollHeight / clientHeight / gap / .scroll-latest 数量`，并用 document 捕获阶段监听真实 `scroll` 事件；未 mock 任何滚动 API。

会话构造：A 发 80 行长回答后停在尾部；新建 B，发 80 行长回答，再发 `question` 卡；点 A 再点 B。

实测（修复后的 `web-static`）：

```text
A 尾部:            top=1377 h=1872 c=495 gap=0
t=2404（切换+钳制） top=0    h=431  c=431 gap=0     // 真实 clamp：1377 -> 0
t=2421（问题卡出现）top=1846 h=2014 c=168 gap=0
之后 121 帧（约 2s）全部 gap=0，pill=0
```

- 逐帧统计：`frameCount=121, gapMin=0, gapMax=0, framesWithPill=0`；最后 500ms 内 `gap>1` 帧 0、pill 帧 0。
- 尾部帧样本（连续 8 帧）：`{top:1846, h:2014, c:168, gap:0, pill:0}` ×8。
- 钳制确实发生（探针非空洞）：`clampMoves=[{top:0, prevTop:1377, gap:0}]`；8 个真实 scroll 事件里 2 个是 `top` 下降且 gap<1 的 clamp 事件。
- B 的转录内容是真实长历史：`textLen=2130, hasHistory=true, h=2014`（80 行到达）；切换前 B 活动时同样 `h=2014, gap=0`。问题面板在 composer 区域，不在 `.transcript` 文本内，面板可见性由 `[data-testid="question-panel"]` 单独断言。

第二个 A→B 循环：90 帧，final gap=0，最后 400ms `gap>1` 帧 0、pill 帧 0。

## 3. 负向控制（已知坏方向）

在同一视图对 `.transcript` 真实 `mouse.wheel(0, -120)`：

- 实测 `wheelState = { gap: 166, pill: 1 }`（120 上滚 + 显示 pill 后内容增高约 46）。
- 刻意执行的“错误探针” `expect(gap).toBeLessThanOrEqual(1)` **确实失败**：捕获到 Playwright matcher 错误（`toBeLessThanOrEqual`），失败原因是 gap=166，不是选择器/超时。
- 同一探针在切换路径上 `expect(gap<=1)` 通过 —— 说明探针对方向敏感，不是恒真断言。

## 4. 点击 `scroll-latest` 恢复

- 点击前 `gap=166, pill=1`。
- 点击后立即 `pill` 隐藏；`gap` 轮询至 `<=1`。
- 800ms 后复测：`{gap:0, pill:0}`（没有再次闪现）。

## 5. 修复证伪（旧条件真实构建，不留在工作区）

做法：把 `webapp` 源码复制到 `/tmp`，**只**把 `onScroll` 恢复为修复前条件

```ts
const atTail = element.scrollHeight - top - element.clientHeight < 40;
if (top < lastScrollTopRef.current - 1) followTailRef.current = false;
else if (atTail) followTailRef.current = true;
```

用 `vite build` 产出旧 bundle；临时 spec 用 `startWorkbench({ staticDir: '/tmp/old-web-static' })` 起同一真实服务，跑与 `v6-scroll-switch.spec.ts` 相同的 A→B 流程，逐帧采样。对照组用同一 spec 指向当前 `kaiming/web-static`。临时目录与 spec 已删除。

旧 bundle（3 次独立运行）：

| 运行 | 采样帧 | pill 出现帧 | 2s 后 |
| --- | --- | --- | --- |
| 1 | 128 | 61 | top=1892 h=2060 c=168 **gap=0 pill=1** |
| 2 | 128 | 61 | top=1846 h=2014 c=168 gap=0 pill=0 |
| 3 | 125 | 60 | top=1892 h=2060 c=168 **gap=0 pill=1** |

新 bundle（同一 spec，3 次）：

| 运行 | 采样帧 | pill 出现帧 | 2s 后 |
| --- | --- | --- | --- |
| 1 | 126 | **0** | gap=0 pill=0 |
| 2 | 125 | **0** | gap=0 pill=0 |
| 3 | 127 | **0** | gap=0 pill=0 |

结论：

- 修复前 3/3 出现约 1s（60–61/125 帧）的 `scroll-latest` 闪现；2/3 稳定停在“尾部但按钮常驻”（pill 占 46px 内容高度，gap 仍是 0）。修复后 0/126 帧出现 pill。
- 本机旧代码**没有**复现 plan.md 记录的 `gap 40 / pill 1` 终态，而是 pill 常驻于尾部或自行恢复；因此**新增回归 `v6-scroll-switch.spec.ts` 的“仅终态 gap=0 且 pill 不存在”断言对旧代码不是稳定红灯**：3 次旧构建里有 1 次终态恰好干净，该 spec 会在旧代码上偶然通过。作为回归护栏偏弱。
- bundle 对应性：用当前工作区源码重新 `vite build` 得到 `index-wG4P8uPK.js`，与正在服务的 `kaiming/web-static/assets/index-wG4P8uPK.js` 完全一致；旧条件 bundle 为 `index-CjC4rgiZ.js`。所以上面的对照确实是在跑工作区源码，而不是陈旧产物。

## 未覆盖的边界

1. **project 切换**：契约写 “切换 project/session”，本轮回归与探针只覆盖 session。`harness` 只 seed 一个 project，project 切换需走 project switcher，超出 focused 范围；`onScroll` 无 project 分支，代码上同路径，但未实测。
2. **钳制落在 gap>0**：切换到“内容仍然很长”的会话时，容器变矮后 clamp 落点可能仍离底部（gap>0），现有条件会释放跟随。plan.md 已将其列为已知风险；本次未构造该场景。
3. **问题面板关闭时容器变高**：未测；容器变大不会触发 scroll clamp，理论上不释放跟随。
4. **播放/缩放/高 DPR 下的分数 `scrollTop`**：`gap < 1` 是整数判据，未在非 100% 缩放下验证。
5. **1px 上滚**：`gap=1` 时 `atEnd` 为 false，会释放跟随；探针只验证了 120px 与既有 spec 的 24px。
6. **V6 之外的滚动容器**（classic `createAutoscroll`）：按计划未触碰、未验证。

## 判定

- **产品行为（修复本身）：passed。** 真实 Chromium 中切换运行中且有等待问题的会话后，逐帧采样 2s 全部 `gap=0`、`scroll-latest` 0 帧；真实 clamp（1377→0）被正确忽略；用户 120px 上滚仍立即释放并显示按钮，点击恢复到 `gap<=1` 且按钮消失；二次切换同样干净。旧条件 bundle 3/3 出现 pill 闪现，证明修复有效且非空洞。
- **新增回归 spec：needs_fix。** 终态断言在旧代码上 1/3 次偶然通过（本机旧代码终态常为 “gap=0 + pill 常驻”，而非 plan 记录的 gap=40）。建议在 2s 窗口内加一条“窗口内 pill 出现帧为 0”或“pill 永不出现”的断言（该信号在旧代码上 3/3 失败、新代码 3/3 通过），否则这条回归无法稳定防止回退。
- 产品代码本身无需改动；文档那句“落在尾部的钳制不是用户上滚”与实现一致。

## 6. 追加：强化回归后的复测（2026-12-06）

`v6-scroll-switch.spec.ts` 已改为在问题面板可见后逐帧采样 2s，断言窗口内不存在 `pill > 0 || gap > 1` 的帧。产品代码与文档 diff 未变（仍为 14 insertions / 4 deletions）。临时 spec 与 `test-results` 已删除。

### 构建

```bash
cd kaiming
/usr/bin/time -p npm --prefix webapp run build
```

`real 3.35s`；产出仍是 `web-static/assets/index-wG4P8uPK.js`（与上一轮一致，说明源码未变、服务端加载的是当前源码）。旧条件对照 bundle 仍为 `index-CjC4rgiZ.js`。

### 强化 spec 实测

```bash
npx playwright test browser/v6-scroll-switch.spec.ts
```

`✓ 1 passed (4.0s)`，进程 `real 11.23s`。

```bash
npx playwright test browser/v6-scroll-switch.spec.ts --repeat-each=3
```

3/3 通过（4.5s / 4.1s / 3.9s，`3 passed (20.3s)`，`real 21.60s`）。

### 独立探针复核（同一真实 Chromium，临时 spec 已删除）

- A 尾部 `{top:1377,h:1872,c:495,gap:0}`；切到 B 的 clamp 仍被捕获：`clampMoves=[{top:0,prevTop:1377,gap:0}]`。
- 第 1 轮（面板可见后 2s）：125 帧，`pillFrames=0`、`gap>1` 帧 0、`gapMax=0`，终帧 `{top:1846,h:2014,c:168,gap:0,pill:0}`；B 历史确实在（`hasHistory=true`，`contentHeight=2014`）。
- 负向控制：wheel -120 后 `{gap:166,pill:1}`；刻意执行的 `expect(gap<=1)` 仍按 gap 失败（`badProbeFailed=true`）。
- 点击回尾：`{gap:0,pill:0}`；800ms 后仍 `{gap:0,pill:0}`。
- 第 2 轮：246 帧，`pillFrames=0`、`gap>1` 帧 0，终帧 gap=0。

### 新断言对旧代码的证伪（补上上一轮的缺口）

把强化 spec 的采样与断言原样搬到临时 spec，用 `startWorkbench({staticDir})` 分别指向旧/新 bundle：

| bundle | 采样帧 | pill 帧 | `gap>1` 帧 | 首个坏帧 | 终态 | 断言 |
| --- | --- | --- | --- | --- | --- | --- |
| 旧条件 `index-CjC4rgiZ.js` | 120 | **60** | 0 | 第 1 帧 | gap=0 pill=0 | **红**（列表非空，`Expected -1 / Received +242`） |
| 当前 `index-wG4P8uPK.js` | 120 | 0 | 0 | 无 | gap=0 pill=0 | 绿 |

这与上一轮旧 bundle 3/3 出现 60–61 帧 pill 的测量一致：强化后的断言在旧代码上稳定红灯，在修复代码上稳定绿灯。上一轮“终态断言 1/3 偶然通过”的 needs_fix 已关闭。

### 残留关注

1. **采样窗口从面板可见开始**：若 pill 在“点击 B 到面板可见”之间闪一下就消失，这条 spec 不会记录到。修复代码的独立探针从点击前就开始采样，整段 0 pill 帧，所以当前没有观察到该窗口；但 spec 本身不覆盖它。
2. **`gap>1` 判据的时序敏感性**：极慢机器上若面板可见后某一帧仍是“内容高于视口但未到尾部”的中间布局，断言会假红。4 次修复态运行均无此类帧（首坏帧 -1），仍有轻微 CI 时序风险。
3. 上一轮的未覆盖边界不变：project 切换、钳制落到 gap>0、面板关闭、缩放/分数 `scrollTop`、1px 上滚、classic `createAutoscroll`。

### 判定更新

- 产品行为：**passed**（不变）。
- 强化后的 `v6-scroll-switch.spec.ts`：**passed**，作为回归护栏在旧代码上稳定失败；上一轮 needs_fix 关闭。
- 无需修改产品代码；剩余风险仅为上述采样窗口与慢机时序，不影响当前结论。

## 7. 最终 delta（2026-12-06 追加）

spec 现在在 `target.click` **之前**安装 rAF 采样（覆盖切换瞬间），面板可见后仍等 2s，cleanup 无条件 `stop.click().catch`；产品 `onScroll` 在钳制守卫之外恢复 `goingDown && atTail` 的向下近尾再接管。重建 `npm --prefix webapp run build`（7.79s）产出 `web-static/assets/index-DMcIowzP.js`；随后 `npx playwright test browser/v6-scroll-switch.spec.ts` → **1 passed（7.5s，总 13.0s）**，`--repeat-each=3` → **3 passed（5.1 / 4.7 / 5.4s，29.0s）**。采样从点击前开始、断言整段 `pill > 0 || gap > 1` 为空，4/4 次运行零违规帧（`frames > 30`），说明“点击 B → 面板可见”的窗口内也没有合法瞬时 pill，§6.1 的采样盲区已关闭。同时 `browser/v6-scroll-follow.spec.ts` → **1 passed（21.7s）**，新增的向下近尾再接管没有破坏流式跟随、24px 上滚释放与回尾。残留仍只有 §6.2 的慢机 `gap>1` 时序敏感性（4/4 未出现）与 §6.3 的未覆盖边界；判定维持 passed，无需再改产品代码或 spec。

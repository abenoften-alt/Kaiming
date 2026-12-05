# Independent Test：V6 chat 流式自动跟底

- 日期：2026-12-05
- 执行者：`V6ScrollTest`（独立于实现与 review）
- 基线：`3748077`；当前 HEAD `865cf9e`
- 验证档：`focused`
- 结论：**passed**

## 环境

- macOS 25.5.0（darwin），arm64
- Node `v24.8.0`，npm `11.6.0`
- Playwright `1.64.0`，`chromium` project（Desktop Chrome），实测 UA：
  `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.4 Safari/537.36`
- 真实 `startWorkbench` harness + `slow_text` stub（120 行、1600 chunks、15ms），非组件 mock

验证对象（工作区）：

- `kaiming/webapp/src/v6/chat/ChatScreen.tsx`（`M`，相对基线 +52/−10）
- `kaiming/browser/v6-scroll-follow.spec.ts`（未跟踪新增）

验证期间 `docs/technicalnew/ui-design.md` 出现了非本测试产生的改动（本测试未写入任何 docs）。

## 命令与结果

| 命令 | 结果 |
| --- | --- |
| `npm --prefix webapp run typecheck` | **通过**，`tsc --noEmit` 退出码 0，无错误输出 |
| `npm run build` | **通过**，vite v7.3.7，278 modules transformed，退出码 0；仅 chunk >500kB 警告（`index-CjC4rgiZ.js` 1,101.05 kB） |
| `npx playwright test browser/v6-scroll-follow.spec.ts` | **1/1 passed**，1 worker，总耗时 23.7s（用例 20.7s），退出码 0 |
| `npm --prefix webapp test -- test/v6-chat-live.test.tsx test/v6-transcript.test.ts test/v6-slot-bound.test.ts` | **3 files / 13 tests passed**：`v6-chat-live` 7、`v6-transcript` 5、`v6-slot-bound` 1；2.64s，退出码 0 |

## 独立浏览器观察（临时探针，已删除）

未复用既有 spec 的断言，另写临时 spec，用 `requestAnimationFrame` 逐帧记录
`scrollHeight`、`scrollTop`、`gap = scrollHeight - scrollTop - clientHeight` 和
`.scroll-latest` 是否存在。

### 1. 流式增长帧始终在尾部

提交长回答后，在内容 `scrollHeight - clientHeight > 1200` 的区间内共采样 724–729 帧，
其中内容增长帧 **58** 帧：

```text
growth={"growthFrames":58,"violations":0,"maxGap":0,"topChanges":58,"samples":729}
```

- 58 个增长帧中 `gap > 0` 的帧数：**0**；最大 gap：**0**。
- 58 个增长帧中 `scrollTop` 都随内容同步前移（`topChanges=58`），即每个增长帧都被钉在尾部。
- 与既有 spec 的 `expect(behind).toEqual([])`（`browser/v6-scroll-follow.spec.ts:58`）结论一致，但这里是独立采样与独立统计。

### 2. 24px 上滚释放，增长不抢阅读位

真实 `wheel(0, -24)` 后：

```text
released={"h":1846,"top":1281,"client":495,"gap":70,"pill":true}
held    ={"h":1981,"top":1281,"client":495,"gap":205,"pill":true}   // +900ms
```

- 上滚后 `.scroll-latest` **立即可见**。
- `released` 的 gap 已在 24px 上滚后继续增长到 70（含上滚位移与上滚后新增内容）；此后 900ms 内：
  - 内容高度 `1846 → 1981`（+135px，流仍在增长）；
  - `scrollTop` 保持 **1281 不变**；
  - gap `70 → 205` 持续增大；
  - pill 始终可见。
- 这是本次的负向对照观察：若 follow 抢回读者，`scrollTop` 会跳到尾部、gap 会归零；实际未发生。

### 3. `scroll-latest` 回到尾部并恢复跟随

点击 pill 后：

```text
returned ={"h":1957,"top":1462,"client":495,"gap":0,"pill":false}
following={"h":2069,"top":1574,"client":495,"gap":0,"pill":false}  // +900ms
```

- pill 立即隐藏，gap = 0。
- 之后 900ms 流继续增长 112px，`scrollTop` 继续跟到新尾部，gap 仍为 0，pill 不再出现。
- 返回时高度 1981→1957（−24），与 pill 卸载同时发生，不影响回尾判定。

### 4. 显式负向控制（故意错误期望）

另跑一个临时用例：同样 24px 上滚并保持 900ms 后，故意断言“跟随抢回读者、gap < 40”。结果按预期失败：

```text
negative-control held={"h":1958,"top":1259,"client":495,"gap":204,"pill":true}
Error: reader was stolen back to the tail: {"h":1958,"top":1259,"client":495,"gap":204,"pill":true}
expect(received).toBeLessThan(expected)
Expected: < 40
Received:   204
```

失败原因即产品实际行为：`scrollTop` 停在 1259，内容长到 1958，gap=204 且 pill 可见——读者没有被抢回尾部。
这也证明探针测到的是真实滚动值，而不是恒真断言。

临时 spec 与它产生的 `test-results` 目录均已删除；未改产品源码、docs 或既有测试。

## 判定

`passed`。三项验收在真实 Chromium 流式路径上均独立复现：

1. 增长帧 gap 恒为 0（58/58，max 0）；
2. 24px 上滚后 pill 可见，后续增长只增加 gap、不移动 `scrollTop`；
3. 点击 pill 回尾（gap<4）并在后续增长中保持跟随。

typecheck、build、指定 Vitest 回归也全部通过，无回归信号。

## 未覆盖边界

- 仅 Chromium（Playwright Desktop Chrome）；未跑 Firefox/WebKit，未跑 Linux。
- 未跑全量 webapp 单测、服务端套件或全量 Playwright 套件（focused 档）。
- 会话/项目切换、既有会话恢复：只核对了 `ChatScreen.tsx:209-215` 的重置代码，未做浏览器实测。
- 未覆盖多标签页、后台标签页节流、移动端/窄视口、`prefers-reduced-motion`、IME 输入。
- 未单独构造图片/异步 Markdown 布局、composer/question 面板尺寸变化、tool/task 行增长等
  ResizeObserver 路径；本次只验证了同一轮文本流式增长。
- rAF 采样覆盖不到亚帧绘制时机；`useLayoutEffect` 的提交前钉底由代码路径与零 gap 采样共同支持。
- 负向控制是“观念上的错误期望”，没有在运行中注入“跟随抢人”的故障实现；若需证明探针在故障注入下必然变红，可另做 monkeypatch 探针。
- 测试 harness 每次运行都会打印
  `left non-empty orphan directory /Users/huyaohua/.kaiming-worktrees/p-58ad582e022a/t-a42a4dfea8ec for review`；
  为既有 harness 清理行为，与本滚动修复无关。

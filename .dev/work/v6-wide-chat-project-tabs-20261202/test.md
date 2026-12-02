# v6 wide chat and project tabs test

- Task: `v6-wide-chat-project-tabs-20261202`
- Tester: `WideLayoutTest`（独立验证）
- Date: 2026-12-02
- Environment: `http://127.0.0.1:4173/v6`（服务器未重启）；omp headless WebKit；视口高度 900。未改源码/数据，未发送真实对话输入。
- Profile: `broad`（共享布局改动，无数据/契约变更；定向单测 + 浏览器布局/交互足够覆盖，不跑全量套件）。

## 命令与结果

```bash
cd kaiming/webapp && npm test -- v6-project-tabs.test.ts
# Test Files 1 passed (1) / Tests 3 passed (3) / Duration 438ms

cd kaiming/webapp && npm run typecheck
# tsc --noEmit，退出 0
```

浏览器侧（omp headless WebKit）：

```js
const tab = await browser.open({ name: "v6test", url: "http://127.0.0.1:4173/v6", viewport: { width: 1365, height: 900 }, app: "own" });
await tab.emulate({ viewport: { width: 1568, height: 900 } }); // 再切到 1920
await tab.click('[title="/Users/huyaohua/huyh/work/prepdex"]');
await tab.click('[title="/Users/huyaohua/huyh/work/aisuangua"]');
```

布局读取用 `getBoundingClientRect` 与 `getComputedStyle`，对齐判定容差 0.5px。

## 布局指标

测法：`.transcript-inner` 内容边缘 = `rect.left + padding-left`，内容宽 = `rect.width - padding-left - padding-right`；`.msg-body` 取所有可见元素去重后的 x/w；`.composer-inner` 取可见元素矩形。

| 视口 | transcript 内容 x / w | `.msg-body` x / w（条数） | `.composer-inner` x / w | 文档 scrollW / clientW |
| --- | --- | --- | --- | --- |
| 1365 | 304 / 641 | 304 / 641（17 条，唯一矩形） | 304 / 641 | 1365 / 1365 |
| 1568 | 306 / 840 | 306 / 840（17 条，唯一矩形） | 306 / 840 | 1568 / 1568 |
| 1920 | 422 / 960 | 422 / 960（17 条，唯一矩形） | 422 / 960 | 1920 / 1920 |

结论：三个视口下正文、工具行/消息体与 composer 左右边缘完全一致；1568 正文 840px、1920 正文 960px；1365 填满可用列 641px。均无横向滚动。1920 下 `.transcript-inner` 936→1056 的断点生效（内宽 1056，内容 960）。

## 顶栏页签

- 页签数量 3（≤3），顺序 `aisuangua`（当前，`aria-current="page"`）→ `prepdex`（`2 在跑`）→ `aijuese`；右侧为 `其他 1 个项目`。
- 切换器内容：「运行中 · 1」prepdex 6 分钟前；「其他项目 · 3」aijuese 3 天前、aistudy 上周、aisuangua 50 分钟前。即当前项目首选，运行中项目其次，空闲项目中 `aijuese`（3 天前）比被隐藏的 `aistudy`（上周）更近，占据第 3 槽，符合 current → running/pending → recent 规则。
- 切换 prepdex 后页签顺序变为 `prepdex 2 在跑`（当前）→ `aisuangua` → `aijuese`，说明当前项目立即移到首位、刚用过的 aisuangua 进入最近槽位。
- 长名称省略：真实项目名较短不可直接观察，使用浏览器内临时 DOM 文字替换做样式验证（不写入应用状态）：`.project-tab` 宽 180px（`max-width: 180px`），名称 span `clientWidth 136` / `scrollWidth 399`，`text-overflow: ellipsis`、`overflow: hidden`、`white-space: nowrap`；顶栏 `scrollWidth 1920 = clientWidth 1920`。随后恢复原文。

## 项目往返

1. 初始 aisuangua：URL `.../v6?project=p-9dddfbb382d8`，17 条消息；首条含 `思考 · 261 字`，末条含 `思考 · 293 字`；会话列表显示「为这个项目增加google oath登陆功能…」。
2. 点击 prepdex 页签：URL 变为 `.../v6?project=p-58ad582e022a`，`aria-current` 移到 prepdex，页签重排如上；prepdex 当前会话转录为空态（0 条消息，显示讨论引导），其会话列表中仍可读到既有条目。该空态属于 prepdex 当前会话自身状态，与页签/布局改动无关。
3. 点击 aisuangua 页签返回：URL 精确回到 `.../v6?project=p-9dddfbb382d8`，17 条消息恢复；首尾文本前缀与消息数均同切换前一致，会话列表条目一致。即各项目 URL 保持，aisuangua 原会话内容完整恢复。

## 负向控制

在 1920 下注入浏览器内样式并对同一对齐检查重跑三次（检查内容：全部可见 `.msg-body` 的唯一 x/w 与 transcript 内容边缘一致，且 composer 的 x/w 与其一致）：

| 步骤 | 检查结果 | content x/w | composer x/w | 失败原因 |
| --- | --- | --- | --- | --- |
| 基线 | pass | 422 / 960 | 422 / 960 | — |
| 注入 `.composer-inner{max-width:720px!important}` | **fail** | 422 / 960 | 542 / 720 | `composer x 542 != content x 422`；`composer w 720 != content w 960` |
| 移除注入后 | pass | 422 / 960 | 422 / 960 | — |

负向控制确实因目标约束（composer 宽度被压到 720px）失败，移除后恢复通过。

## 清理

- 已移除注入的 `<style id="negctl-composer">`；临时替换的长名称已恢复；页签/切换器未改变项目数据；测试标签页已关闭。
- 切换过程中 console 仅有 3 条 `Load request cancelled ... /sessions/.../stream`（切换会话时取消流订阅，非 JS 异常）。

## 结论

**PASS**。定向单测 3/3、typecheck 通过；1365/1568/1920 正文与 composer 对齐、宽度分别为 641/840/960，无横向滚动；顶栏 ≤3 页签且 current → running → recent 顺序、其他计数正确；长名称省略生效；prepdex→aisuangua 往返 URL 与 aisuangua 原会话完整恢复；负向控制按预期失败并能恢复。

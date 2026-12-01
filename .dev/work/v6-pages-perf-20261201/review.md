# Review · v6 页面性能与 backlog 读路径

- Task: `v6-pages-perf-20261201`
- Verdict: **passed**
- Scope: `kaiming/src/runtime/refs.ts`、`kaiming/src/runtime/backlog-store.ts`、`kaiming/webapp/src/v6/project/ProjectPage.tsx`、`kaiming/webapp/src/v6/inbox/InboxPage.tsx`、`kaiming/test/refs.test.ts`、`kaiming/test/backlog-store.test.ts`、`docs/technicalnew/v6-rebuild.md`、`docs/technicalnew/validation.md`。
- Review 独立读取代码、测试、文档与工作树 diff；未读开发聊天，未修改源码或用户数据；未重启 4173。验证范围为 focused，独立测试证据仍需 Test 阶段确认。

## 结论

未发现阻塞问题，也未发现本次补丁引入的功能性缺陷。`refExists` 对 `resolveRef(...).exists` 的真实值表在本机实测的 17 个边界场景中完全一致；解析期与缓存期两条警告路径都改用了 `refExists`，警告对象逐字节一致；旧实现对 5 条已存在规格引用产生 5 次假 git 调用（解析与缓存路径各 5 次），新实现为 0 次；项目页加载态与空态文案符合验收，错误路径仍显示可重试的错误横幅。第二轮复核确认，首轮记录的两个错误态文案问题（任务读取失败仍显示“正在读取 Task…”，backlog 读取失败仍显示“还没有待办”）均已修复。

## 变更锚点

- `refs.ts:74-97`：新增 `refExists`：`parseRef` → `insideProject` → `existsSync`/`statSync().isFile()` → `accessSync(R_OK)`；不读正文、不算 Git version。`resolveRef`（`:152-193`）保持原样。
- `backlog-store.ts:497-503`（解析期）与 `:619-628`（缓存命中时的 `freshSpecWarnings`）：唯一差异是 `!resolveRef(...).exists` → `!refExists(...)`；警告 `reason`/`line`/`excerpt`/`id` 与排序代码未动。
- `ProjectPage.tsx:437-460`：`loaded` 只在成功读取或空 `projectId` 时置 true，失败只置 `error`，不会假装加载成功；`:938-950` 错误横幅含 backlog/tasks/pending/aggregate 四路错误与“重试”。
- `ProjectPage.tsx:926-932`：任务页签改为 `N 进行中 · 共 M`。
- `ProjectPage.tsx:959-965`：想法/设计中/就绪/实施中/已完成计数在 `backlog.loaded` 前显示 `…`，实施中的 `c-run` 也受 `loaded` 约束。
- `ProjectPage.tsx:991-1016`：直接工作区在 `direct.length > 0 || tasksState.loading` 时出现，占位文案也由 `tasksState.loading` 控制，加载完成且为空时整体隐藏；待办泳道改为 `backlog.loaded &&` 才渲染。
- `ProjectPage.tsx:1090`：空态空句改为 `backlog.loaded && backlog.data.items.length === 0 && direct.length === 0`，读取失败时不再显示“还没有待办”。
- `InboxPage.tsx:384-387`：空态为“这个项目目前没有待答问题。”；`:605-607` 页脚保留唯一一次“处理完这里，工作会自己继续。”，重复句已消除。
- 测试：`refs.test.ts:16-25`（含 `spec.md#不存在的标题` 仍为 true，与旧语义一致）；`backlog-store.test.ts:175-199` 假 git 负向控制。
- 文档：`v6-rebuild.md:173-183`（读路径与加载中计数规则）；`validation.md:470-487`（实现、实测与边界）。

## 独立验证证据

### 1. `refExists` 与旧 `resolveRef(...).exists` 值表一致

在 `/tmp` 建项目目录（非仓库、已删除），同时导入工作树 `refs.ts` 的 `resolveRef` 与 `refExists`，逐项比较：

```
"spec.md" resolveRef.exists=true refExists=true ok
"spec.md#H" true true ok
"spec.md#NO-SUCH" true true ok
"empty.md" true true ok
"missing.md" false false ok
"dir" false false ok
"sub/../spec.md" true true ok
"../outside.md" false false ok
"/etc/passwd" false false ok
"jira:PROJ-1" false false ok
"repo:spec.md" true true ok
"   " false false ok
"link-in.md" true true ok
"link-out.md" true true ok
"link-broken.md" false false ok
"fifo" false false ok
"secret.md"（chmod 000） false false ok
mismatches=0
```

覆盖：无效/空引用、非 repo scheme、绝对路径与越界路径、目录、FIFO、断链、项目内符号链接、不可读文件、空文件、缺失标题。`#heading` 不影响“存在性”与旧实现一致（旧实现只用 `headingFound` 表达标题缺失）。项目外符号链接在旧、新实现中都是 `true`（基于 `resolve` 的词法包含判断），这是既有行为，不是本次引入。
唯一可构造的语义差异只在旧实现“文件存在但读取本身失败”的情形（如超过 2 GiB 文件触发 `readFileSync` 上限、fd 耗尽），旧实现会误报不存在，新实现报存在；这是更准确的判定，不影响正常规格文件。

### 2. 解析期与缓存期两条警告路径都覆盖、警告不变

用 `git show HEAD:...` 取出旧 `refs.ts`/`backlog-store.ts` 到 `/tmp`，与工作树文件分别加载同一 fixture（存在/缺失/越界/Jira/缺失标题/关闭无说明），对比 `parseBacklog` 的警告 JSON：

```
WARNINGS_IDENTICAL
[{"line":5,"excerpt":"### B-1 有规格","reason":"规格引用不存在：docs/missing.md","id":"B-1"},
 {"line":5,...,"reason":"规格引用不存在：../escape.md",...},
 {"line":5,...,"reason":"规格引用不存在：jira:X-1",...},
 {"line":16,"excerpt":"### B-3 关闭无说明","reason":"关闭了却没有写说明","id":"B-3"}]
```

存在标题引用（`docs/ok.md#缺失标题`）不产生警告，与旧行为一致。

### 3. 旧实现对每条引用启动 Git，新实现为零

同一 `/tmp` 项目（5 条已存在 `规格` 引用），把假 `git` 放在 `PATH` 最前，脚本写入 marker 后 `exit 1`：

```
OLD first warnings=5
OLD second warnings=0
OLD cached-path fake-git invocations=5
OLD_CODE_FAKE_GIT_INVOCATIONS=5      # 首次解析路径
NEW first warnings=5
NEW second warnings=0
NEW cached-path fake-git invocations=0
NEW_CODE_FAKE_GIT_INVOCATIONS=0 (marker absent)
```

即：旧实现在解析期与缓存命中 `freshSpecWarnings` 期都会逐引用启动 Git；新实现两条路径均为 0，且警告数量/内容一致。这也证明 `backlog-store.test.ts:175-199` 的负向控制不是自证：假 git 会在旧实现上留下 marker，新实现不留下。

### 4. 读路径没有其他逐引用 Git

- `grep -rn "resolveRef|refExists|parseRef" kaiming/src kaiming/test`：`src` 中 `resolveRef` 只出现在 `refs.ts` 自身；`backlog-store.ts` 仅在 `:500`、`:623` 调用 `refExists`，写路径 `:740`、`:794` 仍只用 `parseRef`。
- `backlog.list`/`backlog.get`（`read-methods.ts:676-740`）都只调用 `readBacklog`；缓存命中时只走 `freshSpecWarnings`，未命中时走 `parseBacklog`，两者都已替换。
- 写路径语义未变：`addItem`/`updateItem` 仍然只用 `parseRef` 做参数校验（旧代码即如此），缺失规格只产生 warning、不阻断写入；`withProjectLock`、原子写、读回与缓存 stamp（`mtimeMs`+`size`）均未改动。

### 5. UI 状态与文案

- `loaded` 语义：`useBacklog` 成功时 `setLoaded(true)` 与 `setError(null)`；失败只 `setError`，`loading` 在 `finally` 置 false，且 `readWithTimeout` 15s 拒绝，因而“永远转圈”被转换为可见错误 + 重试（`ProjectPage.tsx:419-425、437-460`）。`useTaskRows` 同构（`:549-610`）。
- 项目页：加载期间统计为 `…`（截图复核加载后为 `0 想法 / 0 设计中 / 36 就绪 / 1 实施中 / 4 已完成`）；无直接 Task 时不再渲染“直接工作”空块；页签显示 `任务 1 进行中 · 共 9`（`project-board.webp`）。
- 等你决定页：空态只有“这个项目目前没有待答问题。”，页脚说明各出现一次（`inbox-empty.webp`）；空态同时受 `error === null` 约束，失败时不会伪装成“没有待答问题”。
- 无测试引用旧文案（`grep -rn "直接工作|没有待答问题|进行中" kaiming/webapp` 仅命中实现文件），不存在文案回归；ARIA/键盘路径未改动。

### 6. 命令与结果

在 `kaiming/` 下执行：

```
npx vitest run test/refs.test.ts test/backlog-store.test.ts
  → 2 files / 37 tests passed
npx vitest run test/backlog-store.test.ts test/refs.test.ts test/backlog-rpc.test.ts \
  test/server-read.test.ts test/design-completion.test.ts test/backlog-tools.test.ts
  → 6 files / 92 tests passed
npx tsc --noEmit                       → exit 0
npm --prefix webapp run typecheck      → exit 0
```

假 git 机制单独验证：`PATH=<tmp>/bin:$PATH node -e "execFileSync('git',...)"` 会命中假脚本；测试内部用 `try/finally` 恢复 `process.env.PATH`，临时目录唯一且进入 `dirs` 清理，未发现跨用例 PATH 泄漏或并发污染（同文件用例串行）。

### 7. 文档抽查

`validation.md` 的“4 files / 74 tests”与实测文件用例数（26+11+8+29=74）一致；加载规则（`…`、0 是已加载后的事实、空态只出现一次）与实现一致。基准耗时（4173 旧实例 5678ms、4183 新实例 18/5ms）未复测，见下。

## Delta 复核（第二轮）

主代理在首轮报告后修复了上述两个错误态文案问题；工作树中源代码其余部分未变（`git diff HEAD` 中 `ProjectPage.tsx` 仅这两处条件变化，`validation.md` 补充了独立 Test 记录）。

1. **任务读取失败的占位文案（已解决）**：`ProjectPage.tsx:991` 为 `direct.length > 0 || tasksState.loading`，`:994` 为 `{tasksState.loading && …}`。`useTaskRows` 的 `loading` 初始 true，`finally` 在首次尝试后置 false；`task.list` 失败后 `loaded=false`、`loading=false`，直接工作区隐藏，不再永久显示“正在读取 Task…”。写法与同页 Task 表占位（`:1259`）一致，错误横幅与 5s 自动重试仍在。
2. **backlog 读取失败的空句（已解决）**：`ProjectPage.tsx:1090` 为 `backlog.loaded && backlog.data.items.length === 0 && direct.length === 0`。首次读取失败时 `loaded=false`，不再与错误横幅同时显示“还没有待办”；成功读取到空 backlog 时仍显示，加载中仍由 `:1016` 的“正在读取待办…”承担。

复核：`npm --prefix webapp run typecheck` exit 0；两处条件与 `useBacklog`/`useTaskRows` 的 `loaded`/`loading` 赋值路径核对一致。主代理另报告 webapp 24/161 测试、`npm --prefix webapp run build` 通过及加载完成空态不再显示直接工作区；Review 未重跑构建（会写 `dist`）。

## 非阻塞备注与残留风险

1. ~~任务读取失败时“正在读取 Task…”会保留~~：**已在第二轮修复并复核**，`ProjectPage.tsx:991,994` 改用 `tasksState.loading`，`task.list` 首次失败后直接工作区整体隐藏，错误横幅（`:938-950`）与自动重试保留。
2. ~~backlog 首次读取失败时仍有“还没有待办”空句~~：**已在第二轮修复并复核**，`ProjectPage.tsx:1090` 改为 `backlog.loaded && …`，读取失败时不再与错误横幅并存；成功读取空 backlog 时仍显示该空句。
3. **切换项目不重挂载**：`ProjectPage` 无 key，`projectId` 变化时 `loaded` 仍为 true，可能短暂显示上一个项目的已加载看板；既有行为，本次“加载前显示 …”不覆盖该场景。
4. **`resolveRef`/`versionOf`/`headingExists` 目前没有生产调用方**（仅 `test/refs.test.ts` 使用），保留未删属死代码而非缺陷；后续可评估删除或标注为测试/外部接口。
5. **`refExists` 的可读性判断改用 `accessSync(R_OK)`**：与旧 `readFileSync` 在 POSIX ACL、fd 耗尽、>2 GiB 文件等极端场景可能不同；实测的普通权限、目录、FIFO、符号链接全部一致，未发现实际影响。
6. **基准数字未独立复现**：未重启 4173、未复制 prepdex 数据目录跑 4183；性能修复由“旧实现 5 次/新实现 0 次假 git 调用 + 警告一致”证明，页面证据来自实现提供的隔离环境截图。4173 需重启后才会运行新代码。
7. **工作树中的 `AGENTS.md` 改动**（指向未跟踪的 `.agents/skills/wechat-tech-article/SKILL.md`）与本 Task 无关，按“用户改动保留”处理，未纳入本次 Review 结论。
8. **`validation.md` 末尾仍写“独立 Review/Test 待补”**，但该节已加入 `PagesPerfTest` 记录且本 Review 已完成；结算时应改为最终状态，属文档一致性问题而非代码问题。

## 阻断项

无。

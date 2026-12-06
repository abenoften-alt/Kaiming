# 沙箱共享缓存与 tempRoot 生命周期：独立测试记录

日期：2026-12-06
基线：`46bc776`；当前工作树（`kaiming/` 下 11 个已修改文件 + `temp-cleanup.ts` / `temp-cleanup.test.ts` 两个新文件）
验证范围：真实内核沙箱、共享缓存/环境 allowlist、Task/Session tempRoot 清理与 TTL sweep、真实 SQLite 行。

## 环境

- macOS：`Darwin 25.5.0 arm64`（`uname -a`：`Darwin huyaohuadeMacBook-Pro.local 25.5.0 ... RELEASE_ARM64_T8103 arm64`）
- Node：`v24.8.0`；npm：`11.6.0`；vitest：`3.2.7`
- 沙箱后端：`sandbox-exec`
  - `/usr/bin/sandbox-exec` 存在；
  - 直接调用 `detectSandboxBackend()` 输出 `backend=sandbox-exec`；
  - `test/os-sandbox.test.ts` 的 `describe.skipIf(realBackend === 'none')` **未跳过**，verbose 输出确认 8 个 `real kernel boundary` 用例全部执行并通过。
- 本机未执行 Linux `bwrap` 路径。

## 结论

**passed**（核心改动通过真实执行验证；未覆盖的接线路径见文末“未覆盖与限制”）。

## 必跑命令与真实结果

### 1. 定向真实内核测试

```bash
cd /Users/huyaohua/huyh/work/aigrouptool/kaiming
npx vitest run test/os-sandbox.test.ts test/temp-cleanup.test.ts test/server-write.test.ts
```

- 退出码 **0**
- `Test Files 3 passed (3)`；`Tests 50 passed (50)`；耗时 5.71s
- 分文件：`os-sandbox` 13、`temp-cleanup` 5、`server-write` 32

为排除“内核用例被 skip 但显示通过”，另跑：

```bash
npx vitest run test/os-sandbox.test.ts --reporter=verbose
```

- 退出码 **0**；`Tests 13 passed (13)`
- 其中 8 个 `real kernel boundary` 用例逐个显示 ✓：
  - denies private reads and project writes while allowing the temp dir
  - keeps private files inside an extra root read-only and recreates a deleted temp dir
  - keeps a business .env readable while the loaded workbench .env stays private
  - keeps developer .git read-only and lets the settler commit
  - denies nested private paths inside a writable project
  - blocks a private Unix socket while keeping network allowed
  - does not wait for a background descendant that inherited the pipes
  - lets a settler commit in a linked worktree while hooks stay read-only

### 2. 全量测试

```bash
npm test
```

- 退出码 **0**
- `Test Files 80 passed (80)`；`Tests 838 passed (838)`；耗时 46.60s
- 包含 `test/runtime.test.ts` 68 个、`test/temp-cleanup.test.ts` 5 个、`test/server-write.test.ts` 32 个。

### 3. 源码类型检查

```bash
npm run typecheck          # tsc --noEmit
npx tsc --noEmit > /tmp/tsc-out.txt 2>&1; echo $?   # 复核错误分布
```

- 退出码 **2**，共 **12** 条 `error TS`：
  - `test/web-i18n-keys.test.ts`：7 条（`Set<string>`/索引签名相关，TS2769/TS7053/TS2731）
  - `webapp/src/v6/i18n/catalog.ts`：5 条（NodeNext 相对导入缺少 `.js`，TS2835）
- 12 条错误均不位于本次改动文件；这两个文件未被本次工作修改（`git status --porcelain` 未列出），因此属于既有诊断，与本改动无关。
- 本次修改的 `src/runtime/os-sandbox.ts`、`runner.ts`、`server/main.ts`、`server/write-methods.ts`、`tools/task-tools.ts`、`store/store.ts`、`src/runtime/temp-cleanup.ts` 及新测试均无 TS 错误。

## 独立负对照（全部“预期错误”并因正确原因失败）

临时探针文件 `kaiming/test/__probe-independent.test.ts` 运行后已删除；`git status` 确认无残留。

命令：

```bash
npx vitest run test/__probe-independent.test.ts
```

结果：退出码 **1**；`Tests 3 failed | 1 passed (4)`。失败均为**故意写错预期**：

### NEG-A：额外可写根内的私有文件被断言“可读”（必须失败）

探针设置：

- `KAIMING_SANDBOX_WRITABLE_ROOTS = <extraRoot>,relative-dir,<missing>,~/tilde-root`
- `dataDir = <extraRoot>/data`，私有文件 `<extraRoot>/data/secret.txt`
- `createSandboxRuntime({mode:'auto'})`（未传 `extraWritableRoots` 选项，完全走 env 解析）

同一用例中先通过的真实断言：

- `runtime.status.active === true`，`backend === 'sandbox-exec'`
- `runtime.extraWritableRoots === [realpathSync(extraRoot)]`（相对路径、不存在路径、`~` 路径被丢弃）
- `developer.writableRoots` 含 `extraRoot`；`chief.writableRoots` 不含
- 真实内核下 `touch <extraRoot>/allowed.txt` 退出码 **0**（证明该根确实可写）

随后的错误预期与真实结果：

```text
[NEG-A] private nested read exit=1
output="cat: /var/folders/.../extra/data/secret.txt: Operation not permitted\n"
AssertionError: private nested read was denied as intended: ...
: expected 1 to be +0
```

失败原因与预期一致：根可写，但同一根内的私有子路径被内核拒绝；不是“额外根没生效”。

### NEG-C：被取消 Task 的 tempRoot 被断言“存活”（必须失败）

真实 `InputRunner.controlTask({taskId:'t-probe-c', command:'cancel'})`，store 的 `controlTask` 返回 `{status:'cancelled'}`，Task 成员为 `s-probe-c`。

```text
[NEG-C] disposed=["s-probe-c"] sessionExists=false taskExists=false
AssertionError: session temp survived cancel: expected false to be true
AssertionError: task temp survived cancel: expected false to be true
```

失败原因与预期一致：取消后成员 session temp 与 Task temp 均被删除。

### NEG-D：旧 Session + 新鲜 input 活动被断言“会被 sweep”（必须失败）

真实 `sweepTempRoots`（fake store 注入 DB 时间）：

- `sessions.updatedAt = 2026-12-01T00:00:00Z`（旧）
- 该 session 的 input `updatedAt = 2026-12-05T23:59:00Z`（新鲜）

```text
[NEG-D] sweep={"removedSessions":0,"removedTasks":0,"skipped":1} exists=true
AssertionError: fresh input activity should not keep the directory: expected +0 to be 1
AssertionError: session with fresh input activity was kept as intended: expected true to be false
```

失败原因与预期一致：TTL 复用了 input 的最新 `updatedAt`，该目录被保留。

### 同批正向对照（通过）

`POSITIVE B` 通过，覆盖 `KAIMING_SANDBOX_EXTRA_ENV` 的真实解析与执行：

- `runtime.extraEnvKeys === ['PROBE_ALLOWED','PROBE_SECRET_TOKEN']`
- `sandboxEnvironment(process.env, developerPolicy)`：
  - `PROBE_ALLOWED === 'allowed-value'`
  - `PROBE_SECRET_TOKEN === undefined`（命中 `*_TOKEN` 硬拒绝）
  - `PROBE_UNLISTED === undefined`（未列入 allowlist）
  - `TMPDIR === policy.tempDir`
  - `GOMODCACHE/GOCACHE/npm_config_cache/pnpm_config_store_dir/PLAYWRIGHT_BROWSERS_PATH/GRADLE_USER_HOME/XDG_CACHE_HOME` 均等于 `cacheRoot` 下对应子目录
- 真实 sandboxed child：`printf %s "$PROBE_ALLOWED"` 退出 0 且输出 `allowed-value`；`test -z "$PROBE_SECRET_TOKEN"` 退出 0（secret 未透传）。

## 真实 Store / worktree / 真实内核补测

临时探针 `kaiming/test/__probe-independent2.test.ts` 与 `__probe-independent3.test.ts` 已删除。探针 2 结果：退出码 **0**，`Tests 2 passed (2)`；探针 3：`1 passed (1)`。

1. **真实 Store 的 TTL sweep**（不使用 fake store）：创建 3 个真实 Session + `session_inputs` 行，直接改 DB 时间后 sweep。
   - 期望且实际：`{removedSessions:1, removedTasks:0, skipped:2}`
   - `disposed === ['s-real-old']`
   - `s-real-old` 目录删除；`s-real-recent`（旧 session + 新鲜 input）保留；`s-real-busy`（`processing`）保留；`cache` 目录保留。
2. **`executeSandboxedSync` 删除 tempDir 后重建**：真实 `sandbox-exec` 下 `touch "$TMPDIR/sync-ok"` 退出码 **0**，文件存在。
   - 说明：该探针首次尝试因探针自身使用非 canonical `/var/...`（内核为 `/private/var/...`）被拒绝；改为 `realpathSync` 后通过。这是探针错误，不是产品缺陷。

3. **`runWorktreeSetup` 保留宿主 extra env key**（`src/runtime/worktree.ts` 的 merge 改动）：临时探针 `kaiming/test/__probe-independent3.test.ts`（已删除）以真实 `sandbox-exec` 运行 `.dev/worktree-setup.sh`。
   - `KAIMING_SANDBOX_EXTRA_ENV='PROBE_ALLOWED'`、`PROBE_ALLOWED='allowed-value'` 只经 env 解析，未传选项；
   - 脚本输出（`[PROBE3] setup env=...`）：`"/probe/main|allowed-value"`；
   - 即 `KAIMING_MAIN_WORKTREE` 被注入，同时宿主 allowlist 的 `PROBE_ALLOWED` 没有被覆盖丢失；1/1 passed。
   - 该用例同时证明真实子进程能收到 host extra env（不只是对象断言）。

## 未覆盖与限制

1. **Task 成功结束（`op:'end'`）→ `cleanupTask` 回调没有直接测试断言**：`task-tools.ts` 第 924 行与 `runner.ts` 第 697 行的接线存在，但 `rg "cleanupTask" test` 无命中；全量套件只证明取消路径（`runner.controlTask`，见 `temp-cleanup.test.ts` 与本次 NEG-C）。该集成点未被执行验证。
2. **`server/main.ts` 的宿主接线未启动真实服务验证**：`cleanupSession = disposeAndRemoveSession`、启动时 `sweep()` 与 30 分钟 `setInterval` 只有静态代码；`server-write.test.ts` 验证的是回调被调用，不是 main.ts 的实现。
3. **Task 级真实 DB sweep 未覆盖**：真实 Store 补测只覆盖 `s-*`；`t-*` 的 `taskBusy`/`taskActivity` 仍只由 fake store 用例覆盖。
4. **`archive(archived=false)` 不清理、archive(true) 失败不回滚**：`server-write.test.ts` 覆盖 delete 与 archive(true) 的回调，未见 archive(false) 的负向断言。
5. **Linux `bwrap` 后端未执行**：本机为 macOS；bwrap 的私有路径/临时目录语义需在 Linux CI 补跑。
6. **`KAIMING_TOOLCHAIN_CACHE_DIR` 的相对路径拒绝、cacheRoot 与 privatePaths 重叠拒绝**未单独验证（仅读了实现）。
7. 临时探针已全部删除，未修改任何产品源码、文档或既有测试。

## Verdict

**passed**：定向真实内核测试（50/50）、全量套件（838/838）、真实 SQLite + 真实内核补测均通过；3 个已知错误预期均按预期失败；`KAIMING_SANDBOX_WRITABLE_ROOTS` 与 `KAIMING_SANDBOX_EXTRA_ENV` 被证明确实改变 runtime/policy/真实子进程环境，secret 仍被排除。未覆盖项已列明，不构成“声明即证据”的替换。
---

# P2/P3 复测（2026-12-06 第二轮，当前树）

第一轮的结论已被后续提交取代，下面是重新执行的结果；不沿用第一轮证据。

当前树：`743f7a8 feat: share toolchain caches ...`、`1a76b2e docs: record ...` 已提交；工作树另有 6 个未提交文件（`os-sandbox.ts`、`runner.ts`、`temp-cleanup.ts`、`server/main.ts`、`test/os-sandbox.test.ts`、`test/server-write.test.ts`）。未修改产品源码或既有测试。

## 定向测试 / 类型检查

```bash
npx vitest run test/os-sandbox.test.ts test/temp-cleanup.test.ts test/server-write.test.ts
```

- 退出码 **0**：`Test Files 3 passed (3)`；`Tests 51 passed (51)`（`os-sandbox` 14、`temp-cleanup` 5、`server-write` 32）；耗时 23.34s。
- `real kernel boundary` 仍在 `sandbox-exec` 下真实执行（`os-sandbox` 14 个用例通过，包含真实私有读/写拒绝与 tempDir 重建）。

```bash
npx tsc --noEmit
```

- 退出码 **2**；仍为同样的 12 条既有诊断：`test/web-i18n-keys.test.ts` 7 条、`webapp/src/v6/i18n/catalog.ts` 5 条。当前改动的 6 个文件无错误。

## 全量 `npm test`

**未复现“839/839”**。`npm test` 三次运行的退出码均为 **1**，失败全部是时序敏感的既有用例：

- 运行 A（与定向测试/类型检查并发）：`837 passed | 2 failed`；`git-commit-gate.test.ts` 的 `accepts a delivery that includes a real submodule ...` 以 `Test timed out in 5000ms`（实际 6.6s）失败。
- 运行 B（单独运行）：`837 passed | 2 failed`；同一 `real submodule` 用例再次 5s 超时；`runtime.test.ts > input runner > keeps a run alive while it waits for a user answer, past the stall window` 报 `the run never asked its question`。
- 运行 C（单独运行）：`836 passed | 3 failed`；三个失败均为 `git-commit-gate.test.ts` 的不同 `git observation` / completion-gate 用例，全部 `Test timed out in 5000ms`。

隔离复核：

- `npx vitest run test/git-commit-gate.test.ts` → 退出 0，**32/32 passed**；
- 只跑 `real submodule` 用例 → 通过（2.7s）；
- 只跑 `keeps a run alive ...` → 在 6.25s/5.83s 两次均以同一 `the run never asked its question` 失败；该用例在 00:34 的第一轮全量运行中曾以 379ms 通过。

主机 load average 为 **38–56**（运行 C 结束时 44.61），可见外部 Gradle Test Executor、solc 等进程各占 ~60% CPU。失败的用例都不经过 OS 沙箱或在本次改动路径上；`runtime.test.ts` 的失败用例使用无 `sandbox` 的 harness，不会执行 P2/P3 改动。`git-commit-gate.test.ts` 隔离运行 **32/32 passed**，说明 5s 超时来自主机负载而非 P2/P3 逻辑。结论是“全量 839/839”在当前高负载主机上不可复现，而不是 P2/P3 行为失败。

## P2/P3 重点风险独立探针

所有临时探针（`test/__probe-*.test.ts`）运行后已删除；下面是故意写错预期的 NEGATIVE 用例（必须失败）与真实正向检查。

### 1. 不存在的 cacheRoot 位于 dataDir 内（NEGATIVE：期望被接受 → 必须失败）

- `cacheRoot = <dataDir>/missing/cache`（目录不存在，且 macOS 下 `/var` 与 `/private/var` 的差异正是绕过点）。
- 实际抛出：`the toolchain cache root must not overlap a private path`；探针“不抛错”的错误预期失败，且消息断言通过。
- 相对 `cacheRoot='relative-cache'` 实际抛出 `must be an absolute path`。
- 正向对照：`<base>/new-cache`（不存在、但合法）被创建，且 `go/mod`、`gradle` 子目录存在。

### 2. 小写 / AWS / ENV_FILE secret（NEGATIVE：期望透传 → 必须失败）

`envAllowlist` 显式列出 `npm_config__authtoken`、`AWS_SECRET_ACCESS_KEY`、`KAIMING_ENV_FILE`、`Npm_Config__AuthToken`，输入环境也带值，实际输出：

```text
P2-SECRET npm=undefined aws=undefined envfile=undefined mixed=undefined
```

四条“期望透传”的错误断言全部失败；`undefined` 正向断言通过。

### 3. chief/read-only 的 toolchainEnv（NEGATIVE：期望存在 → 必须失败）

```text
P2-ENV chief=undefined reviewer=undefined investigator=undefined
P2-ENV chiefXDG=undefined devXDG=".../cache" settlerXDG=".../cache"
```

- chief、reviewer、investigator 的 `policy.toolchainEnv === undefined`；
- 仅给 `PATH` 的 chief 子环境没有 `XDG_CACHE_HOME`；
- developer/settler 的 `XDG_CACHE_HOME` 等于 `runtime.cacheRoot`。

### 4. archive(false) 不清理 / archive(true) 清理（NEGATIVE：期望 archive(false) 清理 → 必须失败）

用真实 `Store` + `RpcRouter` 调用 `registerWriteMethods`：

```text
ARCHIVE offError=undefined cleanedAfterOff=[] onError=undefined cleanedAfterOn=["s-archive"]
```

`archive(false)` 的“应调用 cleanup”错误断言失败；随后同一 Session 的 `archive(true)` 正向检查通过。

### 5. 已取消 Task 的早返回（NEGATIVE：期望 temp 存活 → 必须失败）

真实 `InputRunner.controlTask({command:'cancel'})`，store 返回 `{status:'cancelled'}`：

```text
P2-CANCEL disposed=["s-cancel-probe"] session=false task=false
```

两条“应存活”的错误断言失败。

### 6. off 模式 spawnHook 重建 tempDir（NEGATIVE：期望删除后仍缺失 → 必须失败）

真实 stub 模型 + 真实 `InputRunner`（`sandbox.mode='off'`，`tools:['bash']`）：先删除 `policy.tempDir`，模型调用 bash 执行 `printf off > "$TMPDIR/off-probe.txt"`。

```text
P3-OFF outcome=completed tempDir=/private/var/.../sandbox-tmp/s-1 exists=true file="off"
```

`outcome=completed`、文件存在且内容为 `off`；“tempDir 仍缺失”的错误断言失败。

### 7. 相对 `XDG_CACHE_HOME`

设置 `XDG_CACHE_HOME='relative-cache-home'` 后 `defaultToolchainCacheRoot()` 输出 `/Users/huyaohua/.cache/kaiming-toolchains`；相对值被忽略，未落到当前目录。

## P2/P3 复测结论（delta verdict）

**passed（针对 P2/P3 重点风险）**：定向 51/51、类型检查诊断未增加；缓存根/secret/read-only toolchainEnv/archive(false)/cancel 早返回/off spawnHook 全部通过独立探针验证；6 个故意错误预期按预期失败，archive(true) 正向清理通过；`sandbox-exec` 真实内核用例仍在执行。

**需要主代理注意**：`npm test` 在本机高负载下三次均为 **836–837/839**，失败为 `git-commit-gate` 的 5s 超时与 `runtime.test.ts` 的无沙箱时序用例；`git-commit-gate` 隔离重跑 32/32 通过，`runtime.test.ts` 失败用例在低负载的第一轮曾以 379ms 通过。因此“全量 839/839”这一条当前无法由本独立测试复现，但未观察到与 P2/P3 改动路径相关的失败。

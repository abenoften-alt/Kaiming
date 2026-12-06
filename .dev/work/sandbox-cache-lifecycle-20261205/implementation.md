# 沙箱工具链缓存与 tempRoot 生命周期：实施记录

日期：2026-12-05
基线与 Plan：`46bc776`；`.dev/work/sandbox-cache-lifecycle-20261205/plan.md`
验证档：`broad`

## 实际改变

### 共享缓存与环境

- `kaiming/src/runtime/os-sandbox.ts`
  - `SandboxRuntime` 新增 `cacheRoot`、`extraWritableRoots`、`extraEnvKeys`；`SandboxPolicy` 新增宿主计算的 `toolchainEnv`。
  - `createSandboxRuntime` 默认共享根 `${XDG_CACHE_HOME:-~/.cache}/kaiming-toolchains`（可由 `KAIMING_TOOLCHAIN_CACHE_DIR` 覆盖），预建 `go/mod`、`go/build`、`npm`、`pnpm/{store,cache,state}`、`playwright`、`gradle`，并校验不与 privatePaths 重叠。
  - `KAIMING_SANDBOX_WRITABLE_ROOTS`：逗号分隔、绝对、已存在的 canonical 目录；只加入 developer/designer/tester 与 settler 的 `writableRoots`，read-only 角色不加。
  - `KAIMING_SANDBOX_EXTRA_ENV`：逗号分隔的变量名透传 allowlist；只传宿主已有值。
  - `BASE_ENV` 补齐 Go、npm/pnpm、Playwright、Gradle 的缓存变量。
  - 计算型环境：`GOMODCACHE`、`GOCACHE`、`npm_config_cache`、`npm_config_store_dir`（旧 pnpm 兼容）、`pnpm_config_store_dir/cache_dir/state_dir`、`PLAYWRIGHT_BROWSERS_PATH`、`XDG_CACHE_HOME`、`GRADLE_USER_HOME`、`GRADLE_OPTS=-Dorg.gradle.daemon=false`。
  - `sandboxEnvironment` 在 `BASE_ENV`/`envAllowlist` 之前硬拒绝 secret 集与 `*_API_KEY/*_TOKEN/*_SECRET/*_PASSWORD` 后缀；计算型 toolchain env 覆盖宿主同名值；`TMPDIR/TEMP/TMP` 仍由宿主固定。
  - `executeInSandbox` 与 `executeSandboxedSync` 执行前重建 `policy.tempDir`。

### tempRoot 回收

- 新增 `kaiming/src/runtime/temp-cleanup.ts`
  - `removeSessionTemp` / `removeTaskTemp`：仅接受 `s-*`/`t-*` 的安全 id，只有目录存在才删除。
  - `disposeAndRemoveSession`：先 `registry.dispose`，再删目录。
  - `cleanupTaskTemp`：清理 Task 全部成员 session 与 `tempRoot/<taskId>`；不删除长期 Chief。
  - `sweepTempRoots`：只扫描 `sandbox.tempRoot` 的 `s-*`/`t-*`；按 DB `updatedAt`（无记录用目录 mtime）24h TTL；跳过 `processing`/`queued`。
- `task-tools`：成功 `endTask` 后调用 `cleanupTask` 回调（best-effort）。
- `runner`：`controlTask(cancel)` 在 `finalizeControl` 后清理 Task；Task 上下文注入回调。
- `write-methods`：`session.cleanup` 成功后、`session.archive(archived=true)` 成功后调用宿主 `cleanupSession`；失败不回滚已完成的写操作。
- `server/main.ts`：`cleanupSession` 使用 registry + `disposeAndRemoveSession`；启动/30 分钟 interval 调用 `sweepTempRoots`（`unref`），日志只报非零结果。
- `store.getSession` 返回 `updatedAt`，供 TTL 使用；不改 schema。
- Review P2/P3 补修：不存在的 cacheRoot 先按最近存在祖先 canonical 化再校验，避免 macOS `/var` vs `/private/var` 绕过；secret 检测大小写归一、补 `KAIMING_ENV_FILE` 与 `AUTH_*TOKEN/SECRET/PASSWD/PRIVATE_KEY`；`toolchainEnv` 只放 workspace-write/git，read-only 保持宿主 XDG；30 分钟 sweep timer 在 close 清理；`cleanupTaskTemp` 按实际删除计数；off 模式 spawnHook 也重建 tempDir。

## 执行检查

- `npx vitest run test/os-sandbox.test.ts`：**14/14 passed**（真实 `sandbox-exec`；包含 extra root 内 private 文件仍拒绝、删除 tempDir 后命令自动重建、角色缓存范围、环境 secret 硬拒绝、缺失 cacheRoot 位于 dataDir 内拒绝）。
- `npx vitest run test/temp-cleanup.test.ts`：**5/5 passed**（精确删除、dispose 顺序、processing/queued 跳过、fresh 跳过、近期 input 活动跳过、mtime orphan、非法 id、cache/无关目录保留、已取消 Task 的早返回清理）。
- `npx vitest run test/server-write.test.ts`：**32/32 passed**（session delete/archive(true) 调用宿主 cleanup 回调；archive(false) 不调用）。
- `npm test`：**80 files / 839 tests passed**（P2/P3 修复后开发全量；独立 Test 在主机 load 38–56 下复跑出现无关 `git-commit-gate` 超时，隔离重跑 32/32，未归因于本改动）。
- `npm run typecheck`：源码/新测试无错误；仍输出既有的 12 条 webapp i18n 诊断和 `test/web-i18n-keys.test.ts` 既有诊断，非本次文件。
- Review 修复：已取消 Task 的早返回路径也清理；TTL 改用 session inputs 的最新 `updatedAt`（不是仅 `sessions.updatedAt`）；P2 canonical/secret/read-only env 与 3 个 P3 已补；独立 Test 第二轮重点探针全部通过（6 个错误预期失败）。
- 独立 Test **passed**：真实 `sandbox-exec`，聚焦 51/51；P2/P3 第二轮重点探针全部验证；报告 `.dev/work/sandbox-cache-lifecycle-20261205/test-independent.md`。

## C1 handoff

- prepdex 当前有未提交 active Task `t-7f492bec977e` 与工作区改动，本工作包未直接修改 prepdex。
- Kaiming 提供共享 `GRADLE_USER_HOME`、`GRADLE_OPTS=-Dorg.gradle.daemon=false`、`TMPDIR`；prepdex 侧仍需：
  - `Test` JVM `java.io.tmpdir` 读 `TMPDIR`；
  - Kotlin compiler（`kotlin.compiler.execution.strategy=in-process` 或 daemon 选项）与 Gradle daemon 的旧 `TMPDIR` 处理；
  - 该改动应在 prepdex 自己的 Task/工作区完成并独立验证。

## 边界

- 共享缓存是性能设施，不是跨 Task 安全隔离；默认根为空，不开放宿主 `~/.gradle`/`~/.m2` 配置。
- 共享 `GRADLE_USER_HOME` 会丢用户级 `~/.gradle` 配置；本机已确认不存在，Linux 上线前仍需复核。
- 真实内核测试只在当前 macOS 运行；Linux bwrap 未在本机执行。
- TTL 可能删除长期空闲但会恢复的 session temp；执行前重建是兜底，临时目录不作为持久工作区。
- `registry.dispose` 不会主动杀已脱离的 Gradle/Kotlin daemon；共享根和 `GRADLE_OPTS` 降低该风险，C1 仍需处理 daemon。

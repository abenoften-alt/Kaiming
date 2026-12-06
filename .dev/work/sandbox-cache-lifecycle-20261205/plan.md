# 沙箱工具链缓存与 tempRoot 生命周期收口

日期：2026-12-05
基线：`46bc776`
验证档：`broad`（OS 沙箱权限、环境 allowlist、Task/Session 生命周期与清理）
状态：Kaiming 侧实施、两轮独立 Review、独立 Test、结算与提交完成（`743f7a8` + `b42a3bf`）。prepdex C1 为外部 handoff，未在本仓库执行。

## 目标

一次完成两件事，不把 Kaiming 做成持续膨胀的语言缓存表：

1. **工具链缓存**：宿主预建单一共享根，开发者/设计师/Tester 与 Settler 可写，Chief/Reviewer/Investigator 不可写；默认注入当前已实测的 4 组缓存变量（Go、npm/pnpm、Playwright、Gradle），并补上宿主专用的额外可写路径/额外环境变量出口。以后新语言走宿主配置，不再往 `os-sandbox.ts` 加语言分支。
2. **tempRoot 生命周期**：Task 终态、`session.delete`、`session.archive` 精确回收对应 tempRoot；低频 TTL 兜底；执行前防御重建，保证长时间运行的工作台只增不减的 27G 问题不再出现。

C1（prepdex 的 `java.io.tmpdir`）按扩展版在 prepdex 项目侧收口；本仓库 Plan 只固定 Kaiming 需要提供的契约与共享缓存环境。prepdex 当前有未提交的 active Task `t-7f492bec977e`，不在本工作包内直接改动其工作区。

## 已确认的现场与决定

- `~/.gradle` 当前没有 `gradle.properties`/`init.d`，只有缓存、daemon、jdks、wrapper 等；一次性迁移 `caches`、`wrapper`（`jdks` 仅 `CACHEDIR.TAG`）不会丢用户级配置。
- `pnpm_config_store_dir`、`pnpm_config_cache_dir`、`pnpm_config_state_dir` 在本机 pnpm 12.3.4 生效；`npm_config_store_dir` 作为旧版兼容项保留，但 12.x 实测不再改变 store。macOS 与 Linux 都用真实 `pnpm store path` 复核。
- `KAIMING_SANDBOX_EXTRA_ENV` 只接受宿主 `.env` 中逗号分隔的变量名；即使误配，`KAIMING_ACCESS_PASSWORD`、`PI_SESSION_FILE`、provider/API key 等硬拒绝。
- `KAIMING_SANDBOX_WRITABLE_ROOTS` 对 `workspace-write` 和 `workspace-write-git` 生效，对 `read-only` 不生效；路径必须绝对、真实、已存在，`privatePaths` 后置优先。
- P3-1 原契约“常见包管理器/工具缓存目录……支持环境变量追加”此前实现漏了；本 Task 是补契约，不新增产品规则。

## 实现

### 1. 共享缓存根与环境

- `SandboxRuntime` 增加：
  - `cacheRoot`：默认 `${XDG_CACHE_HOME:-~/.cache}/kaiming-toolchains`，可由宿主的 `KAIMING_TOOLCHAIN_CACHE_DIR` 覆盖；启动时 `mkdirSync(..., { recursive: true, mode: 0o700 })`，校验不在 `dataDir`/`agentDir`/`envFile` 等 privatePaths 内。
  - `extraWritableRoots`：解析 `KAIMING_SANDBOX_WRITABLE_ROOTS`，逗号分隔，绝对路径，已存在，canonical；相对路径、`~`、不存在路径记日志并忽略。
  - `extraEnvKeys`：解析 `KAIMING_SANDBOX_EXTRA_ENV`，逗号分隔，只作为宿主 `.env` 的透传 allowlist，不注入值。
- `cacheRoots()` 保持现有原生目录兼容，并加入 `cacheRoot`；developer/designer/tester 与 settler 的 `writableRoots` 加入 `cacheRoot` 和 `extraWritableRoots`；read-only 角色不加入。
- `BASE_ENV` 补齐当前 4 组：
  - Go：`GOMODCACHE`、`GOCACHE`
  - npm/pnpm：`npm_config_cache`、`npm_config_store_dir`、`pnpm_config_store_dir`、`pnpm_config_cache_dir`、`pnpm_config_state_dir`
  - Playwright：`PLAYWRIGHT_BROWSERS_PATH`
  - Gradle：`GRADLE_USER_HOME`、`GRADLE_OPTS`
- 计算型 `toolchainEnv` 指向共享根子目录：
  - `GOMODCACHE=<root>/go/mod`、`GOCACHE=<root>/go/build`
  - `npm_config_cache=<root>/npm`、`pnpm_config_store_dir=<root>/pnpm/store`、`pnpm_config_cache_dir=<root>/pnpm/cache`、`pnpm_config_state_dir=<root>/pnpm/state`
  - `npm_config_store_dir=<root>/pnpm/store`（旧 pnpm 兼容）
  - `PLAYWRIGHT_BROWSERS_PATH=<root>/playwright`
  - `XDG_CACHE_HOME=<root>`（仅缓存；不设置 `XDG_CONFIG_HOME`/`XDG_DATA_HOME`）
  - `GRADLE_USER_HOME=<root>/gradle`
  - `GRADLE_OPTS` 追加 `-Dorg.gradle.daemon=false`；C1 在 prepdex 侧同时关闭/覆盖 Kotlin compiler daemon，避免旧 `TMPDIR` 复用。
- `sandboxEnvironment`：
  - 新增硬拒绝集/模式，先于 `BASE_ENV`、`envAllowlist`、`extraEnvKeys`：`KAIMING_ACCESS_PASSWORD`、`PI_SESSION_FILE`、`OPENAI_API_KEY`、`ANTHROPIC_API_KEY`、`BRAVE_API_KEY`、`*_API_KEY`、`*_TOKEN`、`*_SECRET`、`KAIMING_SANDBOX_EXTRA_ENV`、`KAIMING_SANDBOX_WRITABLE_ROOTS`。
  - 计算型 toolchain env 覆盖宿主同名值；`TMPDIR`/`TEMP`/`TMP`/`GIT_TERMINAL_PROMPT`/`GIT_OPTIONAL_LOCKS` 仍由宿主固定，extra env 不得覆盖。
  - `extraEnvKeys` 只让宿主 `.env` 已有的值通过，不新增模型可控入口。
- 不自动复制 `~/.gradle`；在技术文档写一次性迁移命令，prepdex 只拷 `caches`/`wrapper`。

### 2. tempRoot 回收

- 新增 `src/runtime/temp-cleanup.ts`：
  - `removeSessionTemp(sandbox, sessionId)` / `removeTaskTemp(sandbox, taskId)`：校验 id 的 `s-`/`t-` 前缀与 basename，`rmSync(target, { recursive: true, force: true })`，不影响 `cacheRoot`。
  - `disposeAndRemoveSession(registry, sandbox, sessionId)`：先 `registry.dispose`，再删对应 tempRoot。
  - `sweepTempRoots({ store, sandbox, registry, now, idleMs })`：只扫 `sandbox.tempRoot` 下的 `s-*`/`t-*`，按 DB `updatedAt` 判断；跳过 `queued`/`processing`；无 DB 记录的目录用 mtime；默认 24h；只移除已停稳目录。
- 接入点：
  - `TaskToolContext` 增加宿主清理回调；`task-tools` 成功 `endTask` 后调用（best-effort，失败只记日志，不改完成结果）。
  - `InputRunner.controlTask` 的 `cancel` 在 `requestStop`/`waitForIdle` 与 `finalizeControl` 后调用同一 Task 清理。
  - `WriteMethodsOptions` 增加 `cleanupSession` 回调；`session.delete` 成功和 `session.archive(archived=true)` 成功后调用；`main.ts` 用 `registry.dispose` + `removeSessionTemp` 实现。archive 仍由 `archiveSession` 的 gaps 检查先行拒绝非 chief/未结算/有活动输入。
  - `executeInSandbox` 在检查 cwd 前 `mkdirSync(policy.tempDir, { recursive: true, mode: 0o700 })`，覆盖缓存 policy 被 TTL 清掉的场景。
  - `main.ts` 启动 `setInterval`（30 分钟，`unref()`）调用 `sweepTempRoots`；服务关闭保留现有整根删除。
- Task 清理只处理 Task 成员 session temp 和 `tempRoot/<taskId>`；不删除长期 Chief 的 tempRoot。暂停不清理；下一次运行重建。

### 3. 测试

- `test/os-sandbox.test.ts`（真实内核）：
  - developer/settler 的 `writableRoots` 含 cacheRoot 与宿主 extra root；chief/reviewer 不含。
  - extra root 下的写入成功；同一 root 内 privatePath 写入仍失败（正向/负向控制）。
  - `sandboxEnvironment`：4 组变量与计算值存在；`extraEnvKeys` 透传白名单；硬拒绝 secret 即使出现在 `extraEnvKeys` 仍为 undefined；`TMPDIR` 不被 extra env 覆盖。
  - 删除 tempDir 后执行命令，`executeInSandbox` 先重建并写入成功。
- 新增 `test/temp-cleanup.test.ts`：
  - `s-*`/`t-*` 删除；不删 cacheRoot；`processing`/`queued` 不被 TTL 删除；未知/非 id 目录保留；`updatedAt` 过期才删；未知目录 mtime 路径。
  - dispose-before-rm 顺序用假 registry 记录。
- `test/runtime.test.ts` / `test/task-tools` 相关定向用例：
  - task end/cancel 调用清理回调；失败不改变完成状态。
  - session delete/archive 调用 cleanup；archive false 不清理。
- 类型检查、全量 `npm test`（broad 原因：权限/环境 allowlist、生命周期共享契约）。不跑浏览器 E2E（本次无 UI 行为）。

## 范围

- `kaiming/src/runtime/os-sandbox.ts`
- `kaiming/src/runtime/temp-cleanup.ts`（新）
- `kaiming/src/runtime/runner.ts`
- `kaiming/src/runtime/workspace-reconcile.ts`（如抽公共扫描/启动恢复）
- `kaiming/src/tools/task-tools.ts`
- `kaiming/src/server/main.ts`
- `kaiming/src/server/write-methods.ts`
- 相关测试文件
- `docs/technicalnew/agents-and-tools.md`/`mcp-service.md` 或当前沙箱权威页、`docs/technicalnew/validation.md`

## 不做

- 不做自动语言检测、不做自动下载语言缓存、不把 `~/.gradle`/`~/.m2` 整体开放。
- 不自动删除活动 Task 的 Worktree；不改变 Worktree 合流状态机。
- 不在本仓库直接改 prepdex；C1 由 prepdex 项目侧按本 Plan 的契约完成。
- 不做项目级可写路径配置；只允许宿主 `.env`。
- 不新增 UI 或 Task 状态。

## 验收

1. `developer`/`designer`/`tester`/`settler` 在 `auto`/`strict` 下能写共享缓存根与宿主 extra root；`chief`/`reviewer`/`investigator` 不能。
2. `privatePaths` 在 extra root 内仍不可读写；非法 extra path 被忽略并记录，不影响服务启动。
3. 4 组环境变量与计算值正确；`extraEnvKeys` 可通过宿主 `.env` 透传，secret 硬拒绝；`TMPDIR` 不被覆盖。
4. Task 终态、session delete、archive(true) 删除对应 `s-*`/`t-*`；processing/queued 与长期 Chief 不被误删；TTL 按 DB 时间；删除 tempDir 后命令能重建并继续。
5. 真实内核负对照：私有路径仍拒绝、secret 仍拒绝、无权限角色写缓存仍失败；全量服务端测试、类型检查、独立 Review/Test 通过。

## 风险

- 共享可写缓存是跨 Task 缓存投毒面，不是安全隔离；默认只提供新的空共享根，不暴露宿主 `~/.gradle`/`~/.m2` 配置。外部 Agent 威胁模型下需在文档明确。
- 共享 `GRADLE_USER_HOME` 会丢 `~/.gradle` 用户级配置；本机已确认不存在，Linux 上线前需复核；如需配置，复制为只读或迁项目内。
- Gradle/Kotlin daemon：`GRADLE_OPTS` 关闭 Gradle daemon，C1 需覆盖 Kotlin daemon；否则旧 TMPDIR 仍可能被复用。
- TTL 可能删除长时间空闲但会恢复的会话 temp；执行前重建与临时目录语义为兜底；TTL 不做目录 mtime 单点判断。
- 真实内核测试只在当前 macOS 运行；Linux bwrap 需在线上/CI 补跑并写入验证记录。
- prepdex 当前有 active Task 与未提交改动，C1 只能在 prepdex 自身工作区/新 Task 中实施，不能在本仓库提交时混入。

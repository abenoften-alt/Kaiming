# 沙箱共享缓存与 tempRoot 生命周期：结算

日期：2026-12-06
基线：`46bc776`
验证档：`broad`
状态：Kaiming 侧实现、两轮独立 Review、独立 Test、结算与提交完成；prepdex C1 为外部仓库 handoff，尚未在本仓库执行。

## 实际改变

- `kaiming/src/runtime/os-sandbox.ts`
  - 单一共享根 `${XDG_CACHE_HOME:-~/.cache}/kaiming-toolchains`，`KAIMING_TOOLCHAIN_CACHE_DIR` 可覆盖；只对 `workspace-write`/`workspace-write-git` 可写。
  - 默认注入 Go、npm/pnpm、Playwright、Gradle 4 组；`KAIMING_SANDBOX_WRITABLE_ROOTS` 与 `KAIMING_SANDBOX_EXTRA_ENV` 宿主出口；secret 硬拒绝，`privatePaths` 后置优先。
  - `executeInSandbox`/`executeSandboxedSync` 执行前重建 tempDir。
- `kaiming/src/runtime/temp-cleanup.ts`（新）
  - 精确 `s-*`/`t-*` 删除、dispose-before-rm、Task 成员清理、30 分钟 TTL（session/input 最新活动，Task 合并成员活动，跳过 processing/queued）。
- `kaiming/src/tools/task-tools.ts`、`runner.ts`、`server/write-methods.ts`、`server/main.ts`
  - Task 终态/cancel、session delete/archive(true) 接入清理；启动与 30 分钟 sweep。
- `kaiming/src/store/store.ts`
  - `getSession` 返回 `updatedAt`，供 TTL；无 schema 迁移。
- 测试：`os-sandbox.test.ts`、`temp-cleanup.test.ts`（新）、`server-write.test.ts`。
- Review 补修：cacheRoot 缺失路径先 canonical 最近祖先再校验；secret 大小写/authorization/AWS/ENV_FILE 硬拒绝；`toolchainEnv` 只给 workspace-write/git；sweep timer close 清理；Task 删除按实际结果计数；off 模式 spawnHook 重建 tempDir。
- 文档：`docs/technicalnew/agents-and-tools.md` P3-1a、`docs/technicalnew/validation.md` 2026-12-05 条目。

## 验证

- 真实内核 `test/os-sandbox.test.ts`：**14/14 passed**（`sandbox-exec`；extra root 内 private 仍拒绝、删除 tempDir 后重建、角色 scope、secret 硬拒绝、缺失 cacheRoot 位于 dataDir 内拒绝）。
- `test/temp-cleanup.test.ts`：**5/5**；`test/server-write.test.ts`：**32/32**。
- 开发机全量 `npm test`：**80 files / 839 tests passed**。独立 Test 在主机 load 38–56 下复跑出现无关 `git-commit-gate` 超时，隔离重跑 32/32，未归因本改动。
- 源码 typecheck 无新增错误；既有 12 条 webapp/i18n 诊断未改。
- 独立 Review 两轮 **passed**（P1/P2 + 测试 P3，再到 P2 canonical/secret/read-only env + P3 复核）；报告 `review.md`。
- 独立 Test 两轮 **passed**（`test-independent.md`）：6 个重点错误预期按预期失败；真实 `sandbox-exec` 下 extra env 透传/secret 拒绝、extra root private 拒绝、cancel 清理、archive(false) 不清理、off tempDir 重建、真实 SQLite TTL、worktree setup env 合并均通过。

## 文档与规则

- P3-1 原契约“常见缓存目录支持环境变量追加”已补实现，不新增产品行为。
- 共享缓存是性能设施，不是跨 Task 安全隔离；默认不开放 `~/.gradle`/`~/.m2` 配置。
- `Kaiming` 正式 Server 不传 `tempRoot`，使用持久默认缓存根；显式 `tempRoot` 的测试/嵌入调用使用 `<tempRoot>/toolchains`，已在技术文档注明。

## 未完成 / 外部 handoff

- **C1 必做**：prepdex 侧 `Test` JVM `java.io.tmpdir`、Kotlin compiler daemon 与 Gradle daemon 的旧 `TMPDIR` 处理，尚未在本仓库修改。prepdex 当前有未提交 active Task `t-7f492bec977e` 与工作区改动，不能在 Kaiming 交付提交里混入；需要 prepdex 自己的 Task/工作区完成并验证。
- Linux `bwrap` 未在当前 macOS 运行；上线前需在 Linux 复跑 `os-sandbox.test.ts` 与真实缓存写入。
- Task end（`task-tools.endOp`）成功回调没有独立的 spy 测试；cancel 路径已有真实回归。
- `server/main.ts` 的启动 sweep/30 分钟 interval 未启动真实服务长期观察；TTL 函数已用真实 SQLite 测试。
- `KAIMING_SANDBOX_WRITABLE_ROOTS`/`KAIMING_SANDBOX_EXTRA_ENV` 的非法值记录日志尚未实现（当前静默忽略）；独立 Test 已覆盖合法值与 secret 拒绝。
- 共享缓存对跨 Task 缓存投毒不设防；若外部 Agent 不受信，需另行采用容器/独立用户或只读依赖缓存策略。

## 生效前提

- Kaiming 服务重启后读取新 `createSandboxRuntime`；现有工作台进程不会自动采用新代码。
- 旧 27G tempRoot：重启后启动 sweep + 30 分钟 TTL 会按活动时间回收；当前 active Task 的 24h 内目录保留。
- `GRADLE_USER_HOME` 共享根为空时，prepdex 首次会重建；如需本机零二次下载，按文档一次性迁移 `~/.gradle/{caches,wrapper}`（不复制用户配置）。

## 提交

`743f7a8 feat: share toolchain caches and reclaim sandbox temp roots`（首轮 18 个交付文件）；`b42a3bf fix: harden sandbox cache and cleanup edges`（P2/P3 复核补修与最终证据）。

## 完成条件

Kaiming 代码、测试、文档、Review/Test 记录与提交完成；C1 作为 prepdex 外部工作包保留，不伪称已交付。

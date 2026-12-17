# Worktree 分支生命周期与合并收口 Settlement

- Task: `worktree-branch-lifecycle-20261217`
- Date: 2026-12-17
- Plan: `.dev/work/worktree-branch-lifecycle-20261217/plan.md`
- Verification profile: `broad`
- User decision: 2026-12-17 — 保留默认 `in_place` 与非并发按需 Worktree；不放宽沙箱；禁止再创建“功能为空的合并 Task 分支”。

## Delivered

- 终态 Worktree 对账：终态 `active`/`landing`/`branch_kept` 缺失记录按磁盘存在性幂等修复；不把缺失分支猜成 `merged`，不删仍存在目录；终止态 `landing` 不再被复活为 paused；`removed` 清旧 `blockReason`。
- 宿主清理收口：`task.workspace.remove` 与 Chief `task(op=cleanup)` 共用同一实现，在 repo 锁内重新校验 revision，默认拒绝 dirty worktree 与未合入分支；shell 直接 `git worktree add/remove/prune/move/repair` 被门禁拒绝。
- 受控合并：Chief `task(op=merge)` 与浏览器合并 RPC 共用 `mergeRetainedBranch`；仅对 `completed + branch_kept`、主区干净、主分支未移动、无冲突、非空分支执行 ff-only 并清理；其他情况返回 blocker 且主区零写入；不创建 merge Task/空分支。同项目任意 Chief 可调用终态 `merge`/`cleanup`，invalidate 推给 Task owner。
- 沙箱边界：linked-worktree settler 只写自身 `gitDir` + 共享 `objects/refs/logs`，不开放其他 worktree 管理目录；注入 `gc.auto=0` 防止自动维护写只读 common `.git`。
- V6 Workspace：合并弹窗保留禁用入口并显示主区 `dirtyPaths`（含仅未跟踪文件）与占用主区的 `in_place`/`legacy` Task。
- 文档与契约：`project-workspace.md`、`delivery.md`、`agents-and-tools.md`、`chief.md`、`settler.md`、`validation.md` 已同步。

## Verification

- Independent Test: **passed** — see `.dev/work/worktree-branch-lifecycle-20261217/test.md`.
  - broad 定向：`9 files / 235 tests passed`（含 `runtime.test.ts` 与真实内核 `os-sandbox.test.ts`）。
  - `check:prompts`：15/15 passed；webapp typecheck/build 通过；`git diff --check` clean。
  - 根 `typecheck`：12 条既有无关 Web UI/i18n 诊断，改动文件 0 条诊断。
  - 独立 Node 探针：cleanup dirty/unmerged/lock、mergeRetainedBranch dirty/moved/conflict/empty、跨 Chief invalidate、preview occupants、settler 写根 allow-list 全部通过。
- Independent Review: **passed** — 见 `.dev/work/worktree-branch-lifecycle-20261217/review.md`（首轮 blocking 终态 landing 复活已修；所有非阻塞项已修并复核，最终无 blocking findings）。

## Not covered / disposition

- Test 报告的 committed 直接回归缺口（`cleanupTerminalWorkspace` dirty/unmerged/lock、`mergeRetainedBranch` blockers、跨 Chief merge invalidate、preview `main.tasks`、settler 精确写根、completed terminal landing）：由独立 Node 探针验证行为，登记为后续回归测试债务；不阻塞本交付。
- 未跑全量套件与真实浏览器视觉回归；WorkspacePage 通过 webapp typecheck/build 验证。
- Phase 2（自动迁移 paused `in_place`、脏主区 stash/pop、主分支前移集成队列、MCP 新工具面、全量 Worktree-first）明确不在本交付内。

## Operational note

- 提示词和部分运行时改动需要重启工作台后生效；不新增数据库 schema，不放宽沙箱权限。

## Commit

- 本次交付的代码、测试、文档、Review/Test/Settlement 与 validation 更新包含在本次 settlement commit 中。

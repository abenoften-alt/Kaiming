# Worktree 分支生命周期 Independent Review

- Task: `worktree-branch-lifecycle-20261217`
- Plan: `.dev/work/worktree-branch-lifecycle-20261217/plan.md`
- Reviewers: independent read-only runs `WorktreeLifecycleReview-2` and `WorktreeLifecycleReview3`
- Model: `group-volc-plan/group/auto-deepseek-v4-1-flash:low`
- Context snapshot: Plan, implementation summary, uncommitted diff, and related contracts/tests (no developer chat)

## First review (`WorktreeLifecycleReview-2`)

Result: **not passed** — one blocking finding.

- **Blocking — terminal `landing` rows resurrected as paused**
  - Evidence: `kaiming/src/runtime/workspace-reconcile.ts` `recoverLandings` iterated all `landing` rows and `store.markLandingMerged` / `markLandingBranchKept` set `status = 'paused'`; terminal reconciliation ran afterward and skipped the now-paused row.
  - Fix: skip `completed`/`cancelled` rows in `recoverLandings`; add terminal-status guards in both store landing methods; regression test `does not resurrect a cancelled landing; terminal reconcile removes it`.
- **Non-blocking findings recorded and fixed**
  - Cross-chief `task(op=merge)` / `task(op=cleanup)` invalidated the acting chief stream instead of Task owner: `onTaskChange` now carries target session; merge/cleanup resolve `task.chiefSessionId`; regression assertion added.
  - `cleanupTerminalWorkspace` lacked repo lock: wrapped in `withRepoLock(repoRootOf(project.realPath))` with Task revision validation inside the lock.
  - Merge dialog did not show dirty main files or occupying in-place Task: `task.workspace.mergePreview` returns `main { dirtyPaths, tasks }`; dialog renders it independent of `mainTrackedClean`.
  - Broad test record/coverage gaps: exact broad files now run including `runtime.test.ts` and `os-sandbox.test.ts`; independent Test report written separately.
  - Plan status stale: updated during settlement.

## Follow-up review (`WorktreeLifecycleReview3` and short verification)

Result: **passed** — no blocking findings remain.

- Verified terminal landing fix at `kaiming/src/runtime/workspace-reconcile.ts:45-48`, `kaiming/src/store/store.ts:2937,2970-2973`, and regression test.
- Verified cross-chief invalidation, cleanup repository lock, and merge dialog main facts.
- Two P2 non-blocking findings were then fixed and re-verified:
  1. Stale `git worktree` registration with deleted directory was treated as present; `worktreePresent` now uses on-disk existence only; regression test added in `kaiming/test/workspace-reconcile.test.ts`.
  2. Dialog gated main facts on `mainTrackedClean`, hiding untracked-only dirty files and clean-but-occupied main; gate now uses `dirtyPaths.length > 0 || tasks.length > 0`; `server-read.test.ts` asserts untracked main path in preview.
- Final reviewer response: “No remaining blocking findings.”

## Questions

- None.

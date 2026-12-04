# Independent Review — A2a/A2b/A3 Worktree lifecycle integrity

- Baseline: `23a29f0`
- Rounds: R1 (3 × P2, 3 × P3) → R2 fixes → R3 fixes (this round).
- Final verdict: **passed** — no P0/P1/P2 remains; two P3 notes and one acknowledged coverage gap are non-blocking.

## Round-3 verification of the applied fixes

1. **`removeBranch(..., {mergedInto})` uses `git branch -D` after the ancestry proof** — `kaiming/src/runtime/worktree.ts:123-127`.
   Correct. `-D` skips the HEAD-relative merge check the explicit `merge-base --is-ancestor <branch> <mergedInto>` already replaced, while keeping git's checked-out-branch refusal. Re-verified in a throwaway repo: with the branch checked out, `git branch -D` refuses; with HEAD on a pre-merge branch, it deletes a branch proven merged into the base. No `update-ref` path remains (`grep update-ref` = 0 hits).
2. **`removeWorktree` checks `mergedInto` before removing the worktree** — `worktree.ts:306-318`.
   Correct. The ancestry check now runs before `git worktree remove`, so a branch that moved after landing (or a rewritten base) leaves the worktree and directory in place for a later manual merge/cleanup instead of producing a `branch_kept` residual with no directory. The later re-check inside the deletion block is redundant but revalidates immediately before `-D`; harmless.
3. **Branch test is a genuine negative control** — `kaiming/test/worktree.test.ts:556-571`.
   Correct. `other` is now created from the pre-merge `baseCommit` (`git checkout -b other baseCommit`), so `feature` is not an ancestor of HEAD=other and plain `git branch -d feature` would fail; the test passes only through the admitted `-D`/`mergedInto` path. Confirmed by replaying the fixture: `merge-base --is-ancestor feature other` is false.

Round-1/2 closures still hold: missing branch clears `branchName` (`write-methods.ts:323-326`), residual `dirtyFiles` is `0` for a gone directory (`read-methods.ts:1181`), `markWorkspaceRemoved` clears `blockReason` (`store.ts:3011`), `worktreesOf` exposes `landedCommit` (`read-methods.ts:1113`), and the non-terminal `branch_kept` cwd resolution needed by the second end is present (`store.ts:3875-3886`). No other product source changed.

## Landing / security core

Still correct after the fixes: `beginLanding` records `landing + landedCommit + paused` before any Git mutation; `landWorktree` verifies source branch, branch tip, `expectedCommit`, worktree HEAD/clean, main branch/baseCommit/clean, merges `--ff-only` through an empty `core.hooksPath`, and asserts the post-merge HEAD; the lock is keyed by `repoRootOf(project.realPath)`; project paths come from `project.realPath`; startup/retry recovery resolves by ancestry first and never auto-completes; `.dev` Plan/report commits are gated with ignored-path filtering; cleanup errors are surfaced and only merged, proven branches are force-deleted; reconcile only removes empty orphans; A3 releases every member and reports `WORKSPACE_GONE`.

## Non-blocking notes (P3)

- **Residual with no directory can still be un-cleanable via the UI when branch deletion is refused.** If a recovered `merged` Task reaches `endOp` while its branch is checked out elsewhere (e.g. after `git worktree prune` the user checks out `kaiming/<taskId>` in the main checkout), the worktree step is skipped or completes, `git branch -D` refuses (correctly, no dangling HEAD), and `markWorkspaceCleanupPending` leaves `workspaceState=branch_kept` with `branchName` set and no directory. `WorkspacePage.canRemoveWorktree` only admits `exists` or `workspaceState === 'removed'`, so that row has no Clean button, a retried `task(op=end)` takes the `branch_kept` path without cleanup, and `projectRebindGaps` then blocks rebinding until the DB row is repaired. Low reachability (the branch must be checked out away from the Task worktree at cleanup time) and no data loss, so non-blocking; the robust fix is to admit `branchName !== null && !exists` in `canRemoveWorktree` so the retryable RPC can clear the row after the user leaves the branch.
- **Stale comment**: `worktree.ts:298-299` still says the `mergedInto` deletion “uses update-ref, not HEAD-relative -d”; the code now uses `git branch -D`. Update the comment only.

## Coverage (non-blocking, as previously acknowledged)

No committed test drives `endOp` from the recovered `landing`/`merged`/`branch_kept` states through the second end (workspacePath resolution, skipped merge, effective-state cleanup, `blockReason` clear, member release). The unit/reconcile tests cover the pieces; keep/commit the re-run probe or port its assertions to `worktree.test.ts`.

## Result

**passed** — all previously blocking findings are closed and the security/landing core is correct; the remaining P3 notes and the recovered-end integration-coverage gap are non-blocking.

# Independent Review — A2a/A2b/A3 Worktree lifecycle integrity

- Baseline: `23a29f0`; rounds 1–3 are in commit `38d9a7d`, the latest fixes are uncommitted over it.
- Final verdict: **passed** — no P0/P1/P2 remains; one new P3 note and the acknowledged recovered-end integration coverage gap are non-blocking.

## Latest fixes verified (uncommitted delta over `38d9a7d`)

1. **`markWorkspaceCleanupPending` keeps `merged`; end cleanup reports the real outcome.**
   `store.ts:2963-2975` now writes only `blockReason` on a terminal Task, leaving `workspaceState` at `merged`. `task-tools.ts:894-912` starts `cleanup` at `'kept'` and flips to `'removed'` only after `removeWorktree` succeeds. Correct: a failed merged cleanup no longer masquerades as `branch_kept`/removed, the residual keeps its true state, and a retried `task(op=end)` (or the UI) can retry because the merged branch is proven against `baseBranch`.
2. **Branch-only cleanup on an unmerged branch is refused explicitly.**
   `write-methods.ts:340-349`: when the directory was already gone (`worktreeRemoved === false`) and the branch is not proven merged, the RPC now throws `WORKSPACE_BUSY` (“merge it before removing this residual”) instead of marking the residual removed with a branch that still needs work. Once merged, the existing `isAncestor` + `mergedInto` path deletes it with `git branch -D` and `markWorkspaceRemoved` clears `branchName`/`blockReason`. Correct, and it pairs with the UI condition that now admits `branchName !== null && !exists` (`WorkspacePage.tsx:725-733`).
3. **`branch_kept` reason is returned and preserved.**
   `task-tools.ts:879,926-933,946-990` returns `landingDetail` plus `branchName`/`baseBranch`/`baseCommit` when the Task is kept, and `store.ts:3366-3386` preserves `blockReason` only for a `branch_kept` completion (`CASE WHEN COALESCE(?, workspaceState) = 'branch_kept' THEN blockReason ELSE NULL`), clearing it for `merged`/legacy completions. Placeholder order and the duplicated workspace-state parameter were checked; the SQL is consistent. This is a deliberate deviation from “完成时清空 blockReason” that keeps the failure reason visible for a kept branch; terminal cleanup (`markWorkspaceRemoved`) still clears it.
4. **Rebind/orphan/empty-parent hardening.**
   `store.ts:1031-1036` also rejects a terminal Task whose `worktreeRoot` still exists; `workspace-reconcile.ts:18-25,120-131` canonicalizes both the recorded roots and the scanned directories before deciding “known”, removing the symlinked-root false-orphan case; `worktree.ts:328-333` removes an empty per-project parent centrally after `worktree prune`, so every removal path (end cleanup, provisioning rollback, UI cleanup) leaves the same tidy state. The provisioning-rollback test was updated to assert the parent is gone (`worktree.test.ts:345-347`).

## Consistency check of the changed state machine

- A failed merged cleanup: row stays `merged` + `branchName` + `blockReason`; worktree may exist (dirty/blocked) or be gone (branch deletion refused). Both variants are visible as residuals; `canRemoveWorktree` admits `exists` and `branchName && !exists`; the dialog is no longer blocked for a gone directory (`dirtyFiles: 0`). The RPC then either deletes the merged branch (`-D` after the ancestry proof) or refuses an unmerged branch with an actionable message. No dead end found.
- A `branch_kept` completion: `blockReason`/`landingDetail` explain why, cleanup reports `'kept'`, and the residual is branch-only cleanable after the manual merge.
- Landing/security core unchanged and still correct: landing/`landedCommit` recorded before merge; worktree/branch tip/HEAD/clean and main base checks; empty `core.hooksPath`; post-merge HEAD assertion; repoRoot-keyed lock; `project.realPath`; ancestor-first recovery with no auto-complete; `.dev` record gate; reconcile removes only empty orphans; A3 member release/`WORKSPACE_GONE`/rebind guard.

## Non-blocking notes (P3)

- **Stale `blockReason` after a successful end-retry cleanup.** If the first merged cleanup fails (`markWorkspaceCleanupPending`) and the chief retries `task(op=end, taskId=…)`, the retry succeeds but `endTask` early-returns for a completed Task and `markWorkspaceBranchRemoved` (`store.ts:2978-2992`) does not clear `blockReason`, so the completed Task keeps the old “could not be removed” banner. The UI cleanup path is unaffected (`markWorkspaceRemoved` clears it). One-line hardening: add `blockReason = NULL` to `markWorkspaceBranchRemoved`.
- The `tip === undefined` / `tip === baseCommit` branch_kept path (`task-tools.ts:944-950`) returns `landingDetail` but does not persist it (that path never calls `markLandingBranchKept` before `endTask`), so the completed row has no banner; the model-facing detail is still returned. Inconsistent with the other branch_kept paths only, not harmful.
- `worktree.test.ts` no longer uses the imported `readdirSync`; harmless (no `noUnusedLocals` in `tsconfig`).

## Coverage (non-blocking, previously acknowledged)

No committed test drives `endOp` from the recovered `landing`/`merged`/`branch_kept` states through the second end. The unit, reconcile and targeted tests cover the pieces; promote the re-run probe or port its assertions when convenient.

## Result

**passed** — the latest three blocking findings and the four nits are resolved; the remaining P3 note and the recovered-end integration-coverage gap do not block merge.

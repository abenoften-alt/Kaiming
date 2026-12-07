# Implementation

- Added schema v25 `projects.backlogSeq` and `Store.allocateBacklogId`.
- Added `Store.markWorkspaceMerged` for completed retained branches.
- Added `mergePreview` / `mergeWorktree` host operations; `mergeWorktree` is branch-only when
  the recorded worktree directory is absent/unregistered, while a present worktree must still
  be on the Task branch, at the tip, and tracked-clean.
- Added `task.workspace.mergePreview`, `task.workspace.merge`, and
  `task.workspace.mergeSession`; the browser merge preview sends expected main HEAD/tip.
- Added startup recovery for only a completed, non-zero `branch_kept` tip already on the base;
  cancelled and zero-commit branches stay retained.
- Backlog allocation now consults the shared database sequence; `editRaw` refuses duplicate-id
  count growth while preserving the "show the problem" repair path.
- `session.list` now returns the last Task's `worktree` fact after `currentTaskId` is cleared;
  `useWorkspace.toSessionRow` carries it into the rail.
- Added v6 chat/rail worktree markers, clearer merge-only branch_kept action, and an explicit
  active-vs-residual footer.
- Review 1/2/3 fixes: merged rows no longer expose a no-op merge, cancelled rows cannot merge,
  dirty worktrees are gated, runtime/ui docs updated, mapping and duplicate-count tests added.

Verification is recorded in `verification.md` and `test.md`.

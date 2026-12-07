# Independent Re-review 2

- Reviewer: WorktreeMergeReReview (separate session, read-only)
- Verdict: passed, no blocking findings
- All five findings from Review 1 closed.
- Remaining non-blocking notes:
  - UI gate is stricter than host for a present-but-unregistered worktree.
  - No direct absent-worktree branch-only merge test.
  - Some dialog wording still says "Merge note".
  - `task.workspace.mergeSession` does not independently gate the main branch (UI does).
  - `editRaw` can miss a third copy of an already duplicated id.
- Review did not run tests.
- A live browser check later found that completed sessions had no rail worktree fact; fixed by `session.list.worktree` projection and re-tested.

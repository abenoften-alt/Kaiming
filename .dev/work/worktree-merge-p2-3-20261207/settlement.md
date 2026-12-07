# Settlement

## Delivered
- P2-3a: read-only merge preview and host `merge --no-ff` for a completed `branch_kept`
  Task; conflict/moved-main/dirty-tracked-main are refused; cleanup failure stays `merged`.
  A reclaimed worktree is now a branch-only merge.
- P2-3b: a fixed-rule Chief merge session from the same workspace dialog; the merge still runs
  through an existing Task, with settler/developer role boundaries unchanged.
- Backlog ids are allocated from `projects.backlogSeq` (schema v25), with the worktree file
  maximum as a floor; both the model tool and the browser `backlog.add` RPC use it.
  `editRaw` refuses duplicate-id count growth.
- Startup reconciliation recovers only a completed retained branch whose non-zero tip is
  already an ancestor of its base; cancelled and zero-commit branches stay `branch_kept`.
- `session.list` carries the last Task's `worktree` fact after completion; the v6 rail and chat
  header show the independent Worktree, with retained/merged state.
- The workspace page exposes a merge action only for completed `branch_kept` residual rows;
  merged rows use cleanup. The footer distinguishes active Worktrees from residual branches.

## Contract notes
- Clean one-click merge intentionally does not rerun the combined Review/Test on main; this is
  the explicit user-confirmed fast path. Conflict merges stay in the Task workflow.
- A merge-only Task's settler may execute the final merge/commit; developer `.git` remains
  read-only. `docs/technicalnew/agents-and-tools.md` records this exception.
- `AGENTS.md` workflow-rule optimization is a separate docs commit.

## Stage artifacts
- Plan: `plan.md` (Verification profile: broad)
- Context: `context.md`
- Implementation: `implementation.md`
- Review: `review-1.md`, `review-2.md`, `review-3.md`, `review-4.md` (final passed)
- Test: `test.md`
- Verification: `verification.md`
- Commit plan: `commit-plan.md`

## Remaining non-blocking risks
- No live merge against a real remote; local fixture repositories cover host merge and conflict
  abort.
- No cross-platform/alternate-Node run.
- The UI gate is stricter than the host for a present-but-unregistered worktree directory.
- `task.workspace.mergeSession` relies on the fixed prompt/UI base-branch gate; it does not
  independently reject a wrong main branch.
- No direct absent-worktree branch-only merge test; the host path is reviewed but not asserted.
- The dialog title still uses the old "Merge note" wording.

## Completion
- Plan/basis: user directed continuation under the AgentDev workflow.
- Independent Review: passed (`review-4.md`).
- Independent Test: passed (`test.md`); live browser check passed.
- Working tree will be committed in logical units; Settlement not committed = not happened.
- Completion gate: passed for this delivery with the non-blocking risks above recorded.

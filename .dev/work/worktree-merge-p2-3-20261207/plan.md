# Worktree merge P2-3a/P2-3b

## Goal
Make a completed `branch_kept` Task mergeable from the browser: a clean branch is merged by
the host with `merge --no-ff`; a conflicting branch opens a fixed-rule Chief merge session.

## Scope
- `kaiming/src/runtime/worktree.ts`: read-only `mergePreview`; host `mergeWorktree` with
  `--no-ff`, hooks/pgp disabled, expected-tip/main-HEAD checks, abort on conflict.
- `kaiming/src/server/read-methods.ts`: `task.workspace.mergePreview`.
- `kaiming/src/server/write-methods.ts`: `task.workspace.merge`,
  `task.workspace.mergeSession`.
- `kaiming/src/runtime/workspace-reconcile.ts`: recover terminal `branch_kept` Tasks whose
  branch is already an ancestor of the base.
- `kaiming/src/store/store.ts`: schema v25 `projects.backlogSeq`,
  `allocateBacklogId`, `markWorkspaceMerged`.
- `kaiming/src/runtime/backlog-store.ts`, `runner.ts`, `tools/backlog-tools.ts`:
  project-wide backlog id allocation; `editRaw` refuses a new duplicate id.
- `kaiming/webapp/src/v6/workspace/WorkspacePage.tsx` and i18n: merge preview dialog,
  host merge button, AI merge-session button.
- v6 chat/rail worktree markers: `chat/WorktreeBadge.tsx`, `ChatScreen.tsx`,
  `shell/ProjectRail.tsx`, styles and i18n; tests in `v6-chat-live.test.tsx` and
  `v6-rail-worktree.test.tsx`.

## Invariants
- `.git` merge only from the host one-click path or the merge Task's settler; developer `.git`
  stays read-only.
- No rebase. No silent overwrite of a dirty main checkout. Untracked files are allowed unless
  Git itself refuses the merge.
- A completed Task whose branch is already an ancestor is recovered as `merged`, not guessed
  from a branch name.
- Two worktrees cannot allocate the same backlog number; the database sequence is the
  authority and the file maximum is only a floor.


## Out of scope
- `AGENTS.md` workflow-rule optimization is a separate docs change and is committed separately.

## Verification
- Focused: `test/worktree.test.ts`, `test/backlog-store.test.ts`,
  `test/backlog-tools.test.ts`, `test/workspace-reconcile.test.ts`, `test/store.test.ts`,
  `test/server-read.test.ts`, `test/server-write.test.ts`.
- Webapp: `npm --prefix kaiming/webapp run typecheck && npm --prefix kaiming/webapp run test`.
- Negative controls: conflict merge aborts and leaves main clean; untracked `.dev/work` does
  not block; dirty tracked main blocks; two allocations differ; edit cannot introduce a
  duplicate id.

Verification profile: broad

Approval: user directed continuation under the AgentDev workflow (2026-12-07).

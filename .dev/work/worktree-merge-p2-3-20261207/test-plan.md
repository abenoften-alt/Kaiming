# Independent test plan

Run only after the independent Review passes and the working tree is frozen.

## Backend
- `cd kaiming && npx vitest run` (full suite; current developer baseline 851/851)
- Focused negative controls:
  - `npx vitest run test/worktree.test.ts test/workspace-reconcile.test.ts test/backlog-rpc.test.ts test/backlog-store.test.ts test/backlog-tools.test.ts`
  - covers conflict abort, zero-commit/wrong-branch merge, cancelled zero-commit recovery, monorepo backlog path, UI backlog sequence, duplicate-id edit guard, untracked `.dev/work` gate.

## Webapp
- `npm --prefix kaiming/webapp run typecheck`
- `npm --prefix kaiming/webapp run test`
- `npm --prefix kaiming/webapp run build`
- Static render tests cover the chat worktree badge and left-rail worktree line. No live browser login/session visual run is planned in this environment.

## Evidence
- Record exact command, result, and gaps in `test.md`.
- If any command fails, the task returns to Developing; no code changes during Test.

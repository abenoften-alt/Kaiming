# V6 implementation summary

## What changed

- Added `webapp/src/v6/` (App, routes, shell, chat, inbox, project, files, workspace, settings, welcome, scoped CSS).
- `/v6` is mounted by `main.tsx`; classic `/` and all its components remain untouched.
- Added read-only server seams:
  - `project.list`: running/pending/worktree/residual counts.
  - `session.list`: current Task summary.
  - `interaction.list`: owning chief session.
  - `runtime.status`: specialist usage and sandbox.
  - `project.worktrees`: on-demand Git main/worktree/residual/overlap view.
- Added `browser/v6.spec.ts`; extended `test/server-read.test.ts`.

## Behavior kept

- Classic UI and its tests stay in place.
- v6 uses the same RPC, SSE, task/input/interaction state and `task.workspace.remove`.
- v6 is light-only; classic theme preference is untouched.
- Cleanup never deletes an unmerged branch; confirmation has only allow/reject.

## Verification

- Server: 75 files / 788 tests.
- Webapp: 21 files / 146 tests.
- `server npm run typecheck`, `webapp npm run typecheck`, `webapp npm run build` pass.
- v6 browser 2/2; classic smoke 10/10.
- Full browser rerun: 74/78; four classic failures are recorded in `validation.md` and still need independent reproduction.

## Known gaps

- Real Git worktree fixture for ahead/behind/overlap.
- Onboarding now opens the real provider form; project add remains the switcher.
- Classic browser failures: Task strip, status-bar model width, report md-body, project page reload.
- Task table reports are openable in the detail pane; backlog has title/body save and close actions.

# v6 HTML rebuild implementation

- Task: `v6-html-rebuild-20261130`
- Plan: `.dev/work/v6-html-rebuild-20261130/plan.md`
- Decisions: `.dev/work/v6-html-rebuild-20261130/decisions.md`
- Verification profile: `broad`

## Changed areas

| Area | Result |
|---|---|
| Old v6 | `kaiming/webapp/src/v6/**` deleted; old v6-only unit/browser specs deleted |
| New v6 tree | `kaiming/webapp/src/v6/**` rebuilt from `workbench-v6/*.html` |
| Shell | `TopBar`, `ProjectRail`, `ProjectSwitcher`, login, project/session handoff |
| Chat | transcript rows, user bubble, aggregated tool activity, Task events, question card, composer, Task ledger, error/connection banners |
| Inbox | project-wide pending questions and in-place answers |
| Project | board, tasks table/detail, backlog drawer, modules |
| Files | directory tree, source/markdown/image/media viewer, main/Worktree scope, project-relative links |
| Workspace | main/worktree/residual/overlap view and cleanup dialog |
| Settings | Providers, provider dialog, Models, Usage, Appearance |
| Welcome | two-step onboarding with real provider probe and project open |
| Data layer | classic-proven RPC/SSE/slot logic copied into `v6/data`; no imports outside `src/v6` |
| Backend read | `readBacklog` cache keyed by file `(mtimeMs,size)`; test covers invalidation |

## Behavior

- Real RPC/SSE only; no fake rows, counts, statuses or errors.
- HTML/prototype.css/HANDOFF drive structure and geometry; business facts override prototype demo data.
- The shell row stretches its columns to full height (`align-items: stretch`), so the rail, chat and ledger are not vertically centered.
- `?project=` opens the named project; `?session=` selects the linked session until the next navigation.
- Chat tool calls are clustered; only `task` create/dispatch/update/continue become event rows.
- Task ledger loads Plan and report bodies from `task.get` / `task.report.get`; controls call `task.control`.
- Backlog cache is invalidated by the atomic write's new file stamp; the cached result is the same parsed shape.

## Evidence

- `npx tsc --noEmit` (webapp): pass.
- `npm --prefix webapp test -- --run`: 23 files / 152 tests pass.
- `npm --prefix webapp run build`: pass.
- `npx playwright test browser/v6-html.spec.ts`: 9/9 pass.
- `npx playwright test browser/smoke.spec.ts`: 10/10 pass.
- `npx vitest run test/backlog-store.test.ts`: 25/25 pass.
- Full server suite: 74/75 files pass; `test/git-commit-gate.test.ts` had 2 timeouts under parallel load and passed 30/30 when rerun alone.
- Manual 1440 screenshots: `.dev/work/v6-html-rebuild-20261130/chat-current.png`, `page-*.png`, `switcher.png`.

## Known limits

See `decisions.md` rows 1–18. They are intentional adaptations, not unfinished placeholders.

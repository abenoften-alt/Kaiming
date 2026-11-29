# v6 rewrite test report

Date: 2026-11-29  
Task: v6-rebuild-20261129  
Verification profile: `broad`  
Environment: macOS arm64, Node 24, Vitest 3.2.7, Playwright Chromium, temporary harness data dirs.

## Independent Test

Commands from `kaiming/`:

| Command | Result |
|---|---|
| `npm --prefix webapp run typecheck` | pass |
| `npm --prefix webapp run build` | pass |
| `npm --prefix webapp test` | 22 files / 148 tests pass |
| `npx playwright test browser/v6.spec.ts --reporter=line` | 3 / 3 pass |
| `npx playwright test browser/smoke.spec.ts --reporter=line` | 10 / 10 pass |

Independent negative control:

- Temporarily added a v6 file importing `../app/App`; `v6-isolation.test.ts` failed as required with `__negctl__.tsx: ../app/App`.
- Removed the fixture; suite reran clean.
- Built-in test also asserts parent import rejected and sibling import allowed.

## Development self-check

- Manual route captures for chat, inbox, board, tasks, files, workspace, providers, models, usage, appearance.
- 1440px and 390px: no horizontal overflow on all listed routes.
- Project switcher at 390px: bounding box `x=12`, `width=358`, right edge `370` (inside 390 viewport).
- Isolation check: no `src/v6` import resolves outside `src/v6`.

## Coverage and limits

- The browser tests cover real route rendering, seeded project/session, settings, workspace, files, phone overflow, and onboarding.
- No live model call was made; model availability is only asserted by the real `config.test` flow.
- Other classic browser suites were not run by the independent tester; `smoke` and `v6` cover the shell isolation boundary.

## Known non-blocking observations

- Main JS bundle exceeds 500 kB and is not code-split.
- Isolation scan covers `.ts/.tsx/.css` literal import paths; it does not scan JSON or non-literal dynamic imports.
- Hardcoded Chinese copy is a v6 v1 choice; the formal i18n catalog remains the long-term requirement and is recorded for settlement.

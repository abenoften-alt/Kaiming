# V6 test report

Date: 2026-11-28
Task: v6-ui-refactor-20261128
Environment: macOS arm64, Node 24, Vitest 3.2.7, Playwright Chromium, local SQLite temp data dirs.

## Runs

| Command | Result | Evidence |
|---|---|---|
| `kaiming && npm run typecheck` | passed | exit 0 |
| `kaiming/webapp && npm run typecheck` | passed | exit 0 |
| `kaiming/webapp && npm run build` | passed | vite build, web-static produced |
| `kaiming && npm test` | passed | 75 files / 789 tests |
| `kaiming/webapp && npm test` | passed | 21 files / 146 tests |
| `kaiming && npx playwright test browser/v6.spec.ts browser/smoke.spec.ts` | passed | 13 / 13 |
| `kaiming && npx vitest run test/server-read.test.ts test/store.test.ts` | passed | 66 tests, including dirty-main Git worktree case |
| full `npx playwright test` | failed baseline | 74 / 78; three classic failures reproduce at `e46849f`; project reload flake passes alone |

## Not covered / disposition

- Full classic browser suite is not green at the v0.05 baseline: task-strip, status-bar model width, report md-body. Pre-existing debt, not v6 regression.
- No direct browser test for a second rename using the returned revision; code and server shape were inspected by final independent review. Disposition: non-blocking test gap.
- No direct assertion that `project.list.residualCount` equals `project.worktrees.residual.length`; both predicates were aligned and inspected. Disposition: non-blocking test gap.
- v6 design is fixed light; dark theme intentionally out of scope per user decision.

## Result

Passed for the v6 slice. The full classic browser suite retains known pre-existing failures.

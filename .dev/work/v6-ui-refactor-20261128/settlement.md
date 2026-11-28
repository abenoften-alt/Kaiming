# V6 settlement

Date: 2026-11-28
Status: independent Review passed after rework; Test passed for v6; classic baseline debt remains.

## Delivered

- `/v6` light workbench with project tabs, rail, chat, task ledger, inbox, project tabs, files, workspace, settings and welcome.
- Read-only aggregate/worktree APIs; no Task/Plan/permission semantics changed.
- Classic routes remain the default and are still backed by the original components.
- Root `workbench-v6/` is the authoritative design reference; classic UI is v0.05.

## Evidence

- `npm test` (server): 75/788 passed.
- `npm --prefix webapp test`: 21/146 passed.
- typecheck and build passed.
- `npx playwright test browser/v6.spec.ts`: 2/2 passed.
- `npx playwright test browser/smoke.spec.ts`: 10/10 passed.
- Full `npx playwright test`: 74/78; four classic cases failed and are recorded as open, not certified green.

## Residual / next

- Three classic failures reproduce at the v0.05 baseline (e46849f) and are pre-existing; the fourth is a project-page reload flake that passes alone. They remain open classic debt.
- Add a real Git fixture for worktree ahead/behind/overlap.
- Onboarding opens the real provider form; project add remains the switcher.
- v6 remains light-only by user decision; dark is deferred.


## Final review/test closure

- First independent review failed: 9 blocking findings.
- Rework closed all 9; second review found two remaining issues; both fixed.
- Final independent review: passed, no blocking regression.
- Server 75/789, webapp 21/146, v6+smoke browser 13/13.
- Full classic browser remains 74/78 with three baseline-reproducible failures and one flaky reload case.

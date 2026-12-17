# Navigation Budget Warnings Settlement

- Task: `navigation-budget-20261217`
- Date: 2026-12-17
- Plan: `.dev/work/navigation-budget-20261217/plan.md`
- Verification profile: `focused`
- User decision: all budget checks are warnings only; do not block `task(op=end)`.

## Delivered

- Added advisory budgets for `.dev/INDEX.md` (8 KiB soft / 16 KiB hard) and `.dev/PROJECT.md` (12 KiB soft / 24 KiB hard).
- `task(op=get)` and `task(op=end)` expose optional `warnings`; designer/settler dispatch envelopes include the reminder. Warnings never enter `gaps` or trigger refusal.
- Updated base, chief, designer, and settler prompts plus project-knowledge and agents-and-tools contracts to keep INDEX navigation-only and PROJECT a current-state snapshot.
- Added focused unit/tool/envelope tests with threshold and negative controls.

## Verification

- Focused tests: **3 files / 62 tests passed** (`knowledge-budget.test.ts`, `task-tools.test.ts`, `delegation.test.ts`).
- Prompt check: **15/15 passed**.
- Changed-file typecheck: **0 diagnostics**; 12 pre-existing unrelated diagnostics remain.
- `git diff --check`: clean.
- Independent Review: **PASS** after fixing P2/P3 non-blocking findings; Test report: `.dev/work/navigation-budget-20261217/test.md`.

## Operational note

- Prompt bodies are cached per workbench process; restart the workbench for the updated prompt text to take effect. No database schema, migration, or restart-required runtime code changes.
- Budget warnings are deliberately advisory; existing over-budget projects are not automatically rewritten and are not blocked.

## Commit

- Delivered in this delivery commit; `.dev/work/navigation-budget-20261217/**` and validation update are included.

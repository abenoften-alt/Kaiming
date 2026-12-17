# Navigation Budget Warnings Implementation

- Task: `navigation-budget-20261217`
- User decision: warnings only; never block `task(op=end)`; no cron, schema, or auto-rewrite.
- Plan: `.dev/work/navigation-budget-20261217/plan.md`

## Code changes

- `kaiming/src/runtime/knowledge-budget.ts`
  - Added fixed advisory budgets: `.dev/INDEX.md` 8 KiB soft / 16 KiB hard; `.dev/PROJECT.md` 12 KiB soft / 24 KiB hard.
  - `knowledgeBudgetWarnings(cwd)` uses `statSync` on the Task cwd/worktree, skips missing/unreadable/non-file paths, and returns deterministic non-blocking strings.
- `kaiming/src/tools/task-tools.ts`
  - `task(op=get)` returns optional `warnings` when navigation files exceed budget.
  - `task(op=end)` returns the same optional warnings on success, completion-gap refusal, store failure, missing active-worktree landing info, and catch-path failure.
  - Warnings never enter `gaps`, never alter completion checks, and `knowledgeWarnings` is initialized before the `try` so catch refusal also carries the advice when available.
- `kaiming/src/tools/delegation-tools.ts`
  - `DispatchEnvelopeFacts` carries optional `knowledgeBudgetWarnings`.
  - Host envelope adds `Navigation budget warning (non-blocking): ...` only for `designer` and `settler` dispatches; developer/reviewer/tester envelopes stay unchanged.
- Prompts/docs
  - Updated `base.md`, `settler.md`, `designer.md`, `chief.md` with bounded navigation rules.
  - Updated `docs/productnew/modules/project-knowledge.md` K-02 and `docs/technicalnew/agents-and-tools.md` for non-blocking warning semantics and budgets.

## Tests

- Added `kaiming/test/knowledge-budget.test.ts` covering both files, soft/hard thresholds, exact soft limit, missing files, and directory-at-file-path negative controls.
- Extended `kaiming/test/task-tools.test.ts` with get/end warning propagation, warnings excluded from gaps, over-hard end success, and refused-end warning coverage.
- Extended `kaiming/test/delegation.test.ts` with designer/settler-only envelope gating and no-warning/negative controls.

## Deviations and boundaries

- No permission, git-delivery, review-binding, schema, or Worktree changes.
- Prompt text is cached per workbench process; restart the workbench for the new prompt bodies to take effect.
- Budget warnings are advisory only; they intentionally do not record a Task start size or enforce a no-growth ratchet.

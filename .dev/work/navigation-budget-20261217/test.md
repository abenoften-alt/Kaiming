# Focused Test Report

- Task: `navigation-budget-20261217`
- Profile: `focused`
- Verdict: **passed**

## Commands and results

```text
npm --prefix kaiming test -- test/knowledge-budget.test.ts test/task-tools.test.ts test/delegation.test.ts
```

- **3 files / 62 tests passed**
- `kaiming/test/knowledge-budget.test.ts`: 4 tests passed
- `kaiming/test/task-tools.test.ts`: 29 tests passed
- `kaiming/test/delegation.test.ts`: 29 tests passed

```text
npm --prefix kaiming run check:prompts
```

- **15/15 prompt-language checks passed**

```text
npm --prefix kaiming run typecheck
```

- Changed files (`knowledge-budget.ts`, `task-tools.ts`, `delegation-tools.ts`, new tests) have **0 diagnostics**.
- Repository retains **12 pre-existing unrelated diagnostics** in `test/web-i18n-keys.test.ts` and `webapp/src/v6/i18n/*`.

```text
git diff --check
```

- Clean.

## Negative controls and acceptance checks

- Over-hard navigation files (`.dev/INDEX.md` >16 KiB and `.dev/PROJECT.md` >24 KiB) still let a read Task complete; warnings are present and `gaps` is absent.
- Navigation warnings are excluded from completion `gaps` and never refuse `end`.
- Missing files, exact soft limits, and directory-at-file-path cases produce no warning.
- Dispatch warning appears only for `designer`/`settler`; developer and no-warning cases are negative controls.
- Both soft and hard thresholds are covered for both files.

## Not run / boundaries

- No full suite or browser E2E (focused profile; behavior only touched task tool output, prompt text, and tests).
- Prompt change requires restarting the workbench process to refresh cached prompt bodies.

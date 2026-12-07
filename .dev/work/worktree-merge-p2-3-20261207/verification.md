# Verification

Final independent Test (agent WorktreeMergeTest2), after the last code edit:

- `cd kaiming && npx vitest run` -> 80 files, 855 tests passed.
- `npm --prefix kaiming/webapp run typecheck` -> passed.
- `npm --prefix kaiming/webapp run test` -> 33 files, 199 tests passed.
- `npm --prefix kaiming/webapp run build` -> passed (Vite chunk-size warning only).
- `git diff --check` -> no output.

Live browser check on an isolated copy (`127.0.0.1:4174`) confirmed:
- chat header: `kaiming/t-36171c8e066d` + `kept`;
- rail row: `kaiming/t-36171c8e066d` + `kept`;
- footer: `main + 0 active Worktrees | Residual 1`.

Focused negative controls:
- conflicting merge aborts and leaves main clean;
- zero-commit / wrong-main branch is not "already merged";
- untracked `.dev/work` does not block the tracked-clean gate;
- cancelled zero-commit `branch_kept` Task is not recovered;
- completed non-zero retained tip is positively recovered;
- UI `backlog.add` and tool allocation use the project sequence;
- `editRaw` refuses a third copy of an already duplicated id;
- merged backlog tree is parsed with `cwd=''`;
- monorepo backlog path uses `workspaceRelPath`.

Source-only backend typecheck is clean. Full `npm run typecheck` still reports the repository's
pre-existing `test/web-i18n-keys.test.ts` / webapp module-resolution diagnostics; no changed
source file reports a diagnostic.

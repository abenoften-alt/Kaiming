# Worktree 分支生命周期 Independent Test Report

- Task: `worktree-branch-lifecycle-20261217`
- Plan: `.dev/work/worktree-branch-lifecycle-20261217/plan.md`
- Profile: `broad`
- Independent test session: `WorktreeLifecycleTest` (read-only production/tests; only this artifact written)

```yaml
test:
  task: worktree-branch-lifecycle-20261217
  environment: >-
    macOS darwin 25.5.0 arm64, Node v24.8.0, repo /Users/huyaohua/huyh/work/aigrouptool,
    verification profile broad, uncommitted working tree at test time.
  runs:
    - command: >-
        npm --prefix kaiming test -- test/workspace-reconcile.test.ts test/worktree.test.ts
        test/task-tools.test.ts test/deletion-gate.test.ts test/runtime.test.ts
        test/os-sandbox.test.ts test/server-write.test.ts test/server-read.test.ts
        test/web-i18n-keys.test.ts
      result: passed
      exit_code: 0
      evidence: >-
        Test Files 9 passed (9); Tests 235 passed (235). Per file: workspace-reconcile 11,
        worktree 22, task-tools 30, deletion-gate 21, runtime 68, os-sandbox 16,
        server-write 32, server-read 31, web-i18n-keys 4.
    - command: npm --prefix kaiming run check:prompts
      result: passed
      exit_code: 0
      evidence: 15/15 prompt-language checks passed (chief/settler/base/specialists/etc; boundaries and links).
    - command: npm --prefix kaiming/webapp run typecheck
      result: passed
      exit_code: 0
      evidence: tsc --noEmit clean.
    - command: npm --prefix kaiming/webapp run build
      result: passed
      exit_code: 0
      evidence: >-
        vite v7.3.7 built 281 modules in 2.09s; wrote ../web-static/index.html and JS/CSS assets.
        Non-fatal chunk >500 kB warning only.
    - command: npm --prefix kaiming run typecheck
      result: passed
      exit_code: 2
      evidence: >-
        Same pre-existing 12 diagnostics in 2 untouched files: test/web-i18n-keys.test.ts (7) and
        webapp/src/v6/i18n/catalog.ts (5). Neither file is in the task diff; changed files emit 0
        diagnostics. Expected baseline preserved.
    - command: git diff --check
      result: passed
      exit_code: 0
      evidence: No whitespace/patch-format errors.
    - command: >-
        Node ad-hoc probes (node --experimental-strip-types --input-type=module, temp dirs only,
        no repo writes): cleanupTerminalWorkspace + withRepoLock; mergeRetainedBranch +
        cross-chief task(op=merge); mergePreview mains facts; settler linked-worktree policy.
      result: passed
      exit_code: 0
      evidence: >-
        All 4 probes exited 0. cleanup: dirty worktree refused (WORKSPACE_BUSY; worktree/dirty
        file/task state preserved); unmerged branch refused (WORKSPACE_BUSY; branch kept);
        cleanup under held repo lock refused (WORKSPACE_BUSY "another landing or worktree
        operation"); merged branch cleanup succeeds and marks removed. merge: dirty main, moved
        main, conflict, empty branch all rejected with zero main writes and task left
        branch_kept; cross-chief c-2 task(op=merge) succeeds ff-only preserving branch tip SHA
        and invalidates owner c-1. preview: untracked-only dirty main appears in main.dirtyPaths
        while mainTrackedClean stays true; main.tasks lists active in_place and legacy tasks,
        excludes terminal/active-workspace tasks. sandbox: settler linked-worktree policy
        writable = worktree + own gitDir + shared objects/refs/logs (+ temp/cache), excludes
        common .git root and other worktree admin dir; hooks read-only; gc.auto=0 injected.
  not_covered:
    - area: Committed regression tests for cleanupTerminalWorkspace refusal/lock and mergeRetainedBranch blockers
      reason: >-
        No committed test calls cleanupTerminalWorkspace directly for dirty/unmerged refusal or
        lock contention, and no committed test calls mergeRetainedBranch for dirty-main/moved-main/
        conflict/empty rejection. Lower-level mergeWorktree/mergePreview tests cover moved-main,
        conflict and empty; dirty-main and lock were verified by ad-hoc probes above and source
        inspection only.
      disposition: pending
    - area: Committed assertion that cross-chief task(op=merge) invalidates owner session
      reason: >-
        task-tools.test.ts asserts owner-target invalidation for cross-chief cleanup; worktree.test.ts
        exercises cross-chief merge success but passes no onTaskChange. Shared target-session logic and
        runtime behavior were verified by probe.
      disposition: pending
    - area: Committed assertion for mergePreview main.tasks (in_place/legacy occupants)
      reason: server-read.test.ts asserts main.dirtyPaths (including untracked-only) but only types main.tasks; occupancy filtering verified by probe.
      disposition: pending
    - area: Committed assertion for exact linked-worktree settler writableRoots
      reason: >-
        os-sandbox.test.ts covers real settler commit in linked worktree, read-only hooks,
        gc.auto=0 injection, and blocked unregister of another worktree; exact root allow-list
        (own gitDir + shared objects/refs/logs, common .git root excluded) verified by probe.
      disposition: pending
    - area: WorkspacePage UI behavior (disabled merge action, dirty paths/occupants rendering)
      reason: Only webapp typecheck and production build were run; no browser/component regression or visual smoke.
      disposition: accepted
    - area: Completed terminal landing resurrection
      reason: >-
        Cancelled terminal landing resurrection is covered by workspace-reconcile.test.ts; completed
        terminal landing uses the same terminal skip/guards but is not separately asserted.
      disposition: pending
    - area: Full repository test suite and real browser visual regression
      reason: Broad profile ran the listed risk-focused files plus prompt check and webapp build.
      disposition: accepted
    - area: Phase 2 scope (auto-migrate paused in_place Task, dirty-main stash/pop, integration worktree merge queue, MCP new tools)
      reason: Explicitly out of scope for this delivery.
      disposition: accepted
  result: passed
```

## Negative-control inspection

- `workspace-reconcile.test.ts`: genuine assertions, not tautologies — cancelled landing stays cancelled and is reconciled to `removed` (`landingsMerged=0`, `landingsBranchKept=0`); real stale `git worktree` registration with deleted directory reconciles `removed`; missing branch clears branch reference without claiming `merged`; existing terminal worktree directory is preserved.
- `deletion-gate.test.ts`: direct rules block `git worktree add/remove/-C … prune/move`; gate handler with `isTrusted: () => true` and `sandboxActive: true` still blocks and points to `task(op=cleanup)`. Read-only `git worktree list` allowed.
- `worktree.test.ts` / `task-tools.test.ts`: chief merge succeeds only with clean, unmoved main (ff-only), cleans worktree/branch and preserves branch SHA; ff-only moved-main refusal keeps main HEAD; forced-worktree create reports `workspaceOccupiedBy`; cross-chief cleanup succeeds and announces owner `c-1`.
- `server-read.test.ts`: merge preview reports real `dirtyPaths`, including an untracked-only file; no repository writes observed by existing read-only preview assertions.
- `os-sandbox.test.ts`: real-kernel settler cannot unregister another worktree (exit nonzero, directory remains, `git worktree list` unchanged); `gc.auto=0` injected only for `workspace-write-git`.
- `workspace-cleanup.ts` / `workspace-merge.ts` blockers, owner merge invalidation, preview occupant list, and settler writable-root allow-list were additionally verified by the ad-hoc probes recorded above because committed assertions are missing/partial; those gaps are listed under `not_covered`.

## Result

**PASSED** — all required broad commands passed (with the known pre-existing 12 typecheck diagnostics in untouched Web UI/i18n files), `git diff --check` is clean, and all negative-control behaviors passed either in committed tests or independent probes. Remaining gaps are coverage/regression-test omissions and UI/browser/Phase-2 boundaries recorded above, not behavioral failures.

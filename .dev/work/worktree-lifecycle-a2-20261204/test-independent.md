# Independent Test — A2a/A2b/A3 Worktree lifecycle

Date: 2026-12-04
Baseline: `23a29f0`. The first round was committed as `38d9a7d` (`fix: make worktree landing and
cleanup recoverable`, 09:46) during verification; the second review-fix round was still uncommitted
at the time of the final runs (pinned versions below and in the second-round section).
Tester: A2Test (independent; no development chat read, no product source modified)

## Environment

| Item | Value |
| --- | --- |
| Host | macOS 25.5.0, arm64 |
| Node | v24.8.0 (engines `>=22.19.0`) |
| npm | 11.6.0 |
| Git | 2.39.3 (Apple Git-146) |
| Vitest | 3.2.7 |
| Work dir | `/Users/huyaohua/huyh/work/aigrouptool` |

All Git fixtures were throwaway repositories under the OS temp dir. No user project was touched.
Several temporary probe files were used (`zz-a2-independent-probe`, `zz-a2-fix-probe`,
`zz-a2-cleanup-probe`, `zz-a2-final-probe`, `zz-a2-last-probe`, `zz-a2-reviewfix-probe`,
`zz-a2-final-rf` under `kaiming/test/`) and all were deleted; the tree is back to the implementers'
state.

## Commands and results

### 1. Targeted suite

```
cd kaiming && npx vitest run test/worktree.test.ts test/git-commit-gate.test.ts \
  test/workspace-reconcile.test.ts test/store.test.ts test/server-read.test.ts
```

Result (pre-fix): **5 files / 113 tests passed**, 14.56 s (wall 15.54 s). No flake.
Result (post-fix rerun): **5 files / 115 tests passed**, 19.5 s. The two extra tests are
`workspace-reconcile.test.ts`'s `uses a retained worktree for a non-terminal branch_kept Task` and
`worktree.test.ts`'s `deletes a merged branch relative to the verified base, not HEAD`, both added
by the implementer during the fix window.
Result (second review-fix round, final tree): **5 files / 115 tests passed**, 21.9 s.

### 2. Full suite (isolated)

```
cd kaiming && npm test
```

Result (pre-fix): **79 files / 827 tests passed**, 40.42 s (wall 41.18 s). Exit 0. No flake.
Result (post-fix rerun): **79 files / 829 tests passed**, 40.56 s (wall 41.28 s). Exit 0.
Result (second review-fix round, final tree): **79 files / 829 tests passed**, 43.05 s. Exit 0.
One intermediate full run of this round hit three 5 s timeouts in `git-commit-gate.test.ts`
(`follows nesting down…`, `accepts … a real submodule`, `lists the uncommitted files…`) under heavy
load (collect 87.5 s / tests 244 s). The same file passed alone 32/32 and the clean full rerun above
is 829/829, so this is recorded as a load flake, not a product failure.
(Logs: `/tmp/kaiming-npm-test.log`, `/tmp/kaiming-npm-test-final2.log`,
`/tmp/kaiming-npm-test-reviewfix.log`, `/tmp/kaiming-npm-test-rf2.log`.)

### 3. Typecheck

```
cd kaiming && npm run typecheck
```

Result: exit 2, **12 diagnostics**, all pre-existing and outside the changed files:

| File | Lines | Count |
| --- | --- | --- |
| `test/web-i18n-keys.test.ts` | 80, 89, 90, 91, 101 (×3) | 7 |
| `webapp/src/v6/i18n/catalog.ts` | 8, 9, 10, 11, 12 | 5 |

No diagnostic in `src/runtime/worktree.ts`, `src/runtime/workspace-reconcile.ts`,
`src/store/store.ts`, `src/tools/task-tools.ts`, `src/tools/completion-git.ts`,
`src/server/{main,read-methods,write-methods}.ts`, `src/runtime/runner.ts`, or
`webapp/src/v6/workspace/WorkspacePage.tsx`. Matches the known 12.

### 4. Independent probe suite (temporary, deleted afterwards)

13 probes in one file; **12 passed, 1 failed**. The failure is a product defect, reproduced on every
pre-fix run (4/4), not a flake. Details below; the fix was verified by a separate 6-probe rerun
(see “Fix verification (post-fix)” below).

## Probe results

### A2a — landing safety

| Probe | Result |
| --- | --- |
| `landWorktree` with a dirty worktree | PASS — `branch_kept`, detail "uncommitted changes", branch kept, no merge |
| `landWorktree` with `expectedCommit` behind the moved tip | PASS — `branch_kept`, detail "moved", branch tip preserved, main unchanged |
| `landWorktree` with main moved past `baseCommit` (known-bad negative control) | PASS — `branch_kept`, main untouched; pre-existing user file unchanged |
| `task(op=end)` on an active Task whose worktree HEAD is on another branch | **PRE-FIX FAIL** → **POST-FIX PASS**. Landing was safe, but pre-fix the tool refused `COMPLETION_INCOMPLETE` and left the Task paused/branch_kept; retries refused identically. Fixed and re-verified below. |

### Defect (pre-fix, now fixed): a branch_kept landing could never complete

Observed through the real `task` tool with a passed review + settlement:

```
{"code":"COMPLETION_INCOMPLETE","gaps":[
  "the delivery changed after the last passed review (r-rv-…); review the current delivery again"]}
```

State after the refused `end`: `status=paused`, `workspaceState=branch_kept`, branch and worktree
retained, main has no delivery file. A second `end` took the `branch_kept` branch of `endOp` and
refused with the same gap.

Mechanism (proved by a passing store-level probe):

1. `endOp` (active) calls `beginLanding` then `landWorktree` → `branch_kept`.
2. It then calls `store.markLandingBranchKept`, which persists `workspaceState='branch_kept'`,
   `status='paused'` **before** completion is written.
3. `finish()` → `store.endTask` re-runs `taskCompletionGaps`, whose `completionBlockers` compares the
   review digest via `requireTaskCwd(task)`. `resolveTaskCwd` covered `active|provisioning|landing`
   and non-terminal `merged`, but **not `branch_kept`**, so the cwd became the chief's main
   checkout. The reviewed files (the branch-only delivery) did not exist there, so
   `digestOfPaths(main, reviewedPaths) !== review.digest` and completion was refused.
4. The same happened to a `branch_kept` row recovered by `reconcileWorkspaces`, and after
   pause/resume, so the Task could not be closed at all. `task.workspace.remove` also refused because
   only terminal Tasks are allowed.

Impact: the documented first step of the `branch_kept` contract ("Task 以 `workspaceState='branch_kept'`
收口并保留分支 / 需手工合流") failed; the Task only became closable after the user manually merged
the branch into main (which is exactly the step `branch_kept` is supposed to defer). This was a
regression from the pre-change flow, where completion was checked while the row was still `active`.

Suggested fix direction (implementer's decision): treat a non-terminal `branch_kept` row with an
existing `workspacePath` like `landing`/`merged` in `resolveTaskCwd` (the read model already shows a
retained worktree for it), or check/persist completion before `markLandingBranchKept` mutates the
row. A regression test should call `task(op=end)` on a real branch_kept landing and assert
`status=completed`, `workspaceState=branch_kept`, branch retained.

### Fix verification (post-fix)

After the defect was reported, `Store.resolveTaskCwd` was changed to include a non-terminal
`branch_kept` row with an existing `workspacePath` in the worktree branch (alongside `merged`).
A fresh 6-probe temporary suite was run against the settled tree (including concurrent
review-driven edits to `worktree.ts`/`write-methods.ts`) and **all 6 passed**:

| Post-fix probe | Result |
| --- | --- |
| `task(op=end)`, worktree HEAD on another branch | PASS — `status=completed`, `workspaceState=branch_kept`, `blockReason=null`, branch + worktree retained, main still lacks the delivery, both member sessions released |
| `task(op=end)`, worktree dirty in a non-delivery path (`.dev` scratch) | PASS — completes `branch_kept`, scratch file and branch retained |
| `task(op=end)` on a `branch_kept` row recovered by `reconcileWorkspaces` from a non-ancestor landing | PASS — completes `branch_kept`, `paused` cleared, `landedCommit=null`, branch retained |
| `resolveTaskCwd` / `Store.endTask` on a persisted `branch_kept` row | PASS — cwd is the retained worktree (not the chief checkout) and `endTask` returns `ok` |
| Recovered merged landing still closes and cleans | PASS — `merged`, worktree removed, branch deleted, `branchName=null` |
| Ignored `.dev` Plan still skipped | PASS — completes `merged` |

Pre-fix / post-fix diff on the reported symptom: the same wrong-HEAD repro that returned
`{"code":"COMPLETION_INCOMPLETE","gaps":["the delivery changed after the last passed review …"]}`
now returns a successful `end` with `workspaceState=branch_kept` and the branch intact.

The post-fix tree also carried concurrent review-driven cleanup changes: `removeBranch` gained a
`mergedInto` option (prove ancestry against the recorded base, then force-delete with `git branch
-D`, so deletion no longer depends on the main checkout's HEAD), `removeWorktree` accepts
`mergedInto`, and `task.workspace.remove` / `task(op=end)` pass the recorded `baseBranch`. A
separate cleanup rerun on the final tree passed:

| Cleanup probe (final tree) | Result |
| --- | --- |
| Merged worktree + merged branch | PASS — worktree gone, branch deleted, `branchName=null`, audit paths kept, empty project parent removed, second cleanup succeeds |
| Branch-only residual, branch not merged (first round) | PASS then superseded — the first round marked `workspaceState=removed` and kept the branch; the review fix now refuses this as fake success (see the second review-fix round) |
| Merged branch while the main checkout is on `elsewhere` | PASS — deletion still works after the ancestry proof against `baseBranch`, so cleanup no longer depends on the main checkout's HEAD |

Robustness note: a synthetic terminal `branch_kept` row with `baseBranch === null` and an unmerged
branch makes `task.workspace.remove` return `WORKSPACE_BUSY`. Every worktree Task records
`baseBranch`, and legacy null rows have `branchName === null`, so this is unreachable through the
traced product flows; the response is consistent with the new “prove the merge before deleting”
rule.

### A2b — recovery and cleanup

| Probe | Result |
| --- | --- |
| `landing` + `landedCommit` is an ancestor of the base branch → `reconcileWorkspaces` | PASS — `landingsMerged=1`, `workspaceState=merged`, `status=paused` (not completed), `landedCommit` retained, `blockReason` tells the user to call `task(op=end)` |
| `landing` + `landedCommit` is not an ancestor (known-bad negative control) | PASS — `landingsBranchKept=1`, `branch_kept`, `paused`, `landedCommit=null`, branch still exists |
| Second `end` after the merged recovery (review recorded against the worktree) | PASS — closes from `workspacePath`, `status=completed`, `workspaceState=merged`, `blockReason=null`, `branchName=null`, worktree removed, `kaiming/<taskId>` deleted, `workspacePath` retained as audit, both member sessions released |
| Cleanup of a merged worktree via `task.workspace.remove` | PASS — `workspaceState=removed`, branch deleted, `branchName=null`, `worktreeRoot`/`workspacePath` retained, empty `<worktreeRoot>/<projectId>` parent removed; a second cleanup succeeds |
| Branch-only residual, branch not merged (known-bad negative control) | SUPERSEDED by the review fix: the first round marked it removed and kept the branch; the final behavior refuses `WORKSPACE_BUSY` while the directory is gone and the branch is unmerged (see the second review-fix round) |
| `.dev` Plan uncommitted (write Task) | PASS — `end` refused with `COMPLETION_INCOMPLETE` mentioning `plan.md` and "not committed"; after `git add .dev && git commit`, `end` completes `merged` |
| `.dev` ignored by `.gitignore` | PASS — `git status` clean, `git check-ignore` matches, `end` completes `merged` without demanding the Plan commit |

### A3 — terminal release, WORKSPACE_GONE, rebind

| Probe | Result |
| --- | --- |
| `endTask` with chief + two member sessions bound | PASS — all three `currentTaskId` cleared (not only the chief) |
| `InputRunner.runNext` for a member whose workspace was deleted | PASS — `blocked_project` / `WORKSPACE_GONE`, detail names the Task |
| Non-member session with a missing cwd (negative control) | PASS — `PROJECT_UNAVAILABLE`, not `WORKSPACE_GONE` |
| `projectRebindGaps` with a cancelled Task still holding `branchName` | PASS — gap "still retains a worktree/branch"; after `markWorkspaceRemoved(..., {branchRemoved:true})` gaps are empty |

## Second review-fix round (2026-12-04 12:14–12:19)

Final tree pinned for this round: `store.ts` 12:16:20, `task-tools.ts` 12:07:56,
`write-methods.ts` 12:08:58, `worktree.ts` 12:10:57, `workspace-reconcile.ts` 12:10:18,
`worktree.test.ts` 12:12:13. The last store edit also clears `blockReason` on a successful cleanup
(`markWorkspaceRemoved`, `markWorkspaceBranchRemoved`).

12 independent probes passed on the first pass, then 4 targeted re-probes passed on the final store
version. Coverage:

| Second-round probe | Result |
| --- | --- |
| Fix 1: merged cleanup failure | PASS — `end` returns `cleanup:'kept'` + `cleanupError`; Task `completed`, `workspaceState='merged'` (no longer downgraded to `branch_kept`), `blockReason` set, branch/worktree retained; after the blocker is removed, `task.workspace.remove` marks `removed`, deletes the merged branch and clears `blockReason` |
| Fix 1 contrast: successful merged cleanup | PASS — `cleanup:'removed'`, `workspaceState='merged'`, `blockReason=null`, branch deleted, worktree gone |
| Fix 2: directory gone + unmerged branch | PASS — `WORKSPACE_BUSY` ("not merged"), `workspaceState`/`branchName` unchanged, branch tip intact; after a manual merge the retry succeeds and deletes the branch |
| Fix 2: branch-only residual (no directory) | PASS — same `WORKSPACE_BUSY` refusal, no fake `removed` |
| Fix 2 contrast: real unmerged worktree | PASS — worktree removed, branch retained, `workspaceState='removed'`, branch tip unchanged |
| Fix 2 contrast: directory gone + merged branch | PASS — removal succeeds and the merged branch is deleted |
| Fix 3: active branch_kept detail | PASS — `landingDetail` (the landing reason) plus `branchName`/`baseBranch`/`baseCommit` in the `end` details; `blockReason` equals `landingDetail` and is preserved, not NULLed |
| Fix 3: recovered branch_kept second end | PASS — `landingDetail` is the reconcile reason and `blockReason` is preserved |
| Fix 3 contrast: merged end | PASS — no `landingDetail`, `blockReason=null` |
| Folded: rebind residual | PASS — a terminal Task with an existing `worktreeRoot` blocks rebind; after deleting the directory gaps are empty |
| Folded: orphan canonicalization | PASS — with a symlinked worktree root, a known empty worktree is kept while a genuine empty orphan is removed (`orphanDirectories=1`) |
| Folded: parent removal | PASS — `removeWorktree` removes the empty project parent but keeps it while a sibling worktree exists |

Verdict for this round: **passed**.

## Not covered

- `startWorkbench` end-to-end: the new `reconcileWorkspaces` invocation after provisioning cleanup,
  its log line, and `rmSync(sandbox.tempRoot)` on shutdown were not exercised through server start.
  `reconcileWorkspaces` was tested directly; the wiring was only read.
- Provisioning recovery failure path (`finishProvisioningTask(..., 'branch_kept')`) was not exercised;
  the provisioning-failure success path (empty parent removed) is covered by the repo test.
- `cleanDeadTempRoots` (`/tmp/kaiming/p-*` for dead PIDs) and non-empty orphan retention were not
  independently probed (only the empty-orphan branch is covered by the developer test).
- The v23→v24 migration is executed indirectly by the v20/v21 migration tests reaching
  `SCHEMA_VERSION`; no probe asserted a populated v23 database gains `landedCommit` with data intact.
- `.dev` evidence durability when `.dev` is ignored and the worktree is removed (the documented
  boundary) was not tested.
- Browser/`WorkspacePage.tsx` cleanup entry conditions were read, not driven.
- No mutation testing, load/performance, or Windows path behavior.
- The repo regression test added with the fix asserts `resolveTaskCwd` returns the retained worktree
  for a non-terminal `branch_kept` row; the end-to-end `task(op=end)` closure is covered only by the
  independent probe (deleted). If the team wants a permanent guard for the full path, a worktree
  end-to-end test is still worth adding.

## Verdict

**passed** — the first independent round found one lifecycle defect (a safe `branch_kept` landing
could not be completed by `task(op=end)` because the completion re-check resolved the cwd to the
main checkout after `markLandingBranchKept` persisted `branch_kept`). The implementer fixed
`resolveTaskCwd` to use the retained worktree for a non-terminal `branch_kept` Task with an existing
`workspacePath`; the repro and regressions were re-run and all 6 post-fix probes passed, plus a
3-probe cleanup rerun and a final 3-probe spot rerun.

The second review-fix round (cleanup-pending keeps `merged` and clears its reason on success;
`task.workspace.remove` refuses fake success for a gone directory + unmerged branch;
`branch_kept` returns `landingDetail`/branch fields and preserves `blockReason`; plus rebind,
canonical orphan comparison, and centralized parent removal) was independently re-probed:
12/12 then 4/4 on the final store edit, all passed.

On the final tree: targeted **5 files / 115 tests**, full **79 files / 829 tests**, typecheck the
same known **12** diagnostics (all outside the changed files). A2b recovery, the second `end` on a
recovered merged Task, `.dev` gating, residual cleanup, member release, `WORKSPACE_GONE`, and rebind
rejection all behave as specified. Remaining gaps are listed under “Not covered”; the repo suite now
also carries the regression tests added by the implementer.

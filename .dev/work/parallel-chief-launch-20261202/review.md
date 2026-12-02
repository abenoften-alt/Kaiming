# Parallel chief launch · independent re-review

- Task: `parallel-chief-launch-20261202`
- Reviewed state: current uncommitted working tree after the B1/B2 and non-blocking fixes (2026-12-02)
- Scope: `session(op=spawn)`, `task(op=list)`, atomic batch store, runner/server wiring, tests, product/technical docs and chief prompt.
- Method: re-read the changed implementation and its consumers, reread the updated tests, and reran the checks below. I did not edit source or docs; this file is the only write.

## Verdict

**PASS** — no blocking correctness finding remains.

The two previous blockers are resolved, and the newly added tool-level replay path, design-producer test, changed-payload conflict test and real-host entry test cover the important integration points. The remaining items below are non-blocking test/documentation gaps, not reasons to hold the change.

## Previous blockers, rechecked and resolved

### B1 (resolved): retry after commit now replays instead of creating a duplicate batch

`spawnBatchDigest` (`kaiming/src/store/store.ts:510-526`) computes identity from project/sourceSession/sourceInput plus sorted, deduplicated backlog ids. Interaction ids, instructions, titles, goals and scope summaries no longer enter the digest. `session-tools.ts:269-291` computes the same digest from the parsed targets and checks `getRequestReceipt` before any precheck or confirmation. If the batch is already committed it returns `created:false, replayed:true` with the stored sessions and does not prompt again. The store also checks the receipt before source/target state (`store.ts:1171-1191`). This covers the late-retry case where the spawned sessions have already created Tasks: the receipt is returned before the target-claim precheck can refuse.

Evidence: `test/session-spawn.test.ts:220-234` (tool-level retry, one confirmation, no second session), `:315-341` (store replay with a different interaction and changed instruction, plus `REQUEST_CONFLICT` for a changed target set).

### B2 (resolved): gap-register no longer requires `COMPLETION_INCOMPLETE` when main moved

`docs/technicalnew/gap-register.md:356` and `:370` now describe `landWorktree` returning `branch_kept` and preserving `kaiming/<taskId>`; the old `COMPLETION_INCOMPLETE` expectation is gone from the P3-2 negative control. This agrees with `kaiming/src/runtime/worktree.ts:247` and the updated contract text.

The other reported non-blocking items were also addressed: the confirm interaction guard now rejects `'none'` (`session-tools.ts:319-321`); the rollback test now writes the first target's session and input before failing at the second target's input (`test/session-spawn.test.ts:344-377`); the unused `B-5` fixture now drives a `DESIGN_NOT_READY` case (`:36-39`, `:259-262`); and `test/session-spawn-entry.test.ts` exercises the real workbench/stub-model path through `interaction.respond` and the SSE `invalidate{entity:'session'}` frame.

## Remaining non-blocking findings

### N1. The `currentTaskId` gate still lacks an isolating negative control

- File: `kaiming/test/session-spawn.test.ts:227-230`
- Code: `kaiming/src/tools/session-tools.ts:106-118`
- Priority: 2 · Confidence: 0.9

The busy-source case creates an open Task for `c-1` and spawns `B-2`. If the `session.currentTaskId !== null` check were removed, the following `openTasks.some(task => task.chiefSessionId === context.sessionId)` check would still produce `WORKSPACE_BUSY`. The Plan's required mutation ("remove the currentTaskId check and the test really fails") therefore does not hold. The behavior is correct; the negative control is not isolated. Add a case where the currentTaskId is the only signal, or test the open-Tasks check separately.

### N2. The rollback test now exercises a later write, but its input assertion still cannot observe the spawned input row

- File: `kaiming/test/session-spawn.test.ts:344-377`
- Priority: 3 · Confidence: 0.9

Clock call 5 is the second target's `acceptInput` timestamp, after the first target's session and input and the second target's session have been written, so the test now meets the "later write" requirement. However, after the failure it asserts `listInputs('c-1')`, which is the source session and never receives a spawned input. A leaked input row for a rolled-back spawned session would not be observed. Query the spawned session ids (or add a store query for all inputs in the project) to pin the input rollback directly. The transaction implementation itself is correct.

### N3. The changed-payload conflict test only changes the target count

- File: `kaiming/test/session-spawn.test.ts:341-344`
- Priority: 3 · Confidence: 0.8

`spawnBatchDigest` deliberately treats the same sorted backlog-id set as one batch; title, goal, scope and order are excluded. The added conflict case changes `[B-1,B-2]` to `[B-1]`, which proves a different set conflicts, but does not pin the intended behavior for same ids with a changed goal/scope or reversed order. If those are display/estimate text (as the code comment says), document that normalization in the `session` contract and keep the test; if they are part of the confirmed batch, include them in the canonical digest. This is a product-semantics decision, not a demonstrated code failure.

### N4. Server entry test covers the success path only

- File: `kaiming/test/session-spawn-entry.test.ts:25-183`
- Priority: 3 · Confidence: 0.85

The test proves that a confirmed spawn commits, the new session appears, the source remains without a Task, and a session invalidation frame is published. It does not cover a cancelled/refused spawn at the server boundary, so it does not directly assert "no invalidation and no worker wake on failure" from the Plan's server-test requirement. The tool/store tests cover no rows on cancel; an entry test that answers `confirmed:false` and observes no new session/frame would close the loop. The implementation order in `main.ts:389-396` looks correct.

### N5. Browser/restart evidence is author-reported, not independently reproduced here

- File: `docs/technicalnew/validation.md:572-584`
- Priority: 3 · Confidence: 0.9

The new validation entry claims a temporary `/v6` browser run and a visible left-rail session without refresh. I did not independently run that browser path; `session-spawn-entry.test.ts` exercises the RPC/SSE entry point, not the v6 UI. The entry also does not record a workbench restart for prompt v15 even though the prompt is cached per process; the implementation record says a restart is required. Record the restart and the browser observation, or mark them explicitly as not independently verified, before treating AC-67 as fully evidenced.

### N6. Full-suite evidence has one transient unrelated failure

- Priority: 3 · Confidence: 0.9

The full suite run below reported one failure in `test/git-commit-gate.test.ts` (the nested-repository observation case) while 805/806 tests passed. Re-running that file alone passed 30/30, and the patch does not touch git observation. This looks like an existing parallel-suite flake, but the validation entry's "77 files / 805 tests passed" is not the result of the run I observed (the new entry test makes 806), so update the recorded numbers or note the flake.

## Checks run (actual results)

- `npm --prefix kaiming test -- test/session-spawn.test.ts test/session-spawn-entry.test.ts test/tool-sets.test.ts test/task-tools.test.ts` → 4 files, 55 tests passed.
- `npm --prefix kaiming run typecheck` → passed (`tsc --noEmit`).
- `npm --prefix kaiming run check:prompts` → 15/15 passed; `chief.md` remains English.
- `npm --prefix kaiming run build` → passed; only the existing Vite >500 kB chunk warning.
- `npm --prefix kaiming test` → 77 files / 806 tests; 805 passed, 1 failed (`test/git-commit-gate.test.ts`, nested-repository observation). `npm --prefix kaiming test -- test/git-commit-gate.test.ts` → 30/30 passed on rerun. Not reporting the full suite as green.
- Not run: the real `/v6` browser path and a workbench restart. I did not reproduce the validation entry's browser claim.

## What is correct

- Gate: only chief, `ctx.hasUI`, `channel === null`, `currentTaskId === null`, no open Task; precheck before the dialog and the same facts rechecked after confirmation. No `authorizationRef` is accepted. The first input is `kind:'user'` and records the confirmation interaction; `'none'` is now rejected.
- Atomicity: sessions, first inputs and the batch receipt are one `Store.transaction`; nested `createSession`/`acceptInput` join it, so a later failure rolls back all rows. The retry lookup runs before the dialog and returns the committed batch without a second confirmation.
- `task(op=list)`: chief-only at the schema level, project-scoped, open Tasks only, explicit summary fields, no report bodies/revision/other projects, sorted by `updatedAt`; specialist `list` is rejected.
- Side rail: `onSpawned` is called only after `spawnChiefSessions` returns; `main.ts` publishes `invalidate{entity:'session'}` for each new session and then calls `worker.notify()`. Cancel and refusals return before the store.
- Worktree preflight: `assertWorktreeBase` checks Git, HEAD and a named branch for two targets or an existing open write Task, before the dialog and again after confirmation; existing `branch_kept` landing behavior is unchanged.
- Docs/product: C-07, AC-67, the agent/tool contract, architecture/storage notes, delivery rules and the English v15 chief prompt are aligned with the implemented behavior; the previous gap-register contradiction is gone.

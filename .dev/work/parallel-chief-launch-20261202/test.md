# 并行启动独立主管会话 Test

- Task: `parallel-chief-launch-20261202`
- Date: 2026-12-02 14:52 CST (+08:00)
- Environment: macOS Darwin 25.5.0 arm64, Node v24.8.0, npm 11.6.0, SQLite `node:sqlite`; repository `/Users/huyaohua/huyh/work/aigrouptool`; stub OpenAI-compatible model via `kaiming/spikes/harness/pi-env.ts`; temp data/project dirs only.
- Review basis: the current uncommitted tree, not the implementation write-up. The tree changed repeatedly during the review (confirmation localized 14:38; stable digest and `'none'` guard changed 14:40–14:47; `gap-register.md` line 370 fixed 14:41; spawn test fixture fixed 14:44–14:48; pre-confirm receipt lookup added 14:47). Final hashes: `session-tools.ts` `3378218282…`, `store.ts` `ba73b751…`, `task-tools.ts` `db44981e…`, `runner.ts` `09c6cd40…`, `main.ts` `8bf10ceb…`, `test/session-spawn.test.ts` `2261535f…`, `test/session-spawn-entry.test.ts` `dc68091c…`, `gap-register.md` `08cb37b9…`.

## Verdict

**PASS** — the product behavior, focused suite, full suite, typecheck, prompt check, independent fixture and real `/v6` browser check all pass on the current tree. No blocking finding remains. Non-blocking documentation/process notes are listed below.

## Commands and observed results

| Command | Observed |
|---|---|
| `npm --prefix kaiming test -- test/session-spawn.test.ts test/session-spawn-entry.test.ts test/tool-sets.test.ts test/task-tools.test.ts test/worktree.test.ts` | **5 files / 66 tests passed** (14:50, current tree) |
| `npm --prefix kaiming test` | **77 files / 806 tests passed** (14:51, current tree) |
| `npm --prefix kaiming run typecheck` | passed (14:50) |
| `npm --prefix kaiming run check:prompts` | 15/15 passed (14:50); chief body 30,739 chars |
| `npm --prefix kaiming run build` | passed (14:25; vite 269 modules, only chunk-size warning; webapp unchanged since) |
| `node /tmp/parallel-review/independent.ts` | **9/9 independent checks passed** (14:52, including tool-level retry) |
| `cd /tmp/parallel-review/browser && npx playwright test --config pw.config.ts spawn.spec.ts` | 1/1 passed (14:50); `BROWSER_EVIDENCE {"before":1,"after":3,...}` |

The suite is 77 files / 806 tests; `test/session-spawn-entry.test.ts` is an additional test that the author’s first report omitted. The current `implementation.md` should record 77 / 806 (it previously recorded 77 / 805).

## Acceptance evidence

| Acceptance item | Evidence | Result |
|---|---|---|
| Browser chief only; no UI, MCP, `currentTaskId` non-null, source open Task, >2, duplicate/closed/not-ready/claimed rejected before confirmation | `session-tools.ts` checks `ctx.hasUI` before parsing, then role/project/`channel`/`currentTaskId`/open Task, backlog state/spec/claim/design producer, then target count/duplicates; repo tests exercise >2, MCP (`channel:'mcp'`), no UI, busy source, closed, claimed, no spec; independent fixture adds duplicate, two non-Git, busy source. All returned the expected code with `confirms === 0` for pre-dialog refusals. | PASS |
| Cancel creates no session/input/receipt; confirm creates independent chief sessions each with one `kind:user` input and no Task; current session stays no-Task; first input can create a Task without `authorizationRef` | Repo test “cancels without creating a session, input or receipt”; independent fixture queried `request_receipts WHERE method='session.spawn'` → 0 after cancel. Confirm test verifies each new session role=chief, `currentTaskId=null`, exactly one input kind user with `sourceKey spawn:q-1`; source has no input. Authorization test creates a real Task from the spawned input without `authorizationRef` and succeeds. | PASS |
| Retry after a committed batch returns the existing sessions without a second confirmation; stable across a new confirmation interaction | `session-tools.ts` computes `spawnBatchDigest` and looks up the receipt **before** `checkTargets` and before `ctx.ui.confirm`. The new repo test “returns the existing batch on a retry without a second confirmation” observes `confirms=1`, `created:false`, `replayed:true`, 2 sessions, no source input. The store test additionally calls with a new `confirmationInteractionId` (`q-2`) and changed instruction and gets `created:false` with the same sessions. Our independent tool-level check called with `q-1` then `q-2` and changed goal/scope text: only one dialog, replayed; a different `inputId` asked again and created a new batch. | PASS |
| Precheck/recheck race: Task created while confirmation is open causes refusal and no new rows | Repo test creates a Task owned by the source inside the confirm callback → `WORKSPACE_BUSY`, sessions stay 1. Independent fixture has another chief claim `B-1` inside the callback → `TASK_BUSY`, sessions stay 2, no inputs, no extra Task. | PASS |
| Atomic rollback: failure at a later write leaves no session/input/batch receipt; replay same params returns same batch; no duplicate | Repo test throws on the **second target’s** input write (`clock` call 5) and asserts no session/input/batch rows. Independent fixture reproduced the same at the second input: sessions 1, inputs 0, batch receipt absent, Tasks 0. Same-launch replay returned the existing batch; a new confirmation interaction with different instruction also replayed; a different backlog set is a different request and the store's fixed-key conflict path returned `REQUEST_CONFLICT` without extra rows. | PASS |
| Task list returns only open Tasks of current project, no reports/revision, specialist denied | Independent fixture created an open Task, a cancelled Task and a Task in another project: list returned only the open current-project Task, no `revision`/`result`; specialist `task(op=list)` returned `INVALID_ARGUMENT`. Repo test also verifies `chiefTitle`. Code map excludes report bodies. | PASS |
| Worktree: 2 targets/non-Git rejected before dialog; one non-Git target allowed; first/later allocation; no auto-merge promise | Independent fixture: non-Git two targets → `WORKSPACE_UNSUPPORTED`, `confirms=0`; one target → success, `confirms=1`. `test/worktree.test.ts` “allocates one in-place Task and a second Task to a worktree” passed. Confirm text contains `不自动合流` / `branch_kept`; first-input instruction says no automatic merge. | PASS |
| Side rail: actual `/v6` or server SSE session invalidate after commit, plus worker wake | Real `/v6` browser run (below) observed rail 1 → 3 session rows with no reload and both new session titles; server entry test observed `"entity":"session"` on the chief’s SSE stream. Both spawned inputs reached `completed` in the browser run. `main.ts` calls `hub.publish({type:'invalidate',entity:'session'})` and `notifyWorker()` only after `spawnChiefSessions` returns; the pre-confirm retry path also calls `onSpawned` for the existing sessions. | PASS (worker wake is code-observed; the idle tick also exists, so this run does not isolate notify from the 250 ms fallback) |
| Docs/prompt reflect behavior; prompt check | `check:prompts` 15/15; C-07/AC-67/v15 present; old “parallel Task worktree not in this version” claims removed. `gap-register.md:370` was corrected to `branch_kept` + reserved branch/manual merge during the review (14:41). | PASS |

## Real `/v6` browser evidence (not a fake UI)

Temporary fixture: `/tmp/parallel-review/browser/spawn.spec.ts`, temp workbench data dir and project under `mkdtemp`, stub model. No production data touched. The project was a real Git repo with a commit; backlog contained open `B-1`/`B-2` with spec refs.

Exact steps observed (current tree, 14:50):

1. Started `startHarness` with a scripted model whose first reply calls `session(op=spawn)` for `B-1` and `B-2`.
2. Opened `${baseUrl}/v6` with the seeded project/session pinned in `sessionStorage`, logged in through the real login screen, waited for `[data-testid="v6-chat"]`, composer enabled. Rail `[data-testid="session-row"]` count = 1.
3. Typed `挑两个就绪待办，我确认后并行开跑。` into `[data-testid="composer"]` and pressed Enter.
4. `[data-testid="question-panel"]` appeared with both backlog ids, goals, estimated write surfaces, the default-workspace sentence and `不自动合流`; clicked the confirm button.
5. **No `page.reload()` after submit.** The rail grew from 1 to 3 `[data-testid="session-row"]` rows and contained `并行 · B-1 实施 B-1` and `并行 · B-2 实施 B-2`.
6. A second SQLite reader on the live server DB saw 2 new sessions, each role=chief, `currentTaskId=null`, exactly one input `kind='user'` with `sourceKey` starting `spawn:`; the source session still `currentTaskId=null`; `listTasks(project)` = 0. Both new inputs reached `completed`, proving the worker executed them (not only rendered them).
7. Screenshots written by the run: `/tmp/parallel-review/browser/test-results/spawn-confirming-a-two-tar-e1320-ions-in-the-rail-without-F5/before-confirm.png` and `after-confirm.png`.

This run used two targets on a Git project and was re-run after the Chinese localization and the pre-confirm receipt lookup. The author’s `implementation.md` line 75 says only a single-target non-Git browser path was checked; that statement is stale relative to this independent run.

## Negative controls

1. **Mutation: remove the Git preflight.** Copied `kaiming` to `/tmp/parallel-review/mutation/kaiming`, symlinked `node_modules` (repo source untouched), changed the guard to `if (false && (targets.length >= 2 || …))`, then ran `npx vitest run test/session-spawn.test.ts` from that copy. Observed: 1 failed / 9 passed; the non-Git two-target test expected `WORKSPACE_UNSUPPORTED` but received `undefined` (dialog shown and spawn proceeded). The guard is unchanged in the final source, so this control still applies. This proves the Git preflight is load-bearing.
2. **Mutation: remove the MCP/`channel` guard.** In the same temp copy, removed the `session.channel !== null` block and re-ran the same file. Observed: 1 failed / 9 passed; the MCP test expected `FORBIDDEN` but received `INVALID_ARGUMENT` (the dialog was shown and the store caught it later). This proves the pre-dialog channel refusal.
3. **Expected-refusal inputs in the independent fixture** (not merely “all green”): duplicate `B-1` and closed `B-3` each returned `INVALID_ARGUMENT` with zero dialogs and zero rows; two targets on non-Git returned `WORKSPACE_UNSUPPORTED` with zero dialogs; a busy source returned `WORKSPACE_BUSY` with zero dialogs; cancel returned `CANCELLED` with no session/input/batch receipt.
4. **Atomic self-test:** injected a throw exactly on the second target’s input write; observed zero session/input/batch rows afterwards, then replay produced exactly one batch.
5. **Retry self-test (new):** first tool call commits `B-1`; second call with the same input/backlog set, a new confirmation interaction id and changed display text returns `created:false`, `replayed:true`, keeps one dialog and two sessions; a call with a different `inputId` asks again and creates a new batch.

## Findings

### Blocking

- None. The product code and the current focused/full suites pass.

### Resolved during review

- **`gap-register.md:370` stale `COMPLETION_INCOMPLETE` wording** was fixed at 14:41 to `branch_kept` + reserved branch/manual merge.
- **Transient red test fixture.** At 14:43 the newly added design-producer case created `t-design` for chief `c-2` while `c-2` already owned `t-claimed`, so the focused suite failed with `WORKSPACE_BUSY`. The final file uses a fresh `c-3`, binds `B-5` with `- Task: t-design`, and the focused suite passes 66/66.
- **Pre-confirm retry.** The tool now looks up the committed batch receipt before `checkTargets` and before the confirmation dialog, so a retry after a committed batch does not ask the user again. The new repo test and the independent tool-level check both confirm this.

### Non-blocking

- **Actual digest scope is wider than “sourceInputId + sorted backlogIds”.** `spawnBatchDigest` currently hashes `projectId + sourceSessionId + sourceInputId + sorted backlogIds`. This is stricter than the message’s description and still stable across a new confirmation interaction. The behavior is correct; update the description if the narrower wording matters.
- **The pre-confirm replay path intentionally skips `checkTargets`.** It returns the existing batch even if the source later acquired a Task or the backlog items were claimed/closed. This is correct for a committed retry and is scoped by the request key (project/session/input/backlog set), not by the current source state. `ctx.hasUI` is still checked before the lookup.
- **Idempotency identity ignores goal/title/scope display text.** Same backlog set + same source input is treated as one launch even if the goal/title/instruction changes; the new tool-level retry test explicitly asserts this. No duplicate rows. Confirm this matches the decision owner’s meaning of “different payload” if literal field-level comparison is required.
- `docs/productnew/modules/chief-conversation.md:79` says the pre-confirmation check includes “Git HEAD” without qualification. The code only checks Git when there are ≥2 targets or an open write Task; a single target on a non-Git project is intentionally allowed and was tested. Qualify that sentence to match `agents-and-tools.md`.
- `session-spawn-entry.test.ts` is untracked (`??`) together with `session-tools.ts` and `session-spawn.test.ts`. If the final commit is assembled from `git diff`, these files could be omitted. This is a delivery/process gap, not a runtime failure.
- A store-level dedupe that lands after the tool’s pre-confirm lookup (a narrow race) still returns the old “Spawned N independent chief session(s)…” text with `created:false`. The pre-confirm replay path has the clearer “already committed” text; the race text is slightly misleading.
- The first spawned input and tool result strings remain English while the v6 UI and the confirmation card are Chinese. The confirmation card was localized during this review; the fixed first-input template is still English. No acceptance criterion requires localization; note it if user-facing consistency matters.
- `main.ts` calls `worker.notify()` after commit, but the worker also has a 250 ms idle tick. The browser run shows the new inputs execute promptly; it does not isolate the notify path from the fallback without modifying source.

## Unrun scope

- **No real model/provider run.** The stub model proves host plumbing, authorization and UI interaction, not whether a real chief chooses good parallel targets or writes a good first-input-driven Task. The prompt is checked lexically only.
- **No real two-session Task creation/advancement in the browser.** The test proves the spawned input is a valid Task authorization and can create a Task; it does not drive both new sessions through Plan/implementation/review/settle with a real model.
- **No real two-branch merge/ff-only/`branch_kept` execution.** Existing `test/worktree.test.ts` covers allocation and branch keeping; no live two-session delivery was run.
- **No real MCP transport run.** MCP refusal is tested by seeding `channel='mcp'`.
- **No cancel/no-UI browser interaction run.** Those are covered at the tool/store level; the browser run covered confirm/success only.
- **No repo Playwright suite or webapp unit suite run.** Only the single custom `/v6` spec above; webapp code was not changed.
- **No prompt-restart validation with a real model.** `check:prompts` passed; the live chief used the stub, so v15 model behavior was not observed.

## Repo state

No source, docs, tests or git state were edited by this review. The only file written inside the repository is this `test.md`. Temporary fixtures live under `/tmp/parallel-review/` (`independent.ts`, `browser/`, `mutation/`).

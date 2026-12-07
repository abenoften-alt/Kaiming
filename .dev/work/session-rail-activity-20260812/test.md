# Session-rail activity refresh — independent verification (re-test, 2026-12-08)

Scope: the uncommitted change in `/Users/huyaohua/huyh/work/aigrouptool` **as it stands after the
claim-frame addition**. No source or test file was edited by this task; the worktree still carries
exactly the 8 modified files (`runtime-contract.md`, `validation.md`, 3 under `kaiming/src`, 3 under
`kaiming/test`) plus this report folder and the untracked
`kaiming/browser/v6-rail-activity.spec.ts` (`git status` re-checked after this correction;
`validation.md` gained its entry from the owning agent after the earlier test run, not from this task).

Superseded content: the earlier version of this file verified only submit / stop / terminal. This
run adds the `onInputClaimed` frame, the retargeted spawn test and the browser acceptance spec.

## Production change

`git diff -- kaiming/src/... docs/...`

| Location | Added | Visible transition |
| --- | --- | --- |
| `write-methods.ts:187` (`session.input.submit`) | `options.invalidate?.(sessionId, 'session', sessionId)` after the `input` invalidation | idle → queued |
| `write-methods.ts:1069` (`stopResult`, one choke point for all three stop branches) | `invalidate?.(sessionId, 'session', sessionId)` after the `input` invalidation | queued/processing → idle or stopping |
| `runner.ts:162` (option) + `runner.ts:581` (call site) | `onInputClaimed?.(sessionId, input.inputId)` after a successful claim, i.e. after the `controlled` early return and before the pre-recorded-stop check | queued → processing |
| `main.ts:310` (`publishInputSettled`, called from `handleOutcome` at `main.ts:339`) | `hub.publish(sessionId, { type: 'invalidate', entity: 'session', id: sessionId })` after the terminal `input` frame | processing → idle |
| `main.ts:410-412` | `onInputClaimed: (sessionId) => hub.publish(sessionId, { type: 'invalidate', entity: 'session', id: sessionId })` | the claim frame above |
| `docs/technicalnew/runtime-contract.md:104` | one paragraph naming all four publish points — 接纳输入、认领（queued→processing）、停止请求、输入终态 — plus the reason (活跃分组或 wait/run 图标) | — |

Payload the frames refresh: `read-methods.ts:394` `activityOfCounts` (processing > stopping >
queued > idle), `queuedInputs: row.queued`, order by `lastActivityAt` (`read-methods.ts:425`), rows
filtered to `roleId === 'chief'` (`read-methods.ts:380`).

Client chain (unchanged, still live):
`webapp/src/v6/data/useSession.ts:223` (`entity === 'session'` → `onSessionsChanged`) →
`webapp/src/v6/App.tsx:122` (`workspace.refreshSessions()`) → `useWorkspace.ts:328` (guarded by
`refreshSeq`, so an older response cannot overwrite a newer one).

## Commands and exact results

```
cd kaiming && npx vitest run test/server-write.test.ts test/workbench-entry.test.ts test/session-spawn-entry.test.ts
```
- `Test Files 3 passed (3)`, `Tests 39 passed (39)`, 4.48s.
- Re-run 3× for stability: `39 passed (39)` each time → 4/4 runs green.

```
cd kaiming && npx playwright test browser/v6-rail-activity.spec.ts
```
- `✓ 1 [chromium] › browser/v6-rail-activity.spec.ts:12:1 › the V6 rail moves a session into
  running and back without a reload (6.6s)`, `1 passed (9.3s)`.
- Re-ran once: `1 passed (8.9s)`. Retries are disabled in `playwright.config.ts`, so both runs are
  real first-attempt passes.

Log noise only: `ExperimentalWarning: SQLite`, `NO_COLOR` ignored under `FORCE_COLOR`, and
`left non-empty orphan directory ~/.kaiming-worktrees/...` from the worktree fixtures.

## Browser path exercised

- `startHarness({ model: [slowReply] })` boots the real `startWorkbench` in-process with a temp data
  dir; the spec opens **`${harness.baseUrl}/v6?project=<projectId>`** (`/` serves the V6 workspace,
  `staticDir` default `web-static`), logs in through the UI, and seeds `sessionStorage`
  `kaiming.projectPath` / `kaiming.sessionId` plus `localStorage` `kaiming.locale=zh-CN`.
- Rail: `[data-testid="v6-rail"]` (`ProjectRail.tsx:76`), groups `运行中 · N` / `其他会话 · N`
  (`shell.ts:133`), membership by `isRunning()` = `processing | stopping | queued | <open task>`.
- Asserted sequence, in one document (no reload, no `goto` after submit): initial `运行中 · 0` +
  `其他会话 · 1`; type + Enter in `[data-testid="composer"]`; `运行中 · 1` within 5s and
  `其他会话 · 1` hidden; then `运行中 · 0` + `其他会话 · 1` within 20s.
- The run is a real one: `slowReply` (`slow_text`, 120 chunks × 50 ms ≈ 6 s), so the "running"
  window is long enough for the assertions to be meaningful rather than a coincidence.

## Are the assertions meaningful?

### Vitest (SSE/RPC boundary)

`server-write.test.ts:186` (submit publishes a `session` invalidation for `s-chief`) and
`:344-355` (queued stop adds **exactly** `sessionsBeforeStop + 1`) — unchanged from the previous
round, and already proven load-bearing by reverting `write-methods.ts` to HEAD, where they failed
(`deep equally contain`; `expected +0 to be 1`).

`workbench-entry.test.ts:110-123` now requires `>= 3` frames matching `"entity"\s*:\s*"session"`.

`session-spawn-entry.test.ts:157-167` now resolves the spawned id and requires a frame containing both
`"entity":"session"` and `"id":"<spawned>"`.

### Negative controls (throwaway copies in `/tmp`, worktree untouched)

Fresh copies of `kaiming/{src,browser,spikes,test,package.json,tsconfig.json,playwright.config.ts,
vitest.config.ts}` with `node_modules`, `web-static` and `docs` **symlinked** (no hardlinks into the
worktree); only the file under test was mutated inside the copy. Copies deleted afterwards.

1. **`main.ts` claim publish removed** (everything else intact):
   - `workbench-entry.test.ts:123` → `AssertionError: expected 2 to be greater than or equal to 3`.
     So the frame count is exactly accept + terminal = 2 without the claim, 3 with it: the `>= 3`
     assertion really is pinned to `onInputClaimed`, not to a duplicate of another publish.
   - `browser/v6-rail-activity.spec.ts` → **still passed** (6.9 s). Reason: `isRunning()` counts
     `queued` as running, so the accept invalidation alone puts the row in `运行中 · 1`; the claim
     frame's only rail-visible effect is the row glyph (`StateGlyph` run vs wait,
     `Icon.tsx:117`, `aria-hidden`, no testid), which the spec does not assert. **The browser test
     covers accept + terminal, not claim.**
2. **`main.ts` spawn publish removed** (`hub.publish(chiefSessionId, …, id: spawned.sessionId)`):
   `session-spawn-entry.test.ts:165` → `expected false to be true`. Without the id pinning the loose
   `frame.includes('"entity":"session"')` check would have been satisfied by the chief's own submit
   frame; the retargeted assertion restores the test's sensitivity, which is exactly the risk the
   diff comment names.

Existing coverage that the new frames did not disturb: `server-write.test.ts` `toContainEqual`
assertions plus `backlog-rpc.test.ts:122` (`some(...) === false`) — no test pins an exact sequence
that a third frame could break.

## Remaining coverage gaps / risks

1. **Claim frame has no browser assertion.** Proven above: removing it leaves the rail spec green.
   The `>= 3` vitest assertion is the only guard; a rail regression that affects only the wait→run
   glyph would pass both suites — even though the added contract paragraph names that glyph
   explicitly.
2. **No browser coverage of a stop.** The queued-stop transition (the `stopResult` frame) is
   verified only at the RPC/invalidation-array level; nothing drives `session.input.stop` and watches
   the row leave `运行中` in a real page. That is the transition the ticket started from.
3. **Rail refreshes only on the viewed session's stream.** `hub.publish(sessionId, …)` targets that
   session's subscribers and the client opens one stream for the selected session
   (`webapp/src/v6/data/stream.ts:152`). Group changes for a session that is not open in the tab
   still need a reload. The doc paragraph scopes the contract to "同一 Session 的会话流", so this is
   consistent, but unmitigated.
4. **Member sessions.** Every claim publishes a frame for the claimed session; rail rows are
   chief-only, so specialist claims emit frames nobody in the rail consumes. Harmless, untested,
   and it does add traffic proportional to member runs.
5. **Claim-then-immediate-stop.** `onInputClaimed` fires before the `stopRequestKey !== null` check,
   so a pre-stopped input publishes `processing` and then `idle`/`stopping` in the same claim pass.
   Correct eventually, but the rail can flash the running group for one round trip; nothing asserts
   this ordering.
6. **Refresh cost.** A single polite turn now triggers three `session.list` reads (accept, claim,
   terminal) plus the per-event ones. `refreshSeq` prevents stale overwrites, and frames are
   ordered on one connection, so no "stuck in running" race was observed — but it is three reads,
   not one.
7. **Timing bounds.** Tightest is the 5 s window for `运行中 · 1` after Enter (the vitest side allows
   10 s). Two green runs are not a soak; a loaded CI machine is the plausible flake source.

## Verdict

Both required commands pass (39/39 vitest, 1/1 Playwright, repeated). The `>= 3` and exact `+1`
vitest assertions are proven load-bearing against the current sources; the spawn id pinning is
proven load-bearing. The browser spec proves the end-to-end "no reload" behaviour for accept and
terminal only — the claim frame and the stop transition remain uncovered in the browser.

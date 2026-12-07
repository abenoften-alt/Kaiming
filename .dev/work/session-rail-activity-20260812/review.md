# Review — v6 session rail refreshes when input activity changes (round 2)

- Work package: `.dev/work/session-rail-activity-20260812` (`plan.md`)
- Date: 2026-12-08
- Reviewer: independent Review. The development chat was not read; the plan, the working-tree diff and
  the implementation the patch touches were.
- Change under review: uncommitted diff, 8 files, +57/−2 (`docs/technicalnew/runtime-contract.md`,
  `docs/technicalnew/validation.md`, `kaiming/src/runtime/runner.ts`, `kaiming/src/server/main.ts`,
  `kaiming/src/server/write-methods.ts`, `kaiming/test/server-write.test.ts`,
  `kaiming/test/session-spawn-entry.test.ts`, `kaiming/test/workbench-entry.test.ts`) plus the new
  `kaiming/browser/v6-rail-activity.spec.ts`; `validation.md` is the settlement record, this folder is
  Review/Test output.
- **Verdict: `passed`** — no blocking (P0/P1) finding. The round-1 P2 and the claim-path P3 are
  resolved and verified below; one P3 (redundant notices on the stop path) and one P3 coverage gap in
  the new browser spec remain, both non-blocking.

## 1. What the patch changes

| Site | Added line | Transition it announces |
| --- | --- | --- |
| `write-methods.ts:187` (`session.input.submit`) | `options.invalidate?.(sessionId, 'session', sessionId)` after the `input` notice | accept: a new queued row |
| `runner.ts:162` / `runner.ts:581` | `onInputClaimed` option, called right after `claimNextInput` returns `claimed` (`runner.ts:566`) | queued → processing |
| `main.ts:410-412` | `onInputClaimed` publishes `invalidate{entity:'session', id: sessionId}` on the claimed session's stream | the rail's `wait` → `run` glyph |
| `write-methods.ts:1069` (`stopResult`, shared by the processing / queued / already-settled branches) | `invalidate?.(sessionId, 'session', sessionId)` after the `input` notice | queued → stopped / processing → stopping |
| `main.ts:310` (`publishInputSettled`, from `handleOutcome` at `main.ts:339`) | `hub.publish(sessionId, { type: 'invalidate', entity: 'session', id: sessionId })` after the terminal `input` frame | processing → terminal |
| `runtime-contract.md:104` | R2 rule: accept, claim (queued→processing), stop and terminal all publish `invalidate{entity:'session'}` | contract text |

Tests: `server-write.test.ts:186` (accept) and `:344-355` (stop, before/after `+1`);
`workbench-entry.test.ts:108-123` (accept + claim + terminal = `>= 3`);
`session-spawn-entry.test.ts:157-165` (spawn notice pinned to the spawned session id);
`browser/v6-rail-activity.spec.ts` (real page: live group 0 → 1 → 0 without a reload).

## 2. Round-1 findings: resolution verified

### P2 (masked spawn-invalidation assertion) — resolved

`session-spawn-entry.test.ts:157-165` now resolves the spawned session id and requires one frame to
carry **both** `"entity":"session"` and `"id":"<spawnedSessionId>"`. I re-checked every publisher that
can reach the chief's stream: the only one that names a spawned id is
`hub.publish(chiefSessionId, { entity: 'session', id: spawned.sessionId })` (`main.ts:413-416`, fed by
`runner.ts:857-861` → `onSessionsSpawned`); the accept notice (`write-methods.ts:187`), the claim
notice (`main.ts:411`), the terminal notice (`main.ts:310`) and `onTaskChange` (`main.ts:408`) all name
the chief's own session id, and `session-tools.ts` publishes nothing. Deleting the spawn notice
therefore leaves no frame with that pair, so the assertion fails. The developer's negative control
reports the same; the static reading above confirms no incidental source. Review did not re-run it.

### P3 (claim transition unannounced) — resolved

`runner.ts:581` fires after the store's claim transaction, so `session.list`'s
`activity: activityOfCounts(...)` is already `processing` when it runs; `main.ts:410-412` publishes on
the claimed session's own stream with that session's id, which is the channel `hub.publish` routes on
(`hub.ts:93-106`) and the one the rail's tab subscribes to. The hook is optional, so the write-surface
harness's runner (no `onInputClaimed`) is unaffected, and it is invoked only from the single claim site
in `src` (`runner.ts:566`), so it cannot double-publish. It also fires for the stop-before-delivery
claim, where the honest sequence is processing → stopped; both notices are real state changes.

`workbench-entry.test.ts:118-123` now requires three session notices, and in that run the only sources
are accept, claim and terminal (the stub reply creates no Task, so `onTaskChange`/`onSessionsSpawned`
never fire, and no stop happens). Removing any one of the three drops the count to 2 and fails the
gate. Note the claim and the terminal share that one count gate: each removal is caught, but the test
does not attribute a given frame to a given transition (see the browser-spec note below for the
remaining consequence).

`runtime-contract.md:104` now names 认领（queued→processing） and the wait/run site, matching
`ProjectRail.tsx:158-160` (`queued` → dashed `wait` glyph, `processing` → `run` ring).

## 3. Remaining findings

### P3 — A live stop still publishes two session notices, and an idempotent stop publishes one

Unchanged from round 1. A `processing` stop (`write-methods.ts:223-233`) settles the run inside the
await, so `publishInputSettled` (`main.ts:310`) and then `stopResult` (`write-methods.ts:1069`) both
publish; the already-settled branch (`write-methods.ts:245-246`) also publishes although nothing
changed. Each notice is an idempotent `session.list` read, so the cost is one extra query, not a wrong
row. If the duplicate should go away, gate the stop notice on a state change
(`stopRequested === false` and an already-terminal row skips it); otherwise a comment recording that
the double notice is expected would keep the next reader from "fixing" it.

### P3 — The browser spec pins the group move, not the claim's glyph

`v6-rail-activity.spec.ts:27-40` asserts the `运行中 · n` / `其他会话 · n` group counts. `queued` is
already in the live group (`ProjectRail.tsx:28`, `152-153`), so the spec would still pass with
`onInputClaimed` removed: the wait→run glyph change — the reason the claim notice exists — has no UI
assertion, and the row exposes no state marker to assert it (`ProjectRail.tsx:211-212` renders only a
`data-testid="session-row"` button and an aria-hidden `StateGlyph`). The claim emission is still pinned
at the frame level by the `>= 3` gate, so this is a coverage/comment nit; the spec's comment
("accept/claim invalidations must move the row into the live group") describes the accept, not the
claim. If a UI-level pin is wanted, expose the glyph kind on the row (e.g. `data-state={glyphFor(row)}`)
and assert `wait` then `run` in the spec.

## 4. Acceptance: every emission is required

| Emission removed | Test that must fail | Reading of the code |
| --- | --- | --- |
| `write-methods.ts:187` (accept) | `server-write.test.ts:186` | Fails: the only session notice for `s-chief` in that harness can be this one (no `onInputClaimed` wired in the harness, no task, no `publishInputSettled`). |
| `runner.ts:581` / `main.ts:410` (claim) | `workbench-entry.test.ts:123` | Fails: count stays at 2 (accept + terminal) — the stub run creates no Task, so nothing else publishes. |
| `write-methods.ts:1069` (stop) | `server-write.test.ts:344-355` | Fails: true before/after `+1`; `in-4` has no `taskId`, and the input stays `queued` (no model: `runner.runNext` returns `blocked_config` at `runner.ts:519-525` before the claim), so no other notice can appear. |
| `main.ts:310` (terminal) | `workbench-entry.test.ts:123` | Fails: count stays at 2 (accept + claim); the terminal is the third notice and arrives after the run, i.e. after the `message_end` gate. |
| `main.ts:415` (spawn) | `session-spawn-entry.test.ts:161-165` | Fails: no other publisher names the spawned id (see §2). |

The stop assertion is an exact `baseline + 1`, not containment, and is deterministic. The
`>= 3` gate is order-safe: accept and claim are published before delivery, so the third notice can
only be the terminal one; the 10 s budget after `message_end` is ample for a stub reply.

## 5. Side effects checked

- **Task invalidations / member sessions**: untouched. The new notice carries `entity:'session'`, so
  the v6 handler's `task` branch is not entered (`useSession.ts:213-221`). A member claim now publishes
  on the member's stream; `session.list` filters members out (`read-methods.ts:378-381`), so a client
  holding that stream only performs one extra project-list read.
- **Ordering**: accept → claim → terminal, all synchronously published server-side in that order; both
  clients dispatch on `entity` independently, so nothing depends on arrival order.
- **No refresh loop**: `session.list` is `write:false` (`read-methods.ts:359-362`) and publishes
  nothing; the only new edge is one more read per run start.
- **Stream mechanics**: the notices carry no `epoch`, so epoch adoption and resync are unaffected.
- **Existing real-workbench tests re-checked for masking**: only `session-spawn-entry.test.ts` and
  `workbench-entry.test.ts` read frames from the real server; the former is now id-scoped, and no other
  test asserts a session frame without an id (`grep` for `"entity":"session"` and `invalidations`).
- **Rail re-read hazards**: unchanged; the changed session is the newest `MAX(i.updatedAt)` row
  (`store.ts:2436`), so a refresh keeps the open session in the page.

## 6. Contract wording

`runtime-contract.md:104` now states the four transitions and mentions both effects the rail shows
(active group and the wait/run glyph). It matches the code: the notices are published on the affected
session's stream (`hub.ts:93-106`) and the client re-reads the list on that entity
(`useSession.ts:222-224` → `App.tsx:122` → `refreshSessions`). This is the only contract sentence that
needed the rule; `messaging-and-collaboration.md:146` already declares `entity:'session'` as a query
trigger and does not enumerate per-event sites.

## 7. Untested boundaries

1. The claim notice's user-visible effect (wait → run glyph) has no UI assertion; only the frame count
   covers it (§3, P3).
2. The `processing` branch of `session.input.stop` (`write-methods.ts:223-233`) is still not covered by
   a dedicated assertion; only the shared `stopResult` is, through the queued path.
3. The three `main.ts` notices and the runner hook are pinned end-to-end only by the real-workbench
   tests; the write-surface harness wires neither `onInputClaimed` nor `publishInputSettled`, so their
   placement has no unit-level pin.
4. The browser spec needs a built shell (`npm --prefix kaiming run build`) before
   `npx playwright test browser/v6-rail-activity.spec.ts`; the developer reports 1/1 passing, Review
   did not run it.
5. `session.recovery.resolve` still publishes only an `input` notice; it cannot change `activity`
   (interrupted is neither processing nor queued), so it is out of scope rather than a gap.

## 8. Process notes

- `plan.md` was updated for this round (scope now includes `runner.ts`, the spawn test and the browser
  spec; acceptance names four emissions; verification commands include the build plus Playwright).
- **`test.md` is current (re-test, 2026-12-08)**: it documents the claim hook (`runner.ts:162/581`,
  `main.ts:410-412`), the spawned-id pin, the browser spec, `39/39` Vitest over three files and two
  first-attempt Playwright passes, and its negative controls agree with the code reading in §2/§4
  (claim removed → `workbench-entry.test.ts:123` "expected 2 to be greater than or equal to 3"; spawn
  notice removed → `session-spawn-entry.test.ts:165` false; claim removed leaves the browser spec
  green, which is the §3 P3). The earlier "a fresh Test record is still owed" note no longer applies.
- `docs/technicalnew/validation.md` now carries the 2026-12-08 entry for this change (implementation,
  focused evidence, negative controls, both non-blocking gaps, "Review 两轮 passed"), so the earlier
  "still settlement output" note is satisfied; nothing in this review contradicts it.
- `AGENTS.md` treats an RPC/stream-surface change as sensitive; `plan.md` records the user's direct
  request and approval on 2026-12-08.
- Review did not run tests, typecheck, build or a browser path.

## Verdict

`passed`. All four activity transitions now publish `invalidate{entity:'session'}` on the affected
session's stream with the right id, each emission is required by a test that fails without it, the
round-1 masked assertion is pinned to the spawned id, the client already consumes the notice, and the
contract states the rule. The remaining P3s (redundant notices on the stop path, no glyph-level
assertion in the browser spec) do not block acceptance.

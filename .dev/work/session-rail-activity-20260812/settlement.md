# Settlement

## Delivered

- V6 session rail refreshes on the server's existing activity transitions instead of waiting for a
  page reload:
  - input accepted (`idle → queued`)
  - input claimed (`queued → processing`, wait glyph → run glyph)
  - stop requested (`queued/processing → stopping/idle`)
  - terminal input (`processing → completed/failed/stopped/interrupted`)
- Server:
  - `session.input.submit` publishes `invalidate{entity:'session'}` after the input notice.
  - `InputRunner.onInputClaimed` fires after `claimNextInput`; `main.ts` publishes the session notice.
  - `stopResult` publishes the session notice after the input notice.
  - `publishInputSettled` publishes the session notice after the terminal input frame.
- Client: no heuristic or polling added; the existing `useSession` → `App.tsx` →
  `workspace.refreshSessions()` chain consumes the notices.
- Tests:
  - `server-write.test.ts` pins accept and queued-stop invalidation counts.
  - `workbench-entry.test.ts` requires accept + claim + terminal notices.
  - `session-spawn-entry.test.ts` pins the spawn notice to the spawned session id so the new
    submit notice cannot mask a removed spawn notice.
  - `browser/v6-rail-activity.spec.ts` proves the rail moves `运行中 · 0` → `运行中 · 1` →
    `运行中 · 0` without a reload in real Chromium.
- Docs: `docs/technicalnew/runtime-contract.md` R2 records the four activity transitions; this
  validation record carries the evidence.

## Contract notes

- Notices are published on the affected session's stream. The rail only refreshes the session the
  tab currently subscribes to; a different session changing on its own still needs a reload until a
  project-wide subscription exists.
- A live stop can publish two session notices (`stopResult` and terminal) and an already-settled
  stop publishes one; the client re-read is idempotent.
- Member sessions also publish claim/terminal notices; the rail is chief-only, so those are inert
  for the rail. `session.recovery.resolve` still publishes only an `input` notice and is out of
  scope because it cannot change `activity`.
- The claim's user-visible effect is the wait→run glyph. It is pinned at the frame level; the
  browser spec intentionally asserts the live-group counts, which `queued` already satisfies.

## Verification

- `cd kaiming && npx vitest run test/server-write.test.ts test/workbench-entry.test.ts test/session-spawn-entry.test.ts`
  → 3 files / 39 tests passed; repeated 4 times, all green.
- `npm --prefix kaiming run build` → passed (Vite chunk-size warning only).
- `cd kaiming && npx playwright test browser/v6-rail-activity.spec.ts`
  → 1/1 passed (6.7s), real Chromium, no reload.
- `cd kaiming && npx tsc --noEmit` → 12 pre-existing diagnostics in
  `test/web-i18n-keys.test.ts` and `webapp/src/v6/i18n/catalog.ts`; no diagnostic in a changed
  source/test file.
- Negative controls:
  - remove submit notice → `server-write` accept assertion fails;
  - remove stop notice → queued-stop `+1` assertion fails;
  - remove claim publish → `workbench-entry` count drops from 3 to 2;
  - remove terminal publish → `workbench-entry` count drops from 3 to 2;
  - remove spawn publish → name-pinned spawn assertion fails.
- Independent Review: **passed**, round 2 (`.dev/work/session-rail-activity-20260812/review.md`).
- Independent Test: **passed** (`.dev/work/session-rail-activity-20260812/test.md`).

## Remaining risks

- Rail refresh remains scoped to the viewed session's stream.
- The claim frame's wait→run glyph has no browser-level assertion (frame count covers it).
- The `processing` branch of `session.input.stop` has no dedicated assertion; the shared
  `stopResult` is covered through the queued path.
- No full suite or cross-platform browser run (focused profile).
- The browser spec needs a built `web-static`; the workbench service must be restarted to pick up
  the server change.

## Completion gate

Passed: Plan approved by the user's direct request; implementation matches the Plan; no blocking
Review finding; focused Test executed with negative controls; affected runtime/validation docs
updated; settlement committed.

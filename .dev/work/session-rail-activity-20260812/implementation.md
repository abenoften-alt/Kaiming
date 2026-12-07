# Implementation

## Server

- `kaiming/src/server/write-methods.ts`
  - `session.input.submit`: after the existing `input` invalidation, publish
    `invalidate{entity:'session'}` for the submitting session.
  - `stopResult`: after the existing `input` invalidation, publish the same session
    invalidation. This is the single choke point for processing, queued and already-settled stops.
- `kaiming/src/runtime/runner.ts`
  - New optional `onInputClaimed(sessionId, inputId)` callback, called immediately after
    `claimNextInput` succeeds (queued → processing).
- `kaiming/src/server/main.ts`
  - Wire `onInputClaimed` to publish `invalidate{entity:'session'}`.
  - `publishInputSettled`: after the terminal `input` frame, publish the session invalidation
    so the rail leaves the running group.

The v6 client already maps `invalidate{entity:'session'}` to `workspace.refreshSessions()`
(`useSession.ts` → `App.tsx`); no client heuristic or new polling was added.

## Tests

- `test/server-write.test.ts`
  - Submit publishes a session invalidation.
  - Queued stop adds exactly one session invalidation after the submit one.
- `test/workbench-entry.test.ts`
  - Real workbench + SSE: expects at least three session notices — accept, claim, terminal.
- `test/session-spawn-entry.test.ts`
  - The existing spawn-invalidation assertion now names the spawned session id; the new submit
    invalidation cannot satisfy it on its own.
- `browser/v6-rail-activity.spec.ts`
  - Real Chromium: initial `运行中 · 0` / `其他会话 · 1`, submit moves to `运行中 · 1`, terminal
    returns to `运行中 · 0` without a page reload.

## Documentation

- `docs/technicalnew/runtime-contract.md`: session-list activity changes (accept, claim, stop,
  terminal) publish `invalidate{entity:'session'}` on the same session stream.

## Notes

- `onInputClaimed` is called before compaction and delivery. If the input then fails validation
  or stops immediately, the terminal invalidation follows; the extra processing refresh is
  harmless and keeps the rail honest.
- `publishInputSettled` also runs for member sessions; their streams normally have no browser
  subscriber, so those notices are inert for the chief-only rail.

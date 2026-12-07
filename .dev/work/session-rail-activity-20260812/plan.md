# Plan: refresh the v6 session rail when input activity changes

## Problem

`session.list` carries `activity` derived from queued/processing/stopping input counts. The v6
rail only re-reads that list when the server publishes `invalidate{entity:'session'}`.

`session.input.submit` publishes only `invalidate{entity:'input'}`. Terminal input frames
(`{type:'input',status:...}`) also do not publish a session invalidation. As a result, a session
that moves idle → queued → processing, or back to idle, keeps its old rail row until the page is
reloaded.

## Scope

- `kaiming/src/runtime/runner.ts`
- `kaiming/src/server/write-methods.ts`
- `kaiming/src/server/main.ts`
- `kaiming/test/server-write.test.ts`
- `kaiming/test/workbench-entry.test.ts`
- `kaiming/test/session-spawn-entry.test.ts`
- `kaiming/browser/v6-rail-activity.spec.ts`
- `docs/technicalnew/runtime-contract.md`

## Change

1. On accepting an input, publish the existing `input` invalidation and a `session`
   invalidation for the same session.
2. When the store claims the input (`queued → processing`), publish a `session` invalidation
   through the new `onInputClaimed` runner callback.
3. On any stop result, publish a `session` invalidation after the `input` invalidation.
4. When `publishInputSettled` publishes a terminal input frame, also publish
   `invalidate{entity:'session'}` for that session.
5. The existing v6 `useSession` handler already calls `workspace.refreshSessions()` on a
   session invalidation; no client-side heuristic or new polling is added.
6. Pin the existing spawn-invalidation test to the spawned session id, so the new submit
   invalidation cannot make that assertion pass on its own.
7. Record the session-list refresh rule in the runtime contract.

## Verification profile

Verification profile: focused

## Acceptance

- Submitting an input produces a session invalidation on the submitting session's stream.
- Claiming a queued input produces a session invalidation, so the row can change from wait to run.
- Stopping a queued input produces a session invalidation.
- A terminal input produces a session invalidation in addition to the terminal input frame.
- Removing any of the four emissions makes the corresponding test fail.
- The V6 rail moves a session into running and back without a page reload.

## Verification commands

- `cd kaiming && npx vitest run test/server-write.test.ts test/workbench-entry.test.ts test/session-spawn-entry.test.ts`
- `cd kaiming && npx playwright test browser/v6-rail-activity.spec.ts` (after `npm --prefix kaiming run build`)
- `npm --prefix kaiming run check:prompts` only if prompts changed (they do not)

## Approval

User requested this fix directly on 2026-12-08. No product-visible behavior beyond the rail
correctly reflecting the server's existing `activity` fact.

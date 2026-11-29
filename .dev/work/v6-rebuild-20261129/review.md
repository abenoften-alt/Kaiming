# v6 rewrite review

Date: 2026-11-29  
Task: v6-rebuild-20261129  
Reviewer: independent, read-only; did not read the development conversation.

## Round 1

Result: **failed**.

- P0: Task ledger crashed on `scopeCheck`; client used wrong `outside` field and did not guard null.
- P1: `confirm` interactions were answered with a string; server shaped it to `false`.
- P1: Global keydown handler hijacked typing and could answer cards from other controls.
- P1: New/answered questions did not refresh in an open chat.
- P1: Ledger became a dead-end full-screen drawer on narrow viewports.
- P2: Report verdict vocabulary did not match server.
- P2: Shell polled `project.worktrees` every 7 seconds.
- P2: Cleanup dialog advertised a branch-deletion option the server cannot honor.
- P2: Project switcher went off-screen on narrow widths.
- P2: Chats longer than 100 messages had no “加载更早”.

## Rework 1

All ten items addressed.

## Round 2

Result: **failed**.

Closed and verified:

- scopeCheck crash.
- confirm response shape.
- keydown target scoping.
- live interaction refresh.
- mobile ledger default closed and closable.
- report verdict vocabulary.
- cleanup dialog contract.
- history paging.

Still open:

- Workspace page inherited the shell 7-second `refreshKey` and ran Git repeatedly.
- Project switcher used `min()` and became negative below 568px.
- Reusable stream reconnect introduced lifecycle defects: abort error surfaced, clean EOF stalled, stale prepare could cross sessions.

## Rework 2

- Workspace page no longer uses shell `refreshKey`; it loads on mount/manual reload and after cleanup.
- Project switcher uses `clamp(12px, calc(100vw - 536px), 470px)`; verified at 390px: `x=12`, `width=358`, right edge `370`.
- SessionStream has a reusable reconnect factory.

## Round 3

Result: **failed** on stream lifecycle only.

- Workspace polling: closed.
- Project switcher: closed.
- Stream lifecycle: three defects:
  1. `stop()` nulled the controller before the abort check, so AbortError surfaced.
  2. Clean EOF returned without reconnecting.
  3. A prepare resolving after stop could deliver stale session state and orphan SSE.

## Rework 3

`SessionStream` now uses `stopped` and `resyncRequested`:

- `stop()` sets `stopped` before aborting.
- Abort errors are suppressed after stop.
- Stale prepares do not deliver or connect.
- Clean EOF reconnects once.
- Explicit resync frames do not reconnect twice.

## Round 4

Result: **passed**.

- Stream lifecycle fixes verified: stopped guard, stale prepare guard, clean-EOF reconnect, no duplicate resync reconnect.
- Workspace polling closed.
- Phone-width project switcher closed: at 390px the dialog box is `x=12`, `width=358`, right edge `370`.
- Regression scan found no blocker.
- Non-blocking observation: the raw `stream.resync` substring could cause a spurious reconnect. Fixed by matching only the exact `event: resync` line; dead shell worktree state was removed.
- Final commands reran clean: typecheck/build, webapp 148/148, v6+smoke browser 13/13.

Verdict: **passed** with the above non-blocking cleanup applied.

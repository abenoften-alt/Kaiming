# Review — chat-stream-ux-20261201 (final)

- Verdict: **passed**
- Final delta: `TaskStripProps.pending` now includes `'cancel'`; `ChatScreen.tsx:359` passes `controlBusy` directly; `TaskStrip.tsx:36,77` renders 取消中 and no pause/resume for `pending === 'cancel'` or status `cancelling`, and disables the remaining control while any control is pending; the pausing/cancel-pending unit assertions were added.
- Method: static re-read of the guard/control delta and its tests; no build/test run in review. Reported: unit 161 / typecheck clean; full browser suite rerun was still in progress under Test.

## Verification of the final guard

- `pending={controlBusy}` type-checks: `controlBusy` is `'pause' | 'resume' | 'cancel' | null`, matching the widened prop.
- A local cancel now immediately shows 取消中 and removes the pause/resume button before the server status flips; an externally-cancelling Task is covered by `task.status === 'cancelling'`.
- Both remaining control buttons are gated by `disabled={pending !== null}` (pause also by `pausing`), so no second control can be issued while one is in flight. The ledger already disables its controls on `controlBusy`.
- The new `cancelPending` unit case asserts 取消中, no pause control, and no 主管正在推进 fallback; the pausing case also rejects `1 名成员运行中`. This is a real negative control for the earlier fallback bug.

## Prior findings (all verified fixed in the preceding round)

- `flowMembersOf` gives `TaskStrip`/`TaskLive`/`TaskLedger` the same latest-verdict member view; failed/blocked reviews no longer count as done.
- `currentStepIndex` uses `task.phase` first, so pending questions and rework mark the real current step.
- Pausing/cancelling/waiting labels are explicit; no pause/resume while cancelling (now also while cancel is pending).
- Reduced-motion selector matches the normal selector's specificity and is asserted in the browser test.
- `v6-phase*` / `v6-prog*` / `v6-member-*` renames remove the classic `.phases` / `.prog` / `.note` leakage.
- control/end/adopt/recover render as Task events; `task(op=get)` remains a tool activity; `end` feeds `lastTaskId`.

## Non-blocking notes (unchanged)

- `ui-design.md:226` still says the strip is limited to active/waiting/pausing/paused while a control-free 取消中 strip now renders during cancellation; align the doc or hide the strip.
- `TaskLive` uses the `dec` chip class for `pausing` while the strip/ledger use the run class; cosmetic.
- `v6-prog-n` lost the classic `flex:none; tabular-nums` without a v6 replacement; minor number alignment.
- Existing residual risks: restore precedence / 100-message snapshot window; no browser coverage for adopt/recover rows, paused/resuming, or real reload/reconnect restore.
- `AGENTS.md` remains modified alongside the task diff.

## Evidence

Current `TaskStrip.tsx:16,36,77-84`, `ChatScreen.tsx:359`, `test/v6-chat-live.test.tsx` (cancel-pending and pausing assertions), and the clean typecheck/unit result reported by the implementer. Full v6 browser suite was not re-run in review.

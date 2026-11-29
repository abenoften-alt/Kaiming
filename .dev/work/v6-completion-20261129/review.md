# v6 completion review

Date: 2026-11-30  
Task: v6-completion-20261129  
Reviewer: independent, read-only; did not read the development conversation.

## Round 1

Result: **failed** on four issues:

1. Multi-document messages only parsed the first document marker; documents 2–N rendered raw.
2. Active question card could double-fire Enter when focus was on a button.
3. Fork from chat header succeeded but did not switch to the new session.
4. Chat header used only the first user message for the title, ignoring the stored title.

## Rework 1

- Moved and rewrote document parsing into `transcript-content.ts`; every document marker is parsed.
- QuestionCard keydown ignores Enter when focus is in a button or link.
- Chat header fork now writes and selects the returned session.
- Chat header prefers the stored title; rename prefill uses it.
- Added `v6-transcript-content.test.ts`.

## Round 2

Result: **failed** on one patch-introduced issue:

- Rail session row is now a `role="button"` wrapper containing action buttons. Its Enter/Space handler prevented nested action buttons from activating, so keyboard users could not rename/fork/archive/cleanup.

## Rework 2

- Rail row keydown returns when the event target is inside `button, a`, allowing nested buttons to activate.
- Browser lifecycle test activates cleanup via keyboard focus + Enter, asserts the confirmation, then completes cleanup.

## Round 3

Result: **passed**.

- All four round-1 findings closed.
- Rail keyboard activation closed.
- Cross-boundary checks passed: recovery `taskId`, reducer consumers, props and API fields.
- No new blockers.

## Non-blocking design tradeoffs

- A mid-stream assistant partial may be briefly rebuilt when a tool-result refresh lands.
- Multi-message inputs reuse one temporary streaming slot between message boundaries.

Both self-correct on the authoritative refresh triggered by the same frames.

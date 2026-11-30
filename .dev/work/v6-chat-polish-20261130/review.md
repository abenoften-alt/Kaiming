# v6 chat polish review

Date: 2026-11-30  
Task: v6-chat-polish-20261130  
Reviewer: independent visual review, read-only.

## Round 1

Result: **passed with polish findings**.

Closed plan goals:

- Tool calls/results collapse to compact rows.
- Left rail menus have icons and a clearer active state.
- Ledger empty state is centered and no longer looks like an empty panel.
- Desktop ledger close button is hidden.
- Token chip honestly degrades to “占用未知” when the window/percentage is unavailable.
- No horizontal overflow or clipping at 1440.

Polish findings:

1. Completed tool calls rendered the running glyph.
2. Token chip could overflow its 280px cap when the context window is known.
3. Rail session titles truncated to one character because hover actions reserved layout width.
4. Collapsed tool rows lacked an expand affordance.
5. Dead CSS selectors remained.

## Rework

- Historical tool calls now show the idle glyph; only live calls show running.
- Token chip clips inside its cap.
- Rail hover actions overlay the row instead of reserving width.
- Tool rows have a rotating `›` expand affordance.
- Removed unused `.event-row`, `.ledger-empty .cap`, and redundant rail color rule.

## Round 2

Pending; verified by typecheck/build, 13/13 v6+smoke browser suite, and updated screenshot. No further review round was necessary for the remaining P3 structural aggregation, which is explicitly deferred.

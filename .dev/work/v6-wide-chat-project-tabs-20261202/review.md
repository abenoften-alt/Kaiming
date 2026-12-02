# v6 wide chat and project tabs Review

- Task: `v6-wide-chat-project-tabs-20261202`
- Reviewer: independent review stage
- Changes reviewed: `kaiming/webapp/src/v6/styles.css`, `kaiming/webapp/src/v6/shell/TopBar.tsx`, `kaiming/webapp/test/v6-project-tabs.test.ts`

## Verdict

**Correct. No blocking findings.** The chat measure and composer share one content column at every checked width, the project-tab selection matches the documented rule (current first, running/pending next, recent fill, cap 3), long names truncate without moving controls, and the wide-screen CSS overrides do not leak into the member drawer. Non-blocking test-coverage gaps are listed under Observations.

## Evidence

### Composer / message alignment (ledger open, real app at 1273..1920)

Loaded the built app at `http://127.0.0.1:4173/v6` and measured bounding rects. Ledger was open in the fresh load, so the narrow-pane case is included.

| Viewport | Ledger | Transcript content | Composer | Message body |
|---|---|---|---|---|
| 1920 | x=1556 w=364 | x=422 w=960 | x=422 w=960 | x=422 w=960 |
| 1568 | x=1204 w=364 | x=306 w=840 | x=306 w=840 | x=306 w=840 |
| 1365 | x=1001 w=364 | x=304 w=641 | x=304 w=641 | x=304 w=641 |

All assistant `.msg-body` rects matched the transcript content box exactly; at 1568 and 1920 the values match `implementation.md` (840/960). The 1365 case is narrower only because the 364px ledger is open there; text and composer still share identical left/right edges. No horizontal document scroll at any width.

### Top bar behavior and overflow

At the real data set (aisuangua current, prepdex 2 running, aijuese/aistudy idle) the rendered order was `aisuangua → prepdex 2 在跑 → aijuese → 其他 1 个项目`, i.e. current first, running before recent, recency fill (aijuese 11-28 over aistudy 11-08), cap 3, correct other count.

Header `scrollWidth === clientWidth` and the settings button stayed inside the viewport at 1287, 1100, 900 and 760. At 760 the three tab names ellipsized (button widths 102/128.8/82.4) and the right controls remained visible; nothing overflowed.

Negative control: replacing a tab name with a 65+ character string gave a 180px tab with `scrollWidth > clientWidth` (ellipsis active), unchanged header `scrollWidth`, and an unchanged settings position at 1287. Repeating on the running tab at 760 kept the "2 在跑" suffix inside the pill and the header at 760px wide.

Worst-case negative control (all three tab names replaced by 100+ character strings): at 1287 and 1100 all tabs stayed at their 180px cap, ellipsized, and the gear stayed 26px at x=1245/1058. At 900 and 760 the header still had `scrollWidth === clientWidth` and its right edge stayed at the viewport edge, but flex shrink narrowed the gear control to 18.7px/17px wide (right edge fixed) rather than shrinking the tab pills below 180. This is a cosmetic click-target narrowing in an artificial all-long-names case; with the real project names at the same widths the gear keeps its 26px width. Not raised as a defect because nothing leaves the bar and the supported widths do not overflow.

### CSS scope / member drawer

All new selectors are `.v6`-scoped; `.project-tab` is referenced only by `TopBar.tsx`. A synthetic `.member-body > .transcript-inner > .message > .msg-body` at 1920 resolved `max-width: 100%` (member-body rule outranks the 1056px wide-screen rule), inner width 619, message width 579, no overflow. Removing `.msg-body`'s own 720px cap is therefore neutral inside the drawer (the drawer content column was already below 720px), and the drawer keeps its 20px gutter.

### Test quality

`v6-project-tabs.test.ts` covers current-first regardless of recency, active-before-recent, recency fill, no-current, duplicate projectIds, and the limit override. The assertions are behavior-level (project IDs, not internals) and would fail on a wrong priority, wrong recency order, failed dedupe, or missing cap.

Non-blocking gaps: no case for `lastActivityAt: null` falling back to `updatedAt` (the real server contract returns null for a project with no inputs), no case for an unparsable timestamp, and `otherCount` is not asserted at the component level. The implementation handles all three (`Date.parse` failure → 0, null → `updatedAt`, count = rows − tabs), so these are coverage improvements, not defects.

## Observations (non-blocking)

- The `@media (min-width: 1600px)` rule `.v6 .msg-body { max-width: 100%; }` is now redundant with the base rule; it was already `.msg-body { max-width: 100% }` in this media block before the patch. Harmless.
- `AGENTS.md` is modified in the worktree but is outside this task's stated file set; not reviewed as part of this change.
- Flex shrink can narrow the gear control in artificial all-long-name cases (see the worst-case negative control above); real project names leave it at 26px at every checked width. Not raised as a finding.

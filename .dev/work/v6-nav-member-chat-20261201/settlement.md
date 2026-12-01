# v6 导航与成员会话 settlement

- Task: `v6-nav-member-chat-20261201`
- Plan: `.dev/work/v6-nav-member-chat-20261201/plan.md`
- Implementation: `.dev/work/v6-nav-member-chat-20261201/implementation.md`
- Review: `.dev/work/v6-nav-member-chat-20261201/review.md` (independent `NavMemberReview`; final `passed` after P2/P3 fixes)
- Test: `.dev/work/v6-nav-member-chat-20261201/test.md` (independent `NavMemberTest`; final `passed`)
- Completion gate: passed; delivery commit created by this settlement.

## Stable facts

- Every left-rail session row (running/other/archived/new/fork) selects the session and navigates to `/v6`; from project/files/workspace pages the click returns to chat. Current row `.ss.on` + `aria-current=true`.
- Left-rail `等你决定/对话/项目/文件` use `.ri.on` + `aria-current=page`; Git workspace footer uses `.on`; top project tab uses `.project-tab.on`, run underline and `aria-current=page`.
- Keyboard `:focus-visible` gives all rail links, session rows, project tabs and buttons a 2px run-colour outline; no pointer-only state.
- TaskLive and TaskLedger member rows are real buttons. They open `v6-member-chat`, a read-only drawer that independently subscribes to the member's `SessionStream`, renders the same `TranscriptView`, and shows `成员运行中`; no composer, send, stop or queue. Close stops the stream; project/session change closes it.
- Drawer member label/phase/expectedKind/timing are derived from live `task.members` by sessionId, so elapsed follows polling and terminal state; the click-time snapshot is fallback only.
- TaskLedger report button remains an independent hit target; it does not open the member drawer.
- Docs current: `docs/technicalnew/ui-design.md`, `docs/technicalnew/v6-rebuild.md`, `docs/technicalnew/validation.md`.

## Verification

- `npx tsc --noEmit -p webapp/tsconfig.json`: 0 errors.
- `npm --prefix webapp test -- --run`: 24 files / 161 tests passed.
- `npm --prefix webapp run build`: success (265 modules; chunk-size warning only).
- `npx playwright test browser/v6-html.spec.ts --reporter=line`: 12/12 passed.
- Independent negative controls (`NavMemberTest` temp spec, pre-P2/P3 revision; P2/P3 did not touch read-only/close surface): files/workspace session click navigates; keyboard focus ring 2px solid; member drawer has zero inputs and only close; close leaves chief transcript/ledger unchanged; report button center switches tab without opening drawer.
- Screenshots: `.dev/work/v6-nav-member-chat-20261201/navigation-active.png` (project active + focus), `member-chat.png` (member drawer with delegation, live elapsed, 成员运行中, 只读).

## Known limits

- Member drawer is observation only; it intentionally has no input path.
- 390px still only guarantees no horizontal scroll; no mobile navigation re-layout.
- Browser harness has one project, so cross-project tab switching is covered by active/focus state, not a second real project.
- Workspace footer active state and archived-row `aria-current` are implemented but not directly asserted by the final browser test; they are documented and covered by code/active styles.
- No full server suite (no server changes).
- The independent negative-control spec ran before the P2/P3 fix; final 12/12 rerun covers the final code's main paths.

# Chat 流体验修正 settlement

- Task: `chat-stream-ux-20261201`
- Plan: `.dev/work/chat-stream-ux-20261201/plan.md`
- Implementation: `.dev/work/chat-stream-ux-20261201/implementation.md`
- Review: `.dev/work/chat-stream-ux-20261201/review.md` (independent `ChatUXReview`; one `needs_fix` round with 5 blockers, fix round `passed`; final cancel-guard delta `passed`)
- Test: `.dev/work/chat-stream-ux-20261201/test.md` (independent `ChatUXTest`; `needs_fix` for cancel-in-flight, final rerun `passed`)
- Completion gate: passed; delivery commit created by this settlement.

## Stable facts

- Thinking is one line: streaming `思考中` + tail preview; finished `思考 · N 字`, default collapsed, dashed left border on expansion; old `.thinking-row` card removed.
- `v6-chief-working` stays for the whole non-idle turn: three animated dots for processing, still dots for stopping, static wait for queued; reduced-motion disables animation but keeps labels.
- `v6-task-strip` sits below the chat header for active/waiting/pausing/paused/cancelling Tasks: Task id, `flowOf` phase rail, real progress, elapsed, status, pause/resume. pausing shows 暂停中; cancelling and `controlBusy='cancel'` show 取消中 and expose no pause/resume. Terminal Tasks hide the strip.
- `v6-task-live` at transcript end shows the current step/member in active Tasks. Current step is `task.phase` (last round), not first-unfinished; pending questions no longer move the pointer. `flowOf` receives `latestVerdict`; failed review/test is block, not done.
- Terminal TaskLive (`v6-task-ended`) shows completed/cancelled/failed, elapsed, final review/test verdict, settlement/report counts, last step members and `右侧账本保留为记录`. The right ledger stays on the final Task, with goal clamped to 2 lines, elapsed, terminal note and no pause/cancel.
- Finished Task detail is retained after `session.get.currentTaskId` clears (`taskDetailRef`); reload recovers the last real Task id from history (`lastTaskId`) and calls `task.get`.
- Composer is enabled only after the SSE reader is open (`streamReady`), so a first-turn Task invalidate cannot be lost before subscription.
- Task-specific `control/end/adopt/recover/continue` tool calls render as Task business events; `get` remains a query. The transcript rhythm is fixed at 10px outer / 8px assistant-inner gaps; tool/Task rows are quiet one-liners with run tint only while running.
- v6 Task strip/member classes are unique (`v6-phase*`, `v6-prog*`, `v6-member-*`), so classic `.phases/.prog/.note` no longer leak into v6.
- Docs current: `docs/technicalnew/ui-design.md`, `docs/technicalnew/v6-rebuild.md`, `docs/technicalnew/validation.md`.

## Verification

- `npx tsc --noEmit -p webapp/tsconfig.json` → 0 diagnostics.
- `npm --prefix webapp test -- --run` → 24 files / 161 tests passed.
- `npm --prefix webapp run build` → success (264 modules; only chunk-size warning).
- `npx playwright test browser/v6-html.spec.ts --reporter=line` → 11/11 passed.
- Negative controls: idle WorkingLine absent; terminal TaskStrip absent; historical failed review/test + final passed renders passed; failed review member renders block; pending question keeps review current, not develop; pausing/cancelling labels and missing pause control while cancelling; `controlBusy='cancel'` hides pause/resume; `task(op=get)` is not a Task event and `lastTaskId` is null; `Task 结束`/`Task 控制` are Task events.
- Screenshots: `.dev/work/chat-stream-ux-20261201/chat-live.png` (active 1440), `chat-terminal.png` (terminal 1280), `chat-live-390.png` (390 overflow only), `live-compact-thinking.webp` (real prepdex compact thinking + terminal ledger).

## Known limits

- v6 stays at `/v6`; no default cutover or classic retirement in this task.
- 390px only proves no horizontal scroll; the project rail is still a fixed 248px and the desktop three-column layout is compressed, not a mobile re-layout.
- Independent Test gaps: no browser-level reload-persistence test, no browser pause/resume flow, no cancelled/failed terminal variant, thinking collapsed height verified by CSS/markup rather than measured pixels, and browser automation still does not cover the backlog drawer/cleanup/project switcher/queue-stop paths.
- No full server suite (this change has no server production path); v6 still loads classic base.css, but Task components use unique class names.
- The live `prepdex` session was only read; no project data was changed.

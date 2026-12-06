# Review — V6 tail-follow across a session switch (clamp ≠ upward scroll)

Date: 2026-12-06
Base: `dc58610` + working tree (`kaiming/webapp/src/v6/chat/ChatScreen.tsx`, `docs/technicalnew/ui-design.md`,
`kaiming/browser/v6-scroll-switch.spec.ts`)
Read-only review: no product code, test or doc was modified. Only this file was written.

## Verdict: **passed**

No blocking finding. The 10-line state-machine change implements the stated contract and the
new regression predicate is discriminating. Remaining items are non-blocking gaps (documented
mechanism is wrong in one clause, a silent narrowing of an existing re-engage threshold, and two
test-robustness gaps).

## What was actually checked

### State machine (`ChatScreen.tsx:445-464`)
- Clamp detection: a browser clamp sets `scrollTop = max = scrollHeight - clientHeight`, so the
  clamped position always has `gap = 0 < 1`. `!atEnd` therefore suppresses the release for
  every clamp, not just the one in the reproduction.
- Genuine upward gesture: from the tail, any move above the end gives `gap >= 1` (a 1px wheel
  gives exactly 1), so the release branch still fires and the 1–39px contract
  (`atTail = gap < 40` for the pill) is intact.
- `atBottom` cannot diverge from `followTailRef`: it is only assigned in the same handler as
  `atTail && followTailRef.current` (line 463), and both `followTail()` (line 217) and the
  project/session reset (lines 209-215) set the ref and `atBottom` together.
- Session switch: the reset layout effect is untouched and still forces
  `followTailRef = true`, `scrollTop = scrollHeight`; the subsequent content-shrink clamp lands
  at `gap 0`, so it re-confirms (not clears) follow.
- Composer/question growth: `clientHeight` shrinks, which *raises* `max`, so it cannot clamp
  `scrollTop` downward; the ResizeObserver (`ChatScreen.tsx:241-248`) re-pins the tail while
  follow is on. Panel growth therefore never reaches the release branch at all.
- `.scroll-latest` is in-flow (`styles.css:302`, `position: sticky`), so its appearance adds
  ~36–46px to `scrollHeight`; the guard inspects position only, so this is unaffected.

### Executed (this review; not the independent Test)
- `npx playwright test browser/v6-scroll-follow.spec.ts browser/v6-scroll-switch.spec.ts`
  → 2 passed (26.5s) on the current tree, before the spec was strengthened.
- `npx playwright test browser/v6-scroll-switch.spec.ts` on the current (rAF-sampling) spec
  → 1 passed (4.8s): `frames.length > 30` and no frame with `pill > 0 || gap > 1` over the 2s window.
- The pre-fix red state was **not** re-verified by this review (a copied pre-fix bundle attempt
  stalled before completing a test in my sandbox copy). The red/green claim comes from the
  independent Test, reported separately.

## Non-blocking findings

### NB1 [P3] Comment and doc name a clamp trigger that does not exist
`ChatScreen.tsx:452-455` says the composer/question panel growing shrinks the transcript and
"the browser clamps scrollTop to the new maximum"; `ui-design.md:228` repeats it as
"容器变矮或内容变短". For a scroll container, `max = scrollHeight - clientHeight`: shrinking
`clientHeight` (panel growth) *increases* `max` and cannot clamp `scrollTop`. The observed clamp
is the content shrink of the session switch (`plan.md` trace: h 1872→431/168 with top 1377→0).
The guard is still correct because every clamp lands at `gap 0`, but the stated mechanism will
mislead the next maintainer.

Smallest correct change (comment only; code unchanged):
```
/*
 * A scroll event is not always the reader's hand. A session switch replaces the
 * transcript with shorter content, so the browser clamps scrollTop to the new
 * maximum; that clamp lands exactly at the end while lastScrollTopRef still holds
 * the previous session's tail. ...
 */
```
and drop "容器变矮或" from the doc line, keeping "内容变短时…钳制到新的最大值；落在尾部（gap < 1）的 scroll 事件不是用户上滚，不能释放跟随".

### NB2 [P3] Re-engage threshold silently narrowed from <40px to <1px
Old code re-engaged follow on any event with `atTail` (`gap < 40`), i.e. scrolling back down to
within 39px of the bottom resumed following. New code only re-engages at `atEnd` (`gap < 1`,
line 461). After a documented 1–39px light up-scroll, returning to within 1–39px of the bottom
now keeps the release and the pill, and streaming continues to drift until the pill is clicked
or a new input is submitted. This matches the documented restore paths (click/submit), so it is
probably deliberate; if the old "scroll back near the bottom resumes follow" behaviour was
wanted, it needs an explicit downward+`atTail` branch.

### NB3 [P3] New spec samples only after the panel is visible
`v6-scroll-switch.spec.ts:66-86` installs the rAF sampler after
`question-panel` is visible, i.e. after the A→B switch and its layout settle. A 1–2 frame pill
during the switch itself (the implementation notes report `pillFrames=2` on a real session even
after the fix) is outside the sampled window; the assertion at line 94 catches only pills that
survive until the panel shows (which is the original bug's behaviour, so the regression value
stands). Installing the sampler before `target.click` (line 66) closes the gap, at the cost of
sampling a few A-side frames that must themselves be at gap 0.

### NB4 [P3] `finally` can mask the original failure
`v6-scroll-switch.spec.ts:107-108`: `await stop.count()` is outside the `.catch`, so if the
page/context is already gone on a failing path the cleanup throws and hides the real assertion
error. `composer-stop` is always present when the composer is rendered, so the `count()` guard
is unnecessary:
```
await page.locator('[data-testid="composer-stop"]').click({ timeout: 5_000 }).catch(() => undefined);
```

## Residual risk (not observed)
A clamp that does not land at the end would still be read as an upward scroll. With CSS
`max = scrollHeight - clientHeight` a clamp always lands at the end; only a layout change
between the clamp and the scroll-event dispatch could produce a `gap > 0` event. No such frame
was observed; treated as theoretical.

## Acceptance matrix
| # | Requirement | Status |
|---|---|---|
| 1 | A→B long history + pending question settles at gap 0, no pill | pass (code trace + 2s rAF run) |
| 2 | Real 120px upward wheel releases and shows the pill | pass (negative control) |
| 3 | Clicking the pill returns to gap ≤ 1 and hides it | pass |
| 4 | Streaming growth still follows the tail | pass (`v6-scroll-follow.spec.ts`) |
| 5 | Session switch resets follow and the old manual position | pass (`ChatScreen.tsx:209-215`, unchanged) |

---

# Delta review — 2026-12-06 (after the follow-up edits)

Re-read the current working tree (`ChatScreen.tsx:445-466`, `ui-design.md:228`,
`v6-scroll-switch.spec.ts:62-110`). Bundle `web-static/assets/index-DMcIowzP.js` is newer than the
source (11:54:50 vs 11:52:58), so the runs below exercise the delta.

## Delta verdict: **passed** — still no blockers; NB1–NB4 are resolved

1. **`goingUp` / `goingDown` (`ChatScreen.tsx:460-464`).** The clamp suppression is unchanged:
   a clamp lowers `top` and lands at `max`, i.e. `gap = 0` ⇒ `atEnd` ⇒ follow stays on.
   The restored `goingDown && atTail` branch re-engages on a downward move into the old <40px
   near-tail window, matching the pre-fix rule for the cases that matter. A clamp can never
   satisfy `goingDown`, so the two branches cannot fight. `atBottom` still derives only from
   `atTail && followTailRef.current` in the same handler.
   Minor, non-blocking: the direction gate is `> 1px` per event, so a sub-pixel-per-event
   downward drift into the near-tail no longer re-engages (HEAD re-engaged on any `atTail`
   event). The pill remains visible, so the affordance is intact.
2. **Comment / doc (NB1).** `ChatScreen.tsx:451-459` now names the real trigger (a session
   switch installing a shorter snapshot; content shrink clamps to the new maximum) and no longer
   claims panel growth clamps. `ui-design.md:228` matches and adds the restored
   "click / downward near-tail / submit" restore paths.
3. **Spec (NB3/NB4).** The rAF sampler is installed before `target.click`
   (`v6-scroll-switch.spec.ts:68-85`), so the switch frames are inside the window; the cleanup
   is now `await stop.click({ timeout: 5_000 }).catch(() => undefined)` (line 108), so a closed
   page cannot mask the original failure.

## Executed (this delta run; not the independent Test)
- `npx playwright test browser/v6-scroll-switch.spec.ts browser/v6-scroll-follow.spec.ts`
  → 2 passed (29.2s): switch 4.0s (sampler from before the click, `frames.length > 30`, no frame
  with `pill > 0 || gap > 1` over the 2s window), follow 21.7s (streaming still pinned).

Residual risk unchanged: a clamp that did not land at the end would still release; with
`max = scrollHeight - clientHeight` a clamp always lands at the end, so this stays theoretical.

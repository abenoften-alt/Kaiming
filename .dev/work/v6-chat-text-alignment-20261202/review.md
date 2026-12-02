# Review: v6 chat markdown text alignment

- Task: `v6-chat-text-alignment-20261202`
- Profile: visual (CSS-only)
- Reviewer method: read `plan.md`, `implementation.md`, the `git diff` for `kaiming/webapp/src/v6/styles.css`, `Markdown.tsx`, `MessageView.tsx`, `TranscriptView.tsx`, `ChatScreen.tsx`, `MemberChat.tsx`, the served build CSS (`kaiming/web-static/assets/index-mv0JhJof.css`), the design prototype chat page, and both screenshots. I measured the screenshots' text columns, and reproduced the real selector/DOM geometry with the served stylesheet in headless Chromium (synthetic transcript only). I did not edit source/data/app and did not restart the server.

## Verdict

**verdict: changes requested (incorrect as-is)** — The main-chat alignment fix itself is correct and matches the user's complaint. However, the zero-padding rule is unscoped: it also applies to the assistant transcript inside the member chat drawer, where the 20px gutter is too small for the outdented list markers and the drawer's `overflow: auto` clips them. One P2 fix is needed before merge.

## Blocking findings

### F1 (P2) — Top-level ordered-list markers are clipped in the member chat drawer

`kaiming/webapp/src/v6/styles.css:191-194`

The new rule sets `padding-left: 0` on every top-level list inside `.msg-body`. That includes the member transcript: `MemberChat` renders `.member-body transcript > .transcript-inner > .message > .msg-body`, and `.v6 .member-body .transcript-inner` has only `padding: 16px 20px 20px` (`styles.css:395`). With the list padding removed, Chrome hangs decimal markers roughly 24px left of the list text edge; `.member-body` (`overflow: auto`, `styles.css:394`) clips that overhang at the drawer's left content edge. In a reproduction using the served stylesheet and the real member-transcript structure, the leading digit of every top-level ordered item is cut off (a single-digit `1.` renders as `.;` multi-digit markers lose more), while the bullet markers remain just visible (about 6px margin). This is a regression introduced by this patch: before it, `.v6 .msg-body ol { padding-left: 22px; }` kept the whole marker inside the content box. Trigger: open a member session whose assistant message contains a top-level ordered list. Impact: the numbering is unreadable in the read-only member-chat surface; the main chat is unaffected because its transcript has a 48px gutter.

Either keep the old 22px list padding inside the member drawer, or widen `.v6 .member-body .transcript-inner`'s left padding to at least the marker overhang (~30px). The conservative fix is shown below; it preserves the member drawer's pre-patch layout while leaving the main-chat alignment change intact.

```css
.v6 .member-body .msg-body > ul,
.v6 .member-body .msg-body > ol,
.v6 .member-body .msg-body > div > ul,
.v6 .member-body .msg-body > div > ol { padding-left: 22px; }
```

## Non-blocking findings

None.

## Verification evidence

- **Paragraph / heading / top-level list text edge** — In `alignment-1365.png` (1365 CSS px at 1.25 DPR), the paragraph and heading ink starts at x≈381 and every top-level list item's text ink also starts at x≈381; wrapped list lines start on the same edge. In `alignment-900.png`, prose and top-level list text both start at x≈305. The claimed DOM x=304 for `p`, `h2`, and `ol/ul` content boxes is consistent with these columns.
- **Marker stays in the gutter** — At 1365, bullet markers paint at x≈359-365 and ordered markers at x≈360-372, left of the x≈381 text edge and inside the transcript's 48px padding; all markers are visible in the screenshots. At 900, markers paint at x≈287, well inside the transcript area (the rail border is at x≈248). No clipping or overlap with prose.
- **Selector actually matches the Markdown wrapper** — `Markdown.tsx` renders each text run as a `<div>` directly under `.msg-body`, so a top-level list is `.msg-body > div > ul/ol`; fences render as direct `<pre>` and conflict with neither selector. A headless reproduction against the served stylesheet reports `padding-left: 0px` for `.msg-body > div > ul` and `ol`, so the override wins over the `22px` rule.
- **Nested list indentation retained** — In the same reproduction, a nested `ul` under a top-level `li` still computes `padding-left: 22px`; the nested `li` sits 22px right of the outer `li` content edge. This matches the implementation's live measurement (450.5 → 472.5). The screenshots contain no nested list to show visually, but the selector is a direct-child rule and cannot match an inner list.
- **900px no clipping** — The 900 screenshot shows the prose edge at x≈305, bullet markers at x≈287, and the rail ending at x≈248; markers have ~39px of clearance. The main chat's 48px gutter also covers 3-digit markers at that width.
- **Other `.msg-body` surfaces** — User messages use `.u`, not `.msg-body`; task plan/report Markdown is rendered inside `TaskLedger`/`.v6p-report-body` without `.msg-body`; FilesPage uses `.fv-md` (`pages.css`). The only `.msg-body` producer is `MessageView`, i.e. the main chat and the member drawer; the member drawer case is F1. No regression found for user bubbles, code fences, tables, or the ledger.
- **Classic / prototype context** — The classic renderer (`.md ul, .md ol`, `src/theme/base.css`) and the design prototype (`docs/design/workbench-v6/01-chat.html`, inline `padding-left:22px` on a top-level `<ol>`) both indent list text. The new alignment intentionally departs from that per the user's screenshot/complaint; this is a deliberate visual change, not a defect.
- **Screenshots are not dark-theme-specific** — The change is neutral to theme; both screenshots show the same geometry.

## Notes (not findings)

- `.v6 .msg-body > ul/ol` (direct children of `.msg-body`) do not occur with the current `Markdown.tsx` output, because every text run is wrapped in a `<div>`; they are defensive and harmless.
- `implementation.md`'s 390px note is outside this visual profile's acceptance; the main-chat markers remain inside the 48px padding there, but the member drawer's 20px gutter is the surface that actually clips (F1).

## Addendum — post-fix re-review (F1)

- **Fix read**: `kaiming/webapp/src/v6/styles.css:197-200` adds `.v6 .member-body .msg-body > ul/ol` (direct and wrapped) with `padding-left: 22px`. Its specificity (three classes, two element selectors: 0,3,2) is higher than the generic zero rule (0,2,2), so it wins inside the member drawer and leaves the main chat at `0`.
- **Verified against the rebuilt served stylesheet** (`index.html` references `assets/index-MT7AgIx_.css`, which contains the new member rule) with the real member structure `.member-body transcript > .transcript-inner` (20px padding): member top-level `ul`/`ol` compute `padding-left: 22px`; the `li` content edge is 42px inside the drawer content edge (20px transcript gutter + 22px list padding); nested `ul` remains 22px. The rendered member list now shows complete `1.`, `2.`, `3.`, `4.` markers inside the gutter — no clipping; only the marker digit sits just left of the list text edge but well inside the 20px gutter.
- **Main chat unchanged**: top-level `ul`/`ol` compute `0px`; `p` and top-level `li` share the same x (528 in the probe); nested `ul` stays 22px. The 1365/900 alignment evidence from the first review still applies.
- **Updated verdict: passed** — F1 is resolved; no blocking or non-blocking findings remain. The member drawer deliberately keeps the conventional 22px list indent (its list text stays indented relative to member prose) because its gutter is only 20px; the main chat's list text remains aligned with paragraphs/headings as requested.

# v6 HTML rebuild — independent Review report

- Reviewer: `V6HtmlReview` (independent read-only reviewer; did not read the development chat)
- Scope: current working tree relative to HEAD
- Basis: `.dev/work/v6-html-rebuild-20261130/plan.md`, `decisions.md`, `docs/technicalnew/v6-rebuild.md`, `ui-design.md` U12, `workbench-v6/*.html`
- Final verdict: **passed** (after two rework rounds; a cleanup-wording follow-up also passed)

## Round 1 — failed

Blocking:
1. Send/stop/new-session failures were silent.
2. `?session=` hint overrode later session selections.
3. Completion conditions used the oldest review/test/settlement result.
4. Recovery inspection banner/data source was removed.

Non-blocking: per-project session memory; member latest verdict; select-question null answer; backlog cache spec-ref staleness; read-Task conditions; handoff copied to clipboard; deep-link params stripped; orphan tool results dropped; missing negative controls/browser coverage; i18n and settlement open.

## Round 2 — failed (no P0/P1 left)

New regression R1: recovery state leaked across sessions because `interrupted`/`recoveryDismissed` were not scoped to `sessionId`; a failed inspect could leave the previous session's ids visible.

## Round 3 — passed

R1 closed by keying recovery state to `recoveryFor === sessionId`, clearing at effect start and on failure, and consuming `interruptedInputs`, `pendingInputs` and `taskId`. Retry/load-earlier/refreshPending failure feedback was also added.

Verified positives: old `src/v6` fully removed; no import escapes `src/v6`; CSS scoped under `.v6`; real RPC/SSE; all 18 prototype states have a route/component; read-only server diff; tests include real negative controls.

## Cleanup follow-up — passed

`WorkspacePage` no longer promises to discard dirty files. It states the server will refuse cleanup and disables confirmation when `dirtyFiles > 0` or unknown, matching `task.workspace.remove` without `--force`.

## Remaining non-blocking items

- Recovery inspect runs while idle; non-idle pending inputs are reported after they settle.
- Recovery dismissal is reset on a busy transition; same unresolved ids can reappear after a turn.
- `cancelQueuedInput` failure remains silent.
- Browser automation still lacks backlog drawer save/conflict, cleanup dialog, project switcher and queue/stop coverage.
- Cached spec-ref warning `excerpt` uses the item title (no consumer displays it).
- Settlement/i18n docs and Chinese-only v1 decision are handled in settlement; classic cutover remains out of scope.

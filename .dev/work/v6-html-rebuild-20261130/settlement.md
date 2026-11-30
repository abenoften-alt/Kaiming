# v6 HTML 1:1 rebuild settlement

- Task: `v6-html-rebuild-20261130`
- Plan: `.dev/work/v6-html-rebuild-20261130/plan.md`
- Decisions: `.dev/work/v6-html-rebuild-20261130/decisions.md`
- Implementation: `.dev/work/v6-html-rebuild-20261130/implementation.md`
- Review: `.dev/work/v6-html-rebuild-20261130/review.md`; independent `V6HtmlReview` passed after two rework rounds, plus a cleanup-wording follow-up.
- Test: `.dev/work/v6-html-rebuild-20261130/test.md` (independent `V6HtmlTest` executed the commands; the report was compiled after its final write stalled, with the same commands re-run after the last cleanup edit).
- Completion gate: passed; delivery commit created by this settlement.

## Stable facts

- `kaiming/webapp/src/v6/**` was deleted and rebuilt from `workbench-v6/*.html` + `prototype.css` + `HANDOFF.md`.
- The rebuilt shell uses a 248px project rail (HTML geometry), 48px top bar and a 364px Task ledger; the settings rail is 264px.
- 18 prototype states are represented: chat 01–04, inbox 05, project 06–08, files 09, workspace 10–11, switcher 12, settings 13–17, welcome 18.
- Real RPC/SSE data only; no fake rows/counts/statuses. Read-only backend extension: backlog parse cache keyed by `(mtimeMs,size)` with specRef validation.
- `?project=`, `?session=` and deep-link `path`/`line`/`task` params are preserved; each project remembers its own last session.
- Recovery inspection, send/stop/retry/load-earlier failure feedback, latest review/test/settlement results, read-Task conditions and composer handoff are implemented.
- The cleanup dialog no longer promises to discard dirty files; cleanup is disabled when dirty/unknown, matching `task.workspace.remove` without `--force`.

## Updated authoritative documents

- `docs/technicalnew/v6-rebuild.md` — status implemented; 248px rail; v6 v1 Chinese-only/i18n follow-up.
- `docs/technicalnew/ui-design.md` — U12 implementation state, 248px project rail, 264px settings rail, current v6 test names and v6 v1 i18n limit.
- `docs/technicalnew/validation.md` — 2026-12-01 v6 HTML rebuild evidence and boundaries.
- `docs/technicalnew/gap-register.md` — V6 HTML rebuild facts and remaining known boundaries.
- `docs/INDEX.md` — current-state entry for the v6 rebuild.

## Remaining known boundaries

- v6 stays at `/v6`; classic stays at `/`; default cutover/classic retirement is not part of this task.
- v6 v1 Chinese-only copy; full `i18n/catalog.ts` migration and locale/density switching remain follow-up.
- Worktree-scoped media/download is unavailable because the byte route has no `taskId`.
- `project.worktrees` residual rows report `dirtyFiles: 0` from the server, so pre-existing dirty residuals cannot be pre-detected.
- Recovery inspection runs while idle; non-idle pending inputs are reported after they settle.
- Browser automation does not yet cover backlog drawer save/conflict, cleanup dialog, project switcher, or queue/stop.

## Completion gate

- Review: passed (independent, two rounds; cleanup wording follow-up passed).
- Test: passed; see `test.md` (23 files / 152 webapp tests, 19/19 v6+smoke browser, 25/25 backlog, full server 74/75 with the two git-commit-gate timeouts passing 30/30 alone).
- Commit: the settlement commit contains the v6 tree, tests, backend cache, docs and task evidence.

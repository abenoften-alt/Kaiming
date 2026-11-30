# v6 HTML rebuild — Test Report

Date: 2026-12-01  
Candidate: working tree vs `HEAD` (`main` @ `34a9301`)  
Scope: plan, decisions, implementation in this directory. Production code was not edited.

## Commands run

All from `kaiming/` unless noted.

| # | Command | Result |
|---|---|---|
| 1 | `npx tsc --noEmit` (cwd `kaiming/webapp`) | exit 0; no diagnostics |
| 2 | `npm --prefix webapp test -- --run` | exit 0; **23 files / 152 tests passed**, 2.2s |
| 3 | `npm --prefix webapp run build` | exit 0; 258 modules; `index-Ca-3bd7a.js` 961 kB (gzip 296 kB), CSS 111 kB; Vite chunk-size warning only |
| 4 | `npx playwright test browser/v6-html.spec.ts browser/smoke.spec.ts --reporter=line` | exit 0; **19 passed** (9 v6-html + 10 smoke), 41.4s |
| 5 | `npx vitest run test/backlog-store.test.ts` | exit 0; **25 tests passed**, 430ms |
| 6 | `npm test` (full server suite) | exit 0; **75 files / 791 tests passed**, 40.6s |

Full-suite note: this run had **no flaky failure**. `test/git-commit-gate.test.ts` passed all 30 tests in 25.1s inside the parallel run; no isolated rerun was needed. (The implementation note records an earlier 74/75 with two gateway timeouts; that was not reproduced here.)

## Browser route coverage (1440 / 390 / 320)

Existing `v6-html.spec.ts` covers the phone floor at 390 for 8 routes. I additionally ran the real harness in an inline Playwright audit (not added to the repo) over every route at **1440, 390 and 320**:

- `/v6`, `/v6/inbox`, `/v6/project?tab=board|tasks|modules`, `/v6/files`, `/v6/workspace`, `/v6/settings/providers|models|usage|appearance`, `/v6/welcome`.
- At every width: page root visible and `document.documentElement.scrollWidth <= innerWidth` for all 12 URLs (1440/1440, 390/390, 320/320). No horizontal overflow.
- 1440 evidence also exists as 10 images in this directory (`page-*.png`, `chat-current.png`, `switcher.png`, all 1440×900). They show the prototype structure: 3-column chat with ledger, board, tasks, files, workspace, settings, welcome, multi-project switcher. Some page screenshots were captured mid-load ("正在读取…"), which is a real loading state, not fake data.

## Prototype state coverage (18)

| HTML | State | Evidence |
|---|---|---|
| 01 chat | running transcript, tool cluster, Task events, ledger | browser render + stream tests; `chat-current.png` |
| 02 chat ask | question card, option select, run continues | browser question test; independent audit |
| 03 chat error | failure banner, provider原文, settings link | browser model-failure test; `chat-current.png` |
| 04 chat new | empty state / no-session prompt | code present (`EmptyChat`, `v6-no-session`); **not directly asserted in the committed browser suite** |
| 05 inbox | pending questions, in-place answer, receipt | empty-state browser test; independent audit answered a real question in Inbox (card removed, receipt shown) |
| 06 project board | lanes, add backlog, direct work | browser board test |
| 07 backlog drawer | body edit, save to `.dev/backlog.md` | independent audit: opened real card, saved title, file on disk changed |
| 08 project tasks | table/search/detail | browser empty-table test; **detail pane, filter, Task controls not exercised end-to-end** |
| 09 files | tree, Markdown render/source, code, media | independent audit: `README.md` rendered, source toggle, `src/demo.ts` source; **Worktree scope/media/download not exercised** |
| 10 workspace | main/worktree/residual view | browser page test; audit confirmed `workspace-main` row |
| 11 workspace clean | cleanup dialog, dirty guard, branch retention | **not exercised** (needs a terminal Task with a worktree); code inspected: dirty/unknown disables cleanup, branch-retained copy, no branch-delete control |
| 12 project switcher | running/other projects, search, new-tab hint | independent audit with two real projects: trigger `其他 1 个项目`, dialog, search input, hint, 2 rows; `switcher.png` |
| 13 settings providers | list, add, test, save | browser provider test; audit added a provider through `config.save` |
| 14 provider edit | dialog, model rows, focus trap | audit edited the saved provider (name change persisted, model row present); browser Escape-close of the dialog |
| 15 settings models | global/project + roles | browser tab renders; **row semantics not asserted** |
| 16 settings usage | project/all aggregation | browser tab renders; **aggregation not asserted** |
| 17 settings appearance | theme switch | browser dark/light toggle |
| 18 onboarding | model step, project step | browser first-run test; provider probe not exercised (needs a live endpoint) |

## Core-behavior audit (real RPC, independent inline harness)

- Chat: send + streaming verified by the committed browser test; queue + stop verified in audit (stop visible while running, second message queued as `排队 第二条消息`; after stopping, the queue row cleared, the stop control remained and the composer showed `排队发送` — consistent with the queued input becoming the running input).
- Interactions: the committed chat question test continued the same run after an answer; the Inbox audit answered a real question in place, removed its card and showed the receipt.
- Task ledger/control: audit created a real read Task via the chief tool; ledger showed `t-… 进行中`, real plan/conditions; Pause showed Resume, Resume showed Pause (`task.control` round trip).
- Backlog writes: audit saved a title and the real `.dev/backlog.md` changed (`backlog.update`).
- File viewer: rendered Markdown, source toggle, TypeScript source (`project.files.read`).
- Workspace: page and main row from real `project.worktrees`; cleanup dialog not executed.
- Settings: provider add + edit through `config.save` persisted and re-rendered.
- Onboarding: `/v6/welcome` renders both steps; real provider probe not executed.

## Data truthfulness

- No hardcoded rows/counts/statuses found in `src/v6`; page state starts empty and is filled only from RPC/SSE. The only literals are copy, prompt examples, and form placeholders (`https://gateway.example.com/v1`, `/Users/你/work/项目目录` are placeholders, not saved values).
- Confirmed real calls: `session.input.submit`, `session.input.stop`, `session.stream.prepare`, `interaction.list/respond`, `task.get/control/report.get`, `backlog.list/add/update/close/reopen`, `project.files.list/read`, `project.worktrees`, `task.workspace.remove`, `config.get/save/test`, `session.rename/archive/fork/cleanup`.
- Empty/unknown/error states are explicit (e.g. `没有匹配的 Task`, `还没有待办`, `providers-failed`, `models-failed`, `usage-failed`, connection/interrupted banners).

## Old v6 removal / isolation / classic

- Working tree: every old `src/v6` file and old v6-only spec is deleted (staged deletions); the new tree contains only the rebuilt v6 files; old `v6.spec.ts`/`v6-completion.spec.ts` are gone.
- `webapp/test/v6-isolation.test.ts` passes: no import resolves outside `src/v6`.
- `src/main.tsx` mounts `V6App` only for `/v6` and `/v6/*`; classic `App` is unchanged.
- Classic smoke suite: 10/10 passed (`smoke.spec.ts`), build passes.

## Backend read-only change

- `src/runtime/backlog-store.ts` adds an in-memory parse cache keyed by `resolve(cwd)` + file `(mtimeMs, size)`; cache hits re-run spec-reference existence checks (`freshSpecWarnings`) and re-sort. No write path changed.
- `test/backlog-store.test.ts` 25/25: cached parse reused until the stamp moves; creating `docs/spec.md` clears the `规格引用不存在` warning without touching the backlog file; write/refusal/stale-digest cases still pass.

## Negative controls

Real, non-mocked controls present:
- `v6-isolation.test.ts` writes a real `src/v6/__negctl__.ts` with `import ... from '../app/App'`, asserts it is flagged, then deletes it.
- `v6-transcript.test.ts` asserts a `task` query op does **not** become a business event row.
- Backlog tests assert counterfactuals: cache is reused until the stamp changes; a stale digest is refused; an absent old text is refused; a failed write leaves no temp file.
- Gap: there is **no committed browser-level visual negative control** (no deliberately wrong screenshot/assertion that must fail). The v6 browser suite uses test-id/text/overflow assertions, not screenshot comparison. Plan §5 asked for one; this is a residual coverage gap, not an observed failure.

## Uncovered areas (residual risk, no observed failure)

- Workspace cleanup dialog (`11-workspace-clean`) was not driven end-to-end; it needs a terminal Task with a real worktree. Logic was inspected only.
- Project Task detail pane and Task filters/search were not exercised end-to-end; the empty table state was.
- Files Worktree scope, media/image rendering and download were not exercised; main-scope text/Markdown were.
- Settings Models/Usage content semantics were not asserted beyond the pane rendering.
- Onboarding "保存并试连" was not executed against a live endpoint.
- No screenshot-diff visual gate exists, so "matches the HTML at 1440" rests on manual screenshots + structural assertions, not automated pixel checks.

## Verdict

**passed**

All six required commands pass (typecheck, webapp unit, build, v6+smoke browser, backlog store, full server suite 75/75). The 18 prototype states are present in the new tree; real RPC/SSE data is used; old v6 is removed without breaking classic; the read-only backlog cache passes its stamp/spec-ref tests; and real negative controls exist at unit level. The gaps above are coverage limitations (chiefly workspace cleanup and visual diffing), not reproduced failures.

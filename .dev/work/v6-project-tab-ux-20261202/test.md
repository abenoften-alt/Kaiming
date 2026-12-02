# v6 项目标签轻量化 Test

Verdict: `PASS`

Date: 2026-12-02
Task: `v6-project-tab-ux-20261202`
Tree: current working tree after local persistence and the immediate-reload browser assertion.
Environment: macOS arm64, Node 24.x, Vitest 3.2.7, Playwright Chromium (in-process real workbench, temp SQLite data dirs). No source, test, doc or Git edits by the tester.

## Commands and results

| Command | Result |
|---|---|
| `cd kaiming/webapp && npx vitest run test/v6-project-tabs.test.ts test/app-router.test.ts test/v6-i18n.test.ts` | PASS — 3 files / 16 tests (7 + 4 + 5) |
| `cd kaiming && npx vitest run test/web-i18n-keys.test.ts` | PASS — 4/4 |
| `cd kaiming/webapp && npx tsc --noEmit` | PASS — exit 0 |
| `cd kaiming/webapp && npm run build` | PASS — exit 0; only the pre-existing >500 kB chunk warning |
| `cd kaiming && npx playwright test browser/v6-html.spec.ts --project=chromium` | PASS — 14/14, 57.3 s, including the reload-after-removal assertion |

## Independent Chromium probe

A temporary spec was written, run, and deleted; `git status` was unchanged.

- Close non-active tab -> localStorage `kaiming.projectTabs` contains the remaining id; reload -> 1 tab and the closed id absent: `true`.
- Re-open that project via the switcher's `+` -> appended and stored; reload -> both tabs, correct active.
- Last tab's `×` is disabled; a forced click leaves 1 tab and the same active project.
- Five real projects -> 4 tabs, stored list of 4; switcher has exactly one `+`, disabled at the cap.
- Pre-seeded stored `["bogus-id", <known>]` -> bogus id never rendered; stored list is rewritten to `[known, active]` (unknown ids filtered).

## Negative controls

- `removeProjectTab(['a'], 'a')` -> `['a']`; empty set unchanged.
- Non-tab id -> no-op.
- Cap add of a fifth id -> unchanged; duplicate add -> unchanged.
- Real browser: last-tab close is disabled and cannot remove the last project.

## Boundaries

- Stored ids absent from `project.list` on boot are pruned and immediately persisted; a transient incomplete project read could drop that tab (unexercised).
- The localStorage key is profile-shared; there is no cross-window `storage` event sync; last write wins.
- Left-neighbor fallback and open-failure retention are coded but not exercised in the real browser.
- Boot caps stored ids at 4 before adding the active project, so a fifth stored id is silently dropped (consistent with `MAX_PROJECT_TABS`, unasserted).
- No full server/browser suite; focused profile.

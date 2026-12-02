# V6 nav / default entry / i18n test report

PASS

Date: 2026-12-02
Task: `v6-nav-default-i18n-20261202`
Tree: current working tree after the reload/initial-tab fix (first four tabs seeded before the active project is applied).
Environment: macOS arm64, Node 24.8.0, Vitest 3.2.7, Playwright Chromium (in-process real workbench, temp SQLite data dirs). No source, tests, or docs were modified by this verification.

## Runs

| Command | Result | Evidence |
|---|---|---|
| `cd kaiming/webapp && npm run typecheck` | passed | exit 0, `tsc --noEmit` no diagnostics |
| `cd kaiming/webapp && npm test` | passed | 30 files / 189 tests (serial run; see timing note below) |
| `cd kaiming && npm run build` | passed | vite build, 276 modules; only the existing >500 kB chunk warning |
| `cd kaiming && npx playwright test browser/v6-html.spec.ts` | passed | 14 / 14 (~57 s): root default, stable tab geometry, reload, `+`/`-`, language switch, pages, 390 px overflow, chat/Task/session sets |
| `cd kaiming && npx playwright test browser/smoke.spec.ts browser/project.spec.ts` | passed | 14 / 14 classic smoke + project, entering through `/classic` / old business routes |
| `cd kaiming && npx vitest run test/web-i18n-keys.test.ts` | passed | 4 / 4: both catalogs key-aligned, no dead/empty key, no key echoed as text, placeholder sets equal |
| `cd kaiming && npx vite-node /tmp/v6-verify-current.mts` (independent browser + catalog harness; temp script removed) | passed | 56 / 56 checks (details below) |

Timing note: one run that launched typecheck, the webapp suite, and the key test concurrently saw `test/transcript-busy.test.ts` hit its 5 s test timeout. The test passed in isolation (2/2, 234 ms) and the full suite then passed serially (30 files / 189 tests). This is a timing-sensitive pre-existing test under parallel CPU load, not a product failure in this task.

Not run, per assignment: full browser suite and full server suite. Parent evidence for those remains the record; the 3 known classic failures (task-strip, status-bar model width, report md-body) are pre-existing debt in `.dev/work/v6-ui-refactor-20261128/test.md`, not this task.

## Acceptance evidence

### 1. Default entry / classic compatibility

Independent browser checks, fresh contexts:

- Bare `http://<origin>/` (no `/v6`) after login: address canonicalized to `/v6`; `v6-top` rendered; opening a project kept `/v6?project=...`.
- `/classic` with a fresh login: classic composer rendered; reload kept pathname `/classic`.
- Seeded project opened through the classic project switcher, then:
  - `/project` rendered `project-page`; reload kept `/project`.
  - `/settings/providers` rendered the classic settings appearance tab; reload kept `/settings/providers`.
  - `/classic/project` rendered `project-page`; reload kept `/classic/project`.

Unit `app-router.test.ts` also passed: `/classic` and `/classic/project|settings|requirements` parse as classic, and `hrefOf` keeps the `/classic` prefix on classic routes while direct `/project` stays unprefixed. Negative control there: `/classic/not-a-screen` falls back to chat rather than inventing a screen.

### 2. Stable project tabs, cap, failed open, remove/restore, reload

Six real seeded projects; one directory removed after registration to test a rejected open. Tab assertions use `data-project-id` order plus rounded `{x,y,width,height}` bounding boxes.

- Three-project switching: clicking tabs 2, then 3, then 1 kept the clicked tab `aria-current="page"`, kept the id order unchanged, and kept every bounding box unchanged.
- Initial load with a remembered active project outside the first four: the tab set was exactly the first three rows plus the remembered project (4 tabs), the remembered project was highlighted, and no tab moved. This is the regression case that previously collapsed the set to one tab; it now passes.
- `+ 项目` opened the switcher. At the four-tab cap, selecting a new project kept the first three tabs in place, replaced only the fourth, kept the set at four, and highlighted the new active project.
- Failed open: selecting the registered project whose directory was deleted showed the server error toast; the tab set was byte-for-byte unchanged, the active project stayed highlighted, the previous `?project=` address was restored, and the rail still showed the open project. No tab was added or evicted before a successful open.
- `− 项目` removed exactly the rightmost non-current tab, kept the active tab and its highlight, and left the rail on the open project.
- Re-selecting the removed project through the switcher restored it at the end of the tab set and made it active.
- Reload after a language change kept four tabs and exactly one active tab, preserving the remembered project.

`v6-project-tabs.test.ts` passed (6 tests): stable row resolution, `addProjectTab` append/cap/no-op behavior, and `removeProjectTab` rightmost-non-current behavior.

### 3. i18n default, persistence, immediate switch, blocked storage, technical facts

- Fresh `en-US` context, no `kaiming.locale`: rail showed `Chat`, `<html lang="en">`, and storage still had no locale (browser detection, not forced persistence).
- Fresh `zh-CN` context, no `kaiming.locale`: rail showed `对话`, `<html lang="zh-CN">`, storage empty.
- Stored `kaiming.locale=zh-CN` with an `en-US` browser: Chinese rail (stored choice wins).
- Stored invalid value `bogus` with a `zh-CN` browser: Chinese rail (invalid value ignored, browser default used).
- Blocked store: `localStorage.getItem/setItem/removeItem` were made to throw `SecurityError` before page load. The shell still painted (English rail), and switching to 简体中文 in Appearance still changed the top bar to `项目` in memory. Storage failure did not blank the page or block the switch.
- In English, Settings → Appearance → 简体中文: the Appearance pane immediately showed `外观` / `语言`, the top bar immediately showed `项目`, storage became `kaiming.locale=zh-CN`, and `<html lang>` became `zh-CN`; reload kept the Chinese rail.
- Technical facts stayed untranslated: the project tab `title` (real absolute path or server problem text) and the project directory name were identical before and after the switch; the top bar kept the technical `auto` sandbox mode.

`v6-i18n.test.ts` passed (5 tests): catalog parity, placeholder substitution/unknown-name retention, missing/extra negative control, Chinese/other browser detection, stored preference, invalid value fallback, and blocked-store fallback.

### 4. Catalog parity and negative controls

- `test/web-i18n-keys.test.ts`: 4 / 4 passed, including exact key parity for classic and v6 catalogs, placeholder-set parity per key, and no empty/echoed translations.
- Independent script compared the real v6 catalogs: 0 missing, 0 extra, 0 placeholder mismatches (computed over every key).
- Negative controls against the real `diffCatalogs`:
  - Removed `common.cancel` from the zh-CN catalog copy → `{"missing":["common.cancel"],"extra":[]}` (detected, so an actual missing key cannot pass).
  - Added `bogus.extra` to the zh-CN copy → `{"missing":[],"extra":["bogus.extra"]}` (detected).
- The committed `v6-i18n.test.ts` negative control (`a.missing` / `a.extra`) passed within the 189-test suite.

### 5. Phone widths

- Independently measured at the v6 entry with the seeded project: 320 px → `{inner:320, scroll:320}`; 390 px → `{inner:390, scroll:390}`. No horizontal overflow.
- `browser/v6-html.spec.ts` also passed its 390 px overflow sweep across `/v6`, inbox, project board/tasks, files, workspace, settings, and welcome.

## Remaining risks / test gaps

- The negative control is an in-memory mutation of the real catalogs, not a committed deliberately broken catalog (editing source would violate the test-only scope). It does exercise the real `diffCatalogs` used by `checkCatalog`.
- `− 项目` is front-end navigation state only; no test asserts the server project list is untouched, but no delete RPC is called and the project rail kept showing the open project.
- Browser specs rely on the built `web-static`; this run rebuilt it before the Playwright runs. No tracked build output changed.
- `test/transcript-busy.test.ts` is timing-sensitive when several vitest processes share the machine; serial runs are green. Not related to this task.
- Full browser/server suites were intentionally not rerun here; known pre-existing classic debt remains as documented, and was not counted as a pass for this task.

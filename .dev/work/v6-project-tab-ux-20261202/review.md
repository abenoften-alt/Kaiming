# v6 项目标签轻量化 Independent Review

Verdict: `PASS`

Date: 2026-12-02
Task: `v6-project-tab-ux-20261202`
Reviewed tree: current tree after local persistence, shared storage helpers, real removal helper, and visible cap hint.

## Blocking result

No blocking issue.

- `TopBar.tsx` no longer renders global add/remove controls; each tab is a sibling main button + `×` inside `project-tab-wrap`. The last tab's close is disabled.
- `App.tsx` removes a non-active tab by id; closing the active tab chooses `current[index + 1] ?? current[index - 1]`, opens it, and removes the old id only after success. A failed open leaves the old tab.
- `ProjectSwitcher.tsx` shows a `+` only for projects outside the tab set; the action appends without switching or closing the dialog. The cap disables `+` and shows `switcher.navFull`.
- `addProjectTabToNav` is append-only and no-ops at `MAX_PROJECT_TABS`; `removeProjectTab` keeps at least one id and is now used by the real App path.
- `localStorage['kaiming.projectTabs']` is JSON/shape guarded, filtered against known projects on boot, truncated to 4, and combined with the active project. `readStored`/`writeStored` handle a blocked store.
- i18n keys are balanced; the old global tab-action keys are gone and new close/add/cap keys exist in both languages.
- No backend, schema, protocol, or new role was added.

## Verification accepted

- typecheck, focused 16 unit tests, i18n keys 4/4, build, and `browser/v6-html.spec.ts` 14/14 were green on the current tree.
- Independent Test `PASS`; additional Chromium probe covered removal persistence, add without switching, last-tab disabled, 5-project cap, and unknown-id filtering.
- Negative controls: last-tab removal no-op, non-tab id no-op, cap add no-op; disabled close cannot remove the last project.

## Non-blocking notes

1. The cap hint also appears when every visible row is already in the tabs; wording remains accurate but is cosmetic.
2. Focus is not handed off after closing a tab (focus can fall to body).
3. The profile-wide localStorage set is last-writer-wins across windows; no `storage` event sync.
4. Left-neighbor fallback, open-failure retention, and cap UI are coded but not all exercised in the real browser.
5. Stored ids missing from `project.list` on boot are pruned and persisted immediately; a transient incomplete project read could drop a tab (unexercised).
6. Opening a fifth project still evicts the last tab via `addProjectTab`; the eviction is now durable and is deliberate, but it is inconsistent with the disabled `+` at the cap.

## Evidence limits

Focused verification only; no full server/browser suite. The Test report is `.dev/work/v6-project-tab-ux-20261202/test.md`.

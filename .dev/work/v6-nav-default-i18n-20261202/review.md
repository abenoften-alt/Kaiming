PASS

Final re-check at 2026-12-02 18:00 (+08) against the current tree and the current `web-static` build (index 17:58:27, `App.tsx` 17:56:17). The reload blocker from the 17:57 review is closed; no blocking issues remain. Non-blocking items are listed below.

# Reload path re-check

The fix is present and behaves as described:

- `webapp/src/v6/App.tsx:119-122` seeds the initial set with `addProjectTab(projects.slice(0,4), projectId)`, so an active project outside the first four replaces the last slot instead of being lost.
- `webapp/src/v6/App.tsx:126-129` waits for `projectTabIds !== null`, so it cannot preempt initialization while `useWorkspace.refresh` has set `projectId` but not yet cleared `loading` (`useWorkspace.ts:180-188, 229-232`).

Evidence on the current build:

- The committed targeted test `browser/v6-html.spec.ts -g "v6 is the default at /"` passes (1.5s). That spec now reloads after restoring the second tab (spec lines 68-72) and asserts two tabs plus the original active project. It passed on both the 17:56:58 and the current 17:58:27 build.
- An independent Playwright check (temp spec outside the repo, same harness) with five real projects opened a project outside the initial four via the switcher, reloaded, and asserted four tabs with that project still active: passed. This exercises the `addProjectTab(firstFour, activeId)` fallback on reload.
- The earlier synthetic failure mode is therefore gone: before the fix the same reload produced one tab; now it produces the full set.

The other first-review blockers are closed and verified: the provider reads/writes through `data/storage` (a throwing `getItem` and a missing `localStorage` binding both yield `en` without throwing), tab mutation is purely in `addProjectTab`/`removeProjectTab`, `openProject` no longer mutates the set before success, the browser `−` test asserts count/absence/restoration, `detectLocale`/`storedLocale` are tested, the two controls have distinct aria labels, and `/requirements/` falls through to classic.

# Non-blocking findings

- P3 — A few English count=1 strings are still ungrammatical because the singular pass targeted the named keys only. With two pending questions, `webapp/src/v6/chat/ChatScreen.tsx:449` renders `1 more questions; answer the one above first.` (`chat.questions.hiddenOne` exists; `chat.questions.more` has no singular). With five projects, `webapp/src/v6/shell/TopBar.tsx:82` renders `Other 1 projects`. Also reachable: `rail.worktrees` (`main + 1 worktrees`) and `task.step.members` (`1 members`). Add singular forms or branch on the count for these.
- P3 — If `project.list` fails after `project.open` succeeds, the initial selection still does not run: `App.tsx:120` requires `projects.length > 0`, and the active effect returns while `projectTabIds === null` (`App.tsx:127`). The open project therefore has no tab until something else initializes the set. This is a degraded error path, not the normal reload; the comment at `App.tsx:124-125` currently overstates the fallback.
- P3 — Acceptance 7 (320/390 with the longer English copy) still has no committed v6 assertion. `browser/v6-html.spec.ts:138-150` sets only 390px and `boot` pins `zh-CN`; the 320px/English combinations are covered only by the parent's manual/independent run and by the classic shell. The header is an internal scroller, so the page-level `scrollWidth` check cannot detect controls pushed out of view. I did not rerun the full browser suite.
- P3 — The committed catalog negative control (`webapp/test/v6-i18n.test.ts:14-19`) still mutates synthetic dictionaries. The parent's independent real-catalog mutation is stronger but not committed; a test that deletes a real key from a copy of the catalog and asserts `checkCatalog` reports it would lock the guard down.
- P3 — `common.dayAgo` is unreachable: `ProjectSwitcher.tsx:213-215` returns `yesterday` for anything below two days, so `days === 1` can never be true. Harmless dead copy/branch.

# Verification run

- `kaiming/webapp`: `npx tsc --noEmit` -> exit 0.
- `kaiming/webapp`: `npx vitest run test/v6-i18n.test.ts test/v6-project-tabs.test.ts test/app-router.test.ts test/v6-chat-labels.test.ts test/v6-transcript.test.ts test/v6-compact.test.ts` -> 6 files, 26 tests passed.
- `kaiming`: `npx vitest run test/web-i18n-keys.test.ts` -> 4 tests passed.
- Reload checks: the committed `v6-html` target passed on the current build; the five-project outside-first-four reload check passed in a temp spec. The parent's full v6 suite is 14/14 on the current build.
- Earlier positive controls still hold: real-key deletion makes `checkCatalog()` non-empty, and `stableProjectTabs([a,b,c], [c,a])` follows the stored order. The full browser/server suites were not rerun here per the task instruction.

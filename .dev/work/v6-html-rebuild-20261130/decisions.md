# v6 HTML rebuild decisions

Date: 2026-11-30  
Basis: user decision to delete the old v6 and rebuild from `workbench-v6/*.html`, with real business data and core behavior unchanged.

| # | Prototype / contract | Business or API fact | Adopted |
|---|---|---|---|
| 1 | `prototype.css` rail width is 248px; earlier `v6-rebuild.md` and `ui-design.md` said 264px | User's latest instruction is "完全按照 HTML 原型" | Use the HTML geometry, 248px; settlement updates the formal v6 documents to the implemented value |
| 2 | `11-workspace-clean.html` shows "同时删除分支" | `task.workspace.remove` has no branch-delete parameter; unmerged branches are retained by the server | Omit the misleading control; the dialog states the branch is retained |
| 3 | `09-files.html` can switch main / Worktree for every file | `/api/v1/project-files/<projectId>/<path>` has no `taskId`; serving main bytes under a Worktree label would be false | Main-scope media/download works; Worktree-scoped media/download is explicitly unavailable |
| 4 | Workspace residual rows show dirty counts | `project.worktrees` returns server-reported dirty counts; residual rows currently report 0 without rescanning | Show "server-reported 0" and do not assert the directory is clean |
| 5 | Task table shows duration | `task.list` has `createdAt`/`updatedAt`; `task.get` has member execution timestamps | Table shows `createdAt → updatedAt` (or now while active); detail pane sums member records |
| 6 | Appearance has language and density | No v6 locale/density API; only theme is wired | Theme works; locale/density are shown as fixed current values with explicit disabled controls |
| 7 | Onboarding "保存并试连" tests the unsaved draft | `config.test` probes stored configuration only | Button saves first, then probes; label says "保存并试连"; failed probe leaves a real settings row |
| 8 | `12-project-switcher.html` says "点击在新标签页打开" | Top-bar running tabs already switch the current tab | Switcher rows open a new tab; top-bar tabs switch in place |
| 9 | Prototype shows one aggregate tool row plus Task/dispatch rows | Real tool stream contains `task` ops that are queries, not business events | Cluster non-task calls; only `task` create/dispatch/update/continue become event rows; other `task` ops stay in the activity cluster |
| 10 | No login page in the HTML set | Access password remains required | Login page uses the prototype card/button/ink language |
| 11 | Project page polls while visible | Parsing a large `.dev/backlog.md` took ~3.2s per poll | Add an in-memory parse cache keyed by the file's `(mtimeMs, size)`; on every cache hit revalidate each item's `specRefs` existence so creating/deleting a spec updates warnings without touching the backlog file |
| 12 | Project page links to a source/chief session with `?session=` | The shell stores the selected session but did not read the hint; preserving it froze later rail selections | Shell selects a matching session and immediately removes the `session` parameter; later rail selections are not overridden |
| 13 | Task ledger report tab | `task.report.get` returns Markdown; the file viewer remains the source view for files | Ledger renders the report body as Markdown; opening the report as a file stays a separate path |
| 14 | `HANDOFF.md` says the prototype is static fake data | All counts, rows, statuses and errors must be real | Every page consumes RPC data; empty/unknown/error states are explicit, no fake rows |
| 15 | HANDOFF §10 and `v6-rebuild.md` §10.1 require copy through `i18n/catalog.ts` | The prototype is Chinese-only; v6 has no locale API and the Appearance language/density controls are read-only | v6 first release keeps the prototype's Chinese copy; locale/density remain explicit read-only facts. A v6-local catalog and full i18n pass are a follow-up, not silently claimed as done |
| 16 | Project/drawer "实施/讨论" hands one sentence to the composer, never sends it | No route in the fixed page signature carries a draft | Write `v6.seed` to `sessionStorage`, navigate to the linked chief session, and let ChatScreen seed the composer (empty draft only, never auto-send) |
| 17 | Completion conditions differ for read and write Tasks | Read Tasks do not owe review/test/commit; they owe an investigation report and settlement | Read Tasks show Plan / investigation report / settlement; write Tasks show Plan / review / test (or not applicable) / settlement / delivery |
| 18 | `11-workspace-clean.html` says dirty files are discarded and irrecoverable | `task.workspace.remove` calls `removeWorktree` without `--force`; a dirty directory is refused | The dialog lists the dirty files but states the server will refuse cleanup and this operation will not discard them; the cleanup button is disabled while dirty or unknown |

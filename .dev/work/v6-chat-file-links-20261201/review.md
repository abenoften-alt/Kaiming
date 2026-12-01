# Review: v6 chat file links → FilesPage

- Task: `v6-chat-file-links-20261201`
- Reviewer method: read `git diff HEAD`, the untracked additions (`link-target.ts`, `file-links.ts`, `v6-link-target.test.ts`), the full modified components and their call sites (ChatScreen, MemberChat, TranscriptView, MessageView, TaskLedger, ProjectPage, FilesPage, Markdown), the FilesPage query/open/scroll path, the server file RPC (`project.files.read`/`list`, `fs-guard`), `router.navigate`, `toast`, and the classic resolver `src/files/link-target.ts` for comparison. I did not edit source/data and did not run tests or builds; the app at 4173 was not exercised by me (author evidence: `implementation.md`, `click-agens-24.png`).

## Verdict

**verdict: passed** — No blocking defect found. The acceptance flow (host path + `:24` → `/v6/files?project=…&path=AGENTS.md&line=24` → source at line 24) is fully wired and no browser fallback to `/Users/…` remains. Two P3 edge-case findings and test-quality gaps below are non-blocking.

## Blocking findings

None.

## Non-blocking findings

### F1 (P3) — Relative link that resolves to the project root now yields an empty path, not `"."`

`kaiming/webapp/src/v6/files/link-target.ts:97-110` (return at line 110)

The FilesPage-local resolver this patch deletes returned `"."` when a relative link walked back to the project root (`path: parts.length === 0 ? '.' : parts.join('/')`). The shared resolver returns `parts.join('/')`, which is `''` for the same inputs (`./` in a root-level document such as `AGENTS.md`, or `../` from a one-level subdirectory). Trigger: a Markdown link `./` / `.` / `../` in a document or report. In FilesPage this calls `openTarget('')` (the root is listed but `DirectoryView` is titled `/` and `selectedDir` becomes `''` instead of `'.'`); in chat `fileHref` emits `path=`, which `readRequestedLocation` (`FilesPage.tsx:1063-1069`) treats as "no path", so the explicit navigation to the root is dropped and FilesPage opens its default picker. No error or 404 results — cosmetic/entry-point degradation only. This is the only semantic difference introduced by removing the local resolver besides the intended `:line` support.

### F2 (P3) — `file://` with an authority is resolved as a project-relative path

`kaiming/webapp/src/v6/files/link-target.ts:36-42` (interacts with `resolvePath` line 68)

The `file://` branch strips the scheme and hands the remainder to `resolvePath`. For the common `file:///Users/...` form the remainder starts with `/` and is classified absolute, which is correct. For the authority form `file://localhost/Users/you/repo/a.md:7` (a valid file URL some tools emit) the remainder is `localhost/Users/...`, which does not start with `/` and is therefore classified **relative** into the project (prefixed by the document's `baseDir` in FilesPage). Trigger: a report/plan containing such a link. Impact: FilesPage attempts a wrong project-relative path and shows "读取失败" instead of the explicit project-outside notice; chat navigates to a nonexistent project path. The pre-refactor FilesPage resolver classified every `file://` remainder as absolute (it called `classifyAbsolute` directly), so this is a behavior change in the shared resolver. Fix: keep the extracted `file://` remainder absolute (e.g. classify it via `classifyAbsolute` after splitting the line), or strip a `localhost` authority before resolving.

### F3 (P3, test) — No automated coverage of the click path or a negative control

`kaiming/webapp/test/v6-link-target.test.ts:6-64`

The new suite covers the pure resolver well (absolute host path with `:24`, no-line absolute, relative with a document baseDir, `file://`, external URL with port `:8443`, `mailto`, anchor, `../../` escape, `:0`, empty href, and `fileHref` round-trip). It does **not** cover:

- the actual handler behavior in `Markdown` / `useMarkdownFileLinks`: that a handled link (`project`/`outside`/`external`) calls `preventDefault`, that a `#fragment` is **not** prevented, and that an `onLink`-less `Markdown` (the FilesPage `MarkdownDocument` path) leaves anchors untouched — i.e. the negative control for "prevents default only when handled";
- FilesPage's `?path=…&line=…` entry → `mdMode='source'` + `focusLine` scroll, and `MarkdownDocument` forwarding `target.line` to `openTarget`;
- the sibling-project negative case (`/Users/me/work/prepdex-other/AGENTS.md:24` → `outside`), which the classic suite (`test/link-target.test.ts:35-37`) does have for the non-v6 resolver;
- the `file://` authority form that exposes F2.

The user's literal path (`/Users/huyaohua/huyh/work/prepdex/AGENTS.md:24`) is covered only by shape (the test root is a placeholder), but no root-specific logic exists, so this is a naming/coverage nit rather than a correctness gap.

## Checklist walkthrough (evidence)

- **Line-suffix parsing** — `splitLine` (`link-target.ts:76-83`) strips a trailing `:<digits>` with `line > 0` and `Number.isSafeInteger`; `:0` stays in the path (test line 53). Absolute path, relative path, and `file://` all go through it (`resolvePath` lines 65-70). External URLs are classified at line 43 **before** any split, so `https://example.com:8443/x` can never become a line number (test 42-48).
- **No 404 fallback** — `Markdown.tsx:75-79` only attaches a handler when `onLink` exists and only calls `preventDefault()` when `onLink(href)` returns true; `file-links.ts:19-31` returns true for `project` (navigate via `fileHref`), `outside` (error toast, no navigation), and `external` (new tab), and only `anchor` returns false. So no host-path click survives to the browser's default navigation.
- **Every screen has the handler** — transcript: `ChatScreen.tsx:404` → `TranscriptView.tsx:24,35` → `MessageView.tsx:10,16` → `Markdown`; Plan + report: `ChatScreen.tsx:481,487` → `TaskLedger.tsx:229,246`; member transcript: `ChatScreen.tsx:499` → `MemberChat.tsx:102` → `TranscriptView`; project report: `ProjectPage.tsx:761,1392`. `MemberChat` is the only member surface and it is wired.
- **FilesPage uses the shared resolver** — import at `FilesPage.tsx:5`; `MarkdownDocument` at 974-985 passes `resolveLink(href, root, baseDir)` and forwards `target.line` to `onOpenProject`; the page callback at 713 passes it to `openTarget(path, line)`, which sets `mdMode='source'` for a line (`FilesPage.tsx:296`) and `SourceText` scrolls to `focusLine` (`FilesPage.tsx:888-892`). The direct URL entry is intact: `readRequestedLocation` (`FilesPage.tsx:1059-1069`) → `pendingPath` (`156-158`) → effect (`388-395`) → `openTarget`; the acceptance URL therefore works on cold entry as well as by navigation.
- **FilesPage's own document links still work** — `MarkdownDocument` renders `<Markdown text={text} />` with no `onLink` (`FilesPage.tsx:988`), so the new handler is absent and the `fv-md` click handler (`FilesPage.tsx:970-985`) remains the only one; anchors still return without `preventDefault`. The refactor is line-aware as well, which is additive.
- **Passing `task` on Task report links** — `fileHref` emits `task=` only when a task id is supplied (`link-target.ts:59`); FilesPage reads it (`readRequestedLocation:1059`, worktree gate 185-189) and scopes `project.files.read/list` through `filesRoot`/`resolveTaskCwd`. Plan/report links therefore open the task worktree they were written in. If the worktree is no longer listed, FilesPage falls back to `main` with an explicit notice (188-189) rather than failing silently. No regression, and no path that previously opened `main` is forced into the worktree: the transcript handler deliberately passes `taskId=null` (`ChatScreen.tsx:108`), so chat stays on `main`.

## Notes (not findings)

- The working tree also contains changes unrelated to this task: `AGENTS.md` (article/wechat workflow), `.agents/skills/wechat-tech-article/`, `docs/design/workbench-v6/`, and zip artifacts. These are not part of the link-routing plan and should be kept out of this change's commit; they were not reviewed for this feature.
- Design boundary, consistent with the plan: `ChatScreen`/`ProjectPage` resolve against the project's `realPath`, so absolute paths under a task worktree (`~/.kaiming-worktrees/…`) land in `outside` and show the explicit toast even though FilesPage could read the same file with `task=`. Relative paths and main-project absolute paths are unaffected. The plan classifies project-outside paths as an explicit notice, so this is a limitation to be aware of, not a defect introduced by the `task` parameter.

## Addendum — post-fix re-review (F1/F2)

Scope: only the final resolver `kaiming/webapp/src/v6/files/link-target.ts` and the updated `kaiming/webapp/test/v6-link-target.test.ts` (read, not re-run).

- **F1 fixed.** `classifyRelative` now returns `{ kind: 'project', path: parts.length === 0 ? '.' : parts.join('/'), line }` (`link-target.ts:106`), so `./` at the root and `../` from a one-level directory keep an explicit root entry instead of an empty path. Covered by the new case at `test/v6-link-target.test.ts:33-36`.
- **F2 fixed.** `fileUrlPath` (`link-target.ts:127-134`) resolves the href with `new URL(value).pathname` and decodes it, so `file:///Users/…` and `file://localhost/Users/…` both become absolute paths; the trailing `:line` survives URL parsing and is split in `resolvePath`. Covered by `test/v6-link-target.test.ts:38-50` (localhost + line 7). I confirmed the URL semantics directly: `file:///…/AGENTS.md:24` and `file://localhost/…/a.md:7` keep `:24`/`:7` in `pathname`, `%20`/`%3A` are restored by `decodePath`, and bare `file://` / `file:///` resolve to `/` (outside notice) rather than an anchor. Dot-segment normalization still happens inside `classifyAbsolute`/`classifyRelative`, so no new escape route was opened.

Residual (both non-blocking, no source change requested):
- **N1 (P3, test nit):** the `fileUrlPath` `catch` fallback (unparseable URL → old slice-and-strip) is untested; only malformed values such as `file://[` reach it, and that fallback can still classify a relative remainder into the project. Malformed-input-only, no observed impact.
- **N2 (note):** `file://Users/me/…` (missing the third slash) is parsed as host `Users`, so the pathname becomes `/me/…` instead of `/Users/me/…`. It still lands in the explicit project-outside notice (no 404); only the path shown in the message differs. No action needed.

No residual blocking defects in the fix. Final verdict: **passed**.

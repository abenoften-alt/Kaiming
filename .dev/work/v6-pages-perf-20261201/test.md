# v6 其他页面与后端读路径优化 Test

- Task: `v6-pages-perf-20261201`
- Verdict: **passed**
- Tested: 2026-12-01, independent Test (working tree as implementation; HEAD `864d88a` as pre-change baseline)
- Environment: macOS arm64, Node v24.8.0, Vitest 3.2.7. Isolated workbench PID 48128 on `http://127.0.0.1:4183`, cwd `kaiming/`, data dir `/tmp/kaiming-perf-data` (copy). Real project `p-58ad582e022a` → `/Users/huyaohua/huyh/work/prepdex`. Port 4173 and the real data dir were not touched.

## Commands and results

| # | Command | Result |
|---|---|---|
| 1 | `cd kaiming && npx vitest run test/backlog-store.test.ts test/refs.test.ts test/backlog-rpc.test.ts test/server-read.test.ts` | **4 files / 74 tests passed** (3.29s) |
| 2 | `cd kaiming && npx tsc --noEmit` | exit 0, no errors |
| 3 | `npm --prefix webapp test -- --run` | **24 files / 161 tests passed** |
| 4 | `npm --prefix webapp run build` | success (265 modules, 1.64s); only the pre-existing >500 kB chunk warning |

No full server suite was run (focused profile); the four targeted files are the ones named by the acceptance.

## 1. Backlog read cost and event loop

### RPC on the isolated 4183 (new code)

`backlog.list` for `p-58ad582e022a` (`state=open`, `limit=200`, 37 items, 0 warnings):

- call 1: **5.1 ms** (server cache already populated by earlier page reads)
- calls 2–4: 10.4 ms / 4.4 ms / 4.2 ms
- concurrent `runtime.status` during a background `backlog.list`: **0.6 ms**
- `project.list` 98.0 ms, `project.worktrees` 56.1 ms, `task.list` 3.2 ms

### Cold read in a fresh process, same real backlog (`prepdex`)

Module-level cache is per process, so a fresh Node process gives the true cold parse. Same script, same data (41 items, 112 `规格` refs, 0 warnings):

| | cold `readBacklog` | second read | max event-loop tick gap |
|---|---|---|---|
| old `864d88a` | **6087.3 ms** | 6908.0 ms | **12996.7 ms** |
| new working tree | **7.9 ms** | 2.2 ms | **11.3 ms** |

Old code matches the previously measured 5.7 s class; new code is two orders of magnitude below the 500 ms bar and the timer keeps firing during the read (11.3 ms max gap vs ~13 s). Acceptance 1 satisfied.

## 2. `refExists` semantics (direct import, temp dirs outside the repo)

| input | result |
|---|---|
| `docs/spec.md` (readable regular file) | true |
| `docs/spec.md#不存在的标题` (heading absent) | **true** |
| `docs/missing.md` | false |
| `../outside.md` | false |
| `/etc/passwd` | false |
| `docs` (directory) | false |
| `jira:PROJ-12` | false |
| `"   "` | false |
| `docs/../docs/spec.md` (inside) | true |
| `docs/unreadable.md` (`chmod 000`) | false |

Heading presence does not affect existence; directories, invalid/absolute/outside and unreadable paths are false. Acceptance 2 satisfied.

## 3. Warning and write-validation compatibility (old vs new, byte-level JSON diff)

Fixture project with 6 items: missing file, existing file with missing heading, `../outside.md`, `/etc/passwd`, a directory ref, and a valid ref. Ran the same probe against `864d88a` and the working tree; `warnings`, `issues`, `specRefs`, second-read (cached) `warnings`, and write-rejection messages were **identical** (`diff` → IDENTICAL).

- `规格引用不存在：docs/missing.md` → line 5, id `B-1`
- `规格引用不存在：../outside.md` → line 17, id `B-3`
- `规格引用不存在：/etc/passwd` → line 23, id `B-4`
- `规格引用不存在：docs` → line 29, id `B-5`
- `docs/spec.md#不存在的标题` → no warning (file exists)
- `addItem` rejects `/etc/passwd`, `../outside.md`, `jira:PROJ-12`, blank ref; `updateItem` rejects `/etc/passwd` — same messages on both revisions.

Acceptance 3 satisfied.

## 4. Negative control (new tests on old `864d88a`)

Throwaway `git worktree` at `/tmp/v6perf-old` (detached `864d88a`), `kaiming/node_modules` symlinked, the new `test/backlog-store.test.ts` and `test/refs.test.ts` copied in, then:

`npx vitest run test/backlog-store.test.ts test/refs.test.ts` → **2 failed / 35 passed**

- `checks spec existence without starting Git for every reference` failed: `AssertionError: expected true to be false` at `expect(existsSync(marker)).toBe(false)` — the old implementation really started the fake Git once per spec ref and wrote the marker.
- `refExists > answers file existence...` failed: `TypeError: (0 , refExists) is not a function` — old code has no `refExists`.

Both failures are the intended failures, not incidental setup errors. Acceptance 6 satisfied. Worktree removed and `git worktree prune` run afterwards.

## 5. Browser observations (4183, Chromium tab, real session)

Scope was checked after a clean navigation to `/v6/project?project=p-58ad582e022a`.

Loaded state (actual DOM text):

- stats: `0想法`, `0设计中`, `36就绪`, `1实施中`, `4已完成`
- tabs: `待办 37`, `任务 1 进行中 · 共 9`, `模块 ` (module count empty while its file read is pending)
- `.v6p-direct` blocks: **0**; body text does **not** contain `直接工作`; no `没有正在直接工作的 Task。` empty block
- `.v6p-empty` notices: none

Loading state, captured by delaying `**/api/v1/rpc` 1200 ms and polling during load:

- stats: `…`, `…`, `…`, `…`, `…` — **never 0**
- task tab: `任务 ` (empty, not `0 进行中`)
- direct area while tasks were still loading: `直接工作 · 没有关联待办正在读取 Task…` (allowed by plan; disappears when loaded with no direct tasks)
- backlog placeholder: `正在读取待办…`

After removing the delay and reloading, the real values above returned. Acceptance 4 satisfied.

Inbox `/v6/inbox?project=p-58ad582e022a`:

- `.v6p-empty`: exactly `这个项目目前没有待答问题。`; page text contains that sentence **once**
- header meta: `prepdex · 0 件`
- footer still present once: `答复直接回到提问的成员；答复已收到和执行结果会分开显示。处理完这里，工作会自己继续。`

Acceptance 5 satisfied.

## 6. Docs and unrelated changes

- `docs/technicalnew/v6-rebuild.md` adds the read-path rules (`refExists`, no Git per ref, no multi-second event-loop block) and the loading/`…` presentation rules; `docs/technicalnew/validation.md` records the measurement and negative control. Consistent with observed behavior.
- `AGENTS.md` has an unrelated pre-existing edit (wechat-tech-article skill link) that is not part of this change; left untouched. No other unrelated source behavior change observed: the diff is limited to `refs.ts`, `backlog-store.ts`, two v6 pages, their two tests, and the docs.

## Boundary notes

- 4183 is the copied-data isolated instance; the user's 4173 process and the real `prepdex` data were not modified or restarted.
- RPC cold timing on the long-running 4183 was cache-warm (5.1 ms); true cold cost was measured in a fresh process against the same real backlog (7.9 ms). The old-code 6087 ms cold figure was measured the same way, so the comparison is like-for-like.
- The loading-state capture deliberately delayed all RPC responses; it did not modify page code or application state.

## 7. Post-review delta (final rerun)

Two UI error-state conditions changed after the first report:

- `ProjectPage.tsx` direct-work placeholder condition is now `tasksState.loading` (was `!tasksState.loaded`), so a failed `task.list` cannot leave `正在读取 Task…` forever.
- The “还没有待办” sentence now requires `backlog.loaded` (was `!backlog.loading`), so a failed backlog read does not show an empty-board sentence beside the error banner.

Reran the narrow checks on the final working tree:

| Check | Result |
|---|---|
| `cd kaiming && npx tsc --noEmit` | exit 0 |
| `npm --prefix webapp test -- --run` | 24 files / 161 tests passed |
| `npm --prefix webapp run build` | success (265 modules, `index-DirxmXhN.js`, 1.16 s; only chunk-size warning) |

Browser on 4183 with the rebuilt bundle (real `prepdex`, Chromium):

- Loaded: stats `0 / 0 / 36 / 1 / 4`, tabs `待办 37` + `任务 1 进行中 · 共 9`; `.v6p-direct` blocks **0**, body does not contain `直接工作`; no `.v6p-empty`.
- Loading (RPC delayed 1200 ms): five `…` stats, `正在读取待办…`, direct area `直接工作 · 没有关联待办正在读取 Task…` (allowed while tasks load); task tab blank, not `0 进行中`.
- **Failed `task.list`** (request aborted via CDP interception): banner `Failed to fetch重试`, `.v6p-direct` blocks **0**, no `正在读取 Task…` anywhere, task tab blank, stats still real `0 / 0 / 36 / 1 / 4`.
- **Failed `backlog.list`** (request aborted): banner `Failed to fetch重试`, stats `… / … / … / … / …`, no `还没有待办` sentence, no `正在读取待办…` after the error. (The direct block was briefly present because `task.list` was still in flight, which the placeholder rule allows.)

No behavior outside these two conditions changed in this delta. Final verdict remains **passed**.

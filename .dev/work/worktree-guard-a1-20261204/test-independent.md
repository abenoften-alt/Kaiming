# A1 独立测试报告 — Git 元数据写入与交付排除

日期：2026-12-04
基线：`eb7e9ef`（`perf: bound session history reads`）
范围：只读核验；未修改任何产品源码、测试或用户数据。本报告已按 2026-12-04 追加的 test-only 用例更新（`deliverable.test.ts` 新增 `isWalkedProjectFile` 直接断言），定向/全量计数为重跑结果。
结论：**passed**

---

## 1. 环境

| 项 | 值 |
|---|---|
| OS / arch | macOS darwin 25.5.0 / arm64 |
| Node | v24.8.0 |
| npm | 11.6.0 |
| git | 2.39.3 (Apple Git-146) |
| vitest | 3.2.7 |
| 工作区状态 | 仅 A1 的 4 个文件修改：`kaiming/src/runtime/{tool-guard,deliverable}.ts`、`kaiming/test/{tool-guard,deliverable}.test.ts`；另有未跟踪的 `.dev/work/worktree-guard-a1-20261204/` |
| 变更规模 | `git diff --stat`：4 files, 104 insertions(+), 6 deletions(-)（其中 `deliverable.test.ts` 52 insertions，含后续追加的 `isWalkedProjectFile` 用例） |

独立核验开始与结束时 `git worktree list` / `git status --short` 一致；仓库主工作区未被本次核验改动。

---

## 2. 定向测试

```text
cd kaiming && npx vitest run test/tool-guard.test.ts test/deliverable.test.ts test/worktree.test.ts
```

结果：

```text
Test Files  3 passed (3)
     Tests  43 passed (43)
Duration  7.25s
```

- `test/tool-guard.test.ts`：16 passed
- `test/deliverable.test.ts`：17 passed（含 linked worktree 用例与新增的 `isWalkedProjectFile` 直接断言）
- `test/worktree.test.ts`：10 passed

基线 817 → 821（新增 4 个用例）。此为追加 test-only 用例后的重跑结果；追加前为 42/42。

## 3. 全量测试

```text
cd kaiming && npm test
```

追加 test-only 用例后、隔离运行（不与其它命令并发）结果：

```text
Test Files  78 passed (78)
     Tests  821 passed (821)
     Errors   0
EXIT=0
Duration  44.54s
```

`test/deliverable.test.ts` 在该次全量中为 17 passed。计数与基线 817 → 821（新增 4 个用例）一致；本次运行未复现任何失败（包括 `test/git-commit-gate.test.ts` 的子模块用例）。

如实记录两侧异常，不隐藏：

1. 追加用例前，首次 `npm test` 与本报告的 `tsc --noEmit` 并发执行时，出现 `7 failed | 71 passed (78)`、`17 failed | 803 passed (820)`，并伴随 vitest 未处理错误 `[vitest-worker]: Timeout calling "onTaskUpdate"`（worker RPC 超时，属并发负载下的时序/超时失败）；该次输出被 `tail` 截断，未保留完整失败清单。随后在无并发负载下重跑全量即 78/78、820/820 全绿。
2. 追加用例后，主代理报告的隔离 `npm test` 为 `78 files / 1 failed / 820 passed`，失败为 `test/git-commit-gate.test.ts` 的 submodule 用例在全并行负载下超时；该文件单独运行为 31/31（本报告独立复跑亦为 `1 file / 31 tests passed`，13.34s）。本报告本次隔离全量为 78/78、821/821，未复现该 flake。

结论：子模块用例存在负载相关的时序不稳定（pre-existing，A1 未改该文件或子模块逻辑），不构成 A1 回归；但全量结果需按“可能 1 flake”记录。并发首跑同样不指向 A1 变更（A1 未触及失败上下文所在的 runner/thinking-level 相关文件）。

## 4. 类型检查

```text
cd kaiming && npx tsc --noEmit
```

- 退出码：**2**
- 诊断总数：12 条 `error TS`
  - 7 条：`test/web-i18n-keys.test.ts`
  - 5 条：`webapp/src/v6/i18n/catalog.ts`
- 过滤 `tool-guard` / `deliverable`：**0 条**（源码与测试均无诊断）

这 12 条均为已知 Web UI/i18n 诊断；两个诊断文件在 `git status` 中未被修改（仍为基线内容），与 A1 无因果关系。

---

## 5. 独立行为核验

方法：临时 vitest 探针 `kaiming/test/zz-a1-independent.test.ts`（未修改任何产品文件；运行后已删除），直接调用 `projectBoundaryBlockReason`、`snapshotDelivery`、`projectFilePaths`，并构造真实 git 仓库与真实 linked worktree。已核对 `createFileBoundaryGuard` 在 `tool_call` 中调用同一 `projectBoundaryBlockReason` 并把非空 reason 映射为 `{ block: true }`（`tool-guard.ts:230-236`），故直接调用覆盖真实拦截路径。

```text
cd kaiming && npx vitest run test/zz-a1-independent.test.ts
→ Test Files 1 passed (1)
  Tests 4 passed (4)
```

| # | 检查 | 输入 | 结果 |
|---|---|---|---|
| 1 | 真实 git 仓库内 write 拒绝 | `.git/hooks/pre-commit` | 拒绝，reason 匹配 `/Git metadata/i` |
| 2 | edit 拒绝 | `.git/hooks/pre-commit`、`.GIT/config`、`pkg/.git/config`、`./.git/config` | 全部拒绝 |
| 3 | 绝对路径 | `<repo>/.git/config` | 拒绝 |
| 4 | 符号链接指向 .git | `meta -> .git`，写 `meta/config` | 拒绝（经 realpath 解析后仍识别 `.git` 段） |
| 5 | 只读工具不误拦 | `read` / `ls` / `find` / `grep` 指向 `.git/config`、`read .git/HEAD` | 全部 `undefined` |
| 6 | 普通点文件不误拦 | `write .gitignore`、`write .github/workflows/ci.yml` | `undefined` |
| 7 | 归一化不误拦 | `write .git/../keep.txt`、`write keep.txt` | `undefined` |
| 8 | 真实 linked worktree 根 `.git`（确认为文件） | `write .git`、`edit .git`、`write .git/anything` | 全部拒绝；`read .git` 不拒绝；`write delivery.txt` 不拒绝 |
| 9 | linked worktree 交付快照 | 真实 `git worktree add` 后写 `delivery.txt` | `projectFilePaths` 不含 `.git`；`snapshotDelivery.paths` 含 `delivery.txt`、`a.ts`，不含 `.git` |
| 10 | 交付遍历按名称排除 | `.GIT/config`、`NODE_MODULES/pkg.js`、`.DEV`（文件）、`.dev/work/note.md` | 均不在 `projectFilePaths` |
| 11 | 交付遍历保留正常名称 | `.github/workflows/ci.yml`、`.gitignore`、`a.ts` | 均在 `projectFilePaths` |
| 12 | 脏基线/范围检查同一跳过规则（追加的 test-only 用例） | `isWalkedProjectFile(cwd, '.GIT/config')` / `.github/workflows/ci.yml` / `a.ts` | 分别为 `false` / `true` / `true`；已随定向测试重跑（`deliverable.test.ts` 17/17） |

说明：本机文件系统大小写不敏感，`.DEV`（文件）与 `.dev`（目录）不能共存于同一个临时项目，故第 10 项拆成两个临时根分别断言；产品逻辑（`skipName` 统一 `toLowerCase`）在两处均生效。第 12 项是追加用例后补测，独立用基线源码复跑确认旧实现返回 `true`（见第 6 节）。

## 6. 负向对照（旧行为验证）

方法：用 `git show eb7e9ef:kaiming/src/runtime/{deliverable,git-delivery,tool-guard}.ts` 取出基线源码到 `/tmp/a1-baseline-probe`，在相同输入（同样构造真实 linked worktree、同样大写名称、同样 write 调用）下用 Node 类型剥离直接运行。旧源码实测输出：

```json
{
  "linkedRootGitIsFile": true,
  "oldProjectFilePathsLinked": [".git", "a.ts", "delivery.txt"],
  "oldSnapshotLinkedPaths": [".git", "a.ts", "delivery.txt"],
  "oldWalkPaths": [".DEV", ".GIT/config", ".github/workflows/ci.yml", "NODE_MODULES/pkg.js", "a.ts"],
  "oldGuardWriteGitHook": null,
  "oldGuardWriteUpperGit": null,
  "oldGuardWriteNestedGit": null,
  "oldGuardWriteLinkedPointer": null,
  "oldGuardReadGitHead": null
}
```

（`null` 表示 `projectBoundaryBlockReason` 返回 `undefined`，即放行。）

为什么这些是 A1 的已知坏输入、在旧代码上必然失败：

1. **linked worktree 根 `.git` 是文件**。旧 `collect` 只在 `entry.isDirectory()` 分支检查 `SKIP_DIRS`；文件型 `.git` 会走 `entry.isFile()` 被推进路径列表。旧输出 `oldSnapshotLinkedPaths` 明确含 `.git`，新断言 `not.toContain('.git')` 在旧代码上必失败。
2. **`.GIT` / `NODE_MODULES` 大写目录**。旧 `SKIP_DIRS.has(entry.name)` 大小写敏感且只对目录生效，旧输出含 `.GIT/config`、`NODE_MODULES/pkg.js`，新断言必失败。
3. **`.DEV` 文件**。旧规则只跳过同名目录，文件型 `.DEV` 被旧输出收录，新断言必失败。
4. **write/edit 写 `.git`**。旧 `projectBoundaryBlockReason` 只判断“是否在项目内”，`.git/hooks/pre-commit`、`.GIT/config`、`pkg/.git/config`、linked 根 `.git` 全部返回 `undefined`；新断言要求 reason 匹配 `/Git metadata/`，在旧代码上必失败。
5. **`isWalkedProjectFile` 直接断言**。追加用例要求 `.GIT/config` 为 `false`。旧实现 `path.split('/').some((segment) => SKIP_DIRS.has(segment))` 大小写敏感，`.GIT/config` 不命中 `.git`，文件存在时 `isObservedFile` 返回 `true`。独立用基线源码实测：`{"GIT":true,"github":true,"a":true}`，故新断言在旧代码上必失败；`.github/...` 与 `a.ts` 的 `true` 断言则防止过度排除。
6. 两版都放行 `read .git/HEAD`，证明 A1 只收紧写入，读取行为未被改变（与 Plan 一致）。

因此新增测试不是“同义反复”：去掉 `gitMetadataSegment`、只保留目录分支的旧 `SKIP_DIRS` 逻辑，或让 `isWalkedProjectFile` 继续大小写敏感，上述用例即失败。

---

## 7. 代码审阅要点（只读）

- `tool-guard.ts`：`gitMetadataSegment` 在 `inside(target, root)` 之后、仅对 `WRITE_FILE_TOOLS = {write, edit}` 生效；段比较 `toLowerCase() === '.git'`，因此 `.GIT`、`.Git` 也拒绝，而 `.gitignore`、`.github`、`foo.git` 不受影响。`normalize()` 先做输入归一化与 realpath 祖先解析，所以 `..`、绝对路径和指向 `.git` 的符号链接都按落点判断。
- `deliverable.ts`：`collect` 在路径拼接前对每个 entry 名称统一 `skipName`，文件与目录同一规则；`isWalkedProjectFile` 复用 `skipName`，脏基线/范围检查与交付遍历一致。
- 差异仅 4 个文件，无残留 `SKIP_DIRS`/旧符号引用（全仓 grep 仅命中新定义与调用点）。

## 8. 未覆盖 / 范围外

- `bash` / `powershell` 仍可写 `.git`：本 Plan 明确仅收紧原生 `write`/`edit`，shell 由 OS 沙箱的 `.git` 只读约束负责；本报告未在真实 Linux `bwrap` 下复跑该沙箱路径。
- `read`/`grep` 读取 `.git` 仍允许（设计如此，非缺口）。
- Windows 路径语义未验证（模块注释声明本工作台运行于 POSIX）。
- 大小写不敏感系统上的过度排除（如 `.GIT` 目录不再作为交付）按 Plan 风险条目接受，未视为缺陷。
- 未做性能基准；`collect` 新增的每 entry 一次 `toLowerCase`/Set 查找在 821 测试规模下未见退化（追加用例后全量 44.54s，与早前 82.76s 同量级，差异主要来自机器负载/缓存）。
- 观察（非本次改动）：主仓 `git worktree list` 中存在已有的 prunable 条目 `/private/tmp/kaiming-baseline`（detached `e46849f`），早于本次核验，未被触碰或清理。

---

## 9. 清理

- 删除临时探针 `kaiming/test/zz-a1-independent.test.ts`（`git status` 已不再显示）。
- 删除 `/tmp/a1-baseline-probe`、`/tmp/a1-baseline-iswalked`、`/tmp/a1-npm-test{,2}.log`、`/tmp/a1-typecheck.log`。
- 未修改任何产品源码、测试用例、git worktree 或用户项目数据。

---

## 10. 结果

**passed**

A1 的两个缺口（原生 write/edit 可写 Git 元数据；交付快照把 linked worktree 的 `.git` 文件/大写同义目录当交付，以及 `isWalkedProjectFile` 的脏基线路径检查）在当前代码上均已关闭；正常文件、`.gitignore`、`.github/**` 未被误拒/误排除；基线负向对照证明新测试（含追加的 `isWalkedProjectFile` 断言）对旧行为确实失败；追加用例后定向 43/43、全量 821/821 通过，类型检查 12 条诊断全部为未改动的 Web UI/i18n 既有问题，改动文件无诊断。全量存在已知的 `git-commit-gate` 子模块用例负载 flake（本报告未复现；该文件单独 31/31），不指向 A1。A2a/A2b/A3 未实现，符合本次范围。

# Independent review — A1（Git 元数据写入与交付排除）

Reviewer: independent Review（未读取开发聊天；仅依据 `plan.md`、代码、测试与实际输出）
Date: 2026-12-04
Baseline: `eb7e9ef`
Verdict: **passed**（无阻塞问题）

## 审查范围

`git diff eb7e9ef` 仅两个源码文件与两个测试文件：

- `kaiming/src/runtime/tool-guard.ts` — write/edit 拒绝解析后路径含 `.git` 段。
- `kaiming/src/runtime/deliverable.ts` — `SKIP_DIRS` → 按名称、大小写不敏感的 `SKIP_NAMES`，目录与文件同规则；`isWalkedProjectFile` 复用。
- `kaiming/test/tool-guard.test.ts`、`kaiming/test/deliverable.test.ts` — 新增 3 个用例。

A2a/A2b/A3 未进入 diff。

## Findings

无阻塞 finding（P0–P2 均为 0）。

以下逐项核验结论：

1. **write/edit 的 `.git` 段检查**：`projectBoundaryBlockReason` 在 `inside(target, root)` 之后、用 `normalize`（realpath + 祖先解析）后的绝对路径按 `sep` 切段，段经 `toLowerCase()` 等于 `.git` 即拒绝；只对 `WRITE_FILE_TOOLS = {write, edit}` 生效；`read/ls/find/grep` 不受影响。错误文本指向 Git 元数据，私有目录检查仍在前面，未改优先级。
   - 实测覆盖（真实实现、临时项目 + 真实 `.git` 目录）：`.git/config`、`.git/`、`.git/.`、`./.git/config`、`pkg/./.git/config`、`pkg/../.git/config`、`.GIT/config`、`.Git/config` 均 BLOCK；经符号链接 `meta -> .git` 的 `meta/config` 与不存在的 `meta/newfile` 均 BLOCK；`.gitignore`、`.github/x`、`.git-new/x`、`src/.gitattributes` 均 ALLOW。macOS 上 `.git ` 尾随空格不会别名到 `.git`（实测 realpath 不存在），不构成绕过。
   - 主仓 / linked worktree 根 `.git` 文件 / 子模块与嵌套仓库 `.git`（目录或 `gitdir:` 指针文件）都只按名称命中，规则与类型无关；linked worktree 的 `.git` 文件与嵌套 `pkg/.git/config` 都在项目边界内，故命中。项目边界外的真实 gitdir 仍由既有“outside the project”拒绝。
2. **交付排除**：`collect` 对每个 entry 先 `skipName`，再判目录/文件，目录和文件（含 linked worktree 的 `.git` 指针文件）同名同规则；大小写不敏感。`isWalkedProjectFile` 用 `path.split('/').some(skipName)`，与遍历规则一致。`designDeliveryPaths` 仍从 `.dev/product`、`.dev/technical` 直接进入，不受 `.dev` 名称跳过影响。
3. **linked worktree 测试真实性**：实测 `git worktree add` 生成的 `.git` 是 regular file（内容 `gitdir: ...`）；`git check-ignore --stdin` 对该 `.git` 返回“未忽略”，因此修复前它确实会进入 `snapshot.paths`，该断言是真负向控制。
4. **期望值来源**：期望值来自 Plan 契约（拒绝/允许路径清单、`.git` 指针不进交付）与已知坏输入，不是从当前实现输出反推；正向断言（`.gitignore`、`.github/**`、`delivery.txt`）同时防止误跳过。
5. **负向控制会失败于修复前**：把 `eb7e9ef` 的两个源码文件（及 `git-delivery.ts`）取到临时目录、配当前新测试运行，结果恰好 3 个新用例失败、其余 29 个通过：`.GIT/config` 进入 `projectFilePaths`、linked worktree 的 `.git` 进入 `snapshot.paths`、write/edit 返回 `undefined` 而非 `/Git metadata/`，失败原因与意图一致。

## 实际运行证据

- `npx vitest run test/tool-guard.test.ts test/deliverable.test.ts` → 2 files / 32 tests passed（首轮）；补测后 `test/worktree.test.ts` 一并 → 3 files / 43 tests passed。
- 修复前源码 + 新测试（临时目录）→ 首轮 3 failed / 29 passed，失败点即 `.GIT/config`、linked `.git`、`.git` 写入；补测后 4 failed / 29 passed，新增失败为 `isWalkedProjectFile('.GIT/config')` 返回 true。
- `npx vitest run`（全量）→ 819/820 passed；唯一失败是 `test/git-commit-gate.test.ts:177` 的 5s 超时，单独重跑该文件 31/31 passed（并行负载导致的既有时限抖动，与 A1 无关）。
- `npx tsc --noEmit` → exit 2，12 条诊断全部在 `webapp/src/v6/i18n/catalog.ts`（5）与 `test/web-i18n-keys.test.ts`（7），与 `eb7e9ef` 一致的既有问题；两个改动源码文件与两个测试文件无诊断。

## 非阻塞备注

1. ~~`isWalkedProjectFile` 的同一名称规则没有直接断言。~~ **已关闭（2026-12-04 补测）**：`deliverable.test.ts` 新增 “uses the same skip names for dirty-baseline path checks”，断言 `isWalkedProjectFile(cwd, '.GIT/config') === false`、`.github/workflows/ci.yml` 与 `a.ts` 为 true；修复前源码下该用例失败（返回 true），是有效负向控制，且无源码改动。
2. `docs/technicalnew/validation.md` 尚无 A1 证据条目（Plan“文档影响”与 `implementation.md` 均标注待补）；属文档收尾，不影响代码正确性。
3. 错误文本固定以 `.git` 结尾（例如段为 `.GIT` 时提示 “is inside Git metadata (.GIT); ... may not modify .git”），语义正确，仅措辞不完全对齐实际大小写。
4. `plan.md` 中“bash 由 OS 沙箱 `.git` 只读约束负责”对 settler（`workspace-write-git`，gitdir 可写、仅 hooks 只读）并不严格成立；本轮明确不合并 bash 与 write/edit 两层机制，属 A2 范围，不计入 A1。

## 结论

A1 在本轮范围内行为正确、无越权扩大、负向控制真实失败于修复前；`passed`。

# 开发自查 — A1

## 定向

```text
npx vitest run test/tool-guard.test.ts test/deliverable.test.ts test/worktree.test.ts
→ 3 files / 43 tests passed

覆盖：

- `.git/hooks/pre-commit`、`.GIT/config`、`pkg/.git/config`、根 `.git` 文件：write/edit 拒绝。
- `.gitignore`、`.github/workflows/ci.yml`：write 允许。
- `read .git/HEAD`：允许，确认只收紧写入。
- 真实 linked worktree：`snapshotDelivery` 包含 `delivery.txt`，不包含 `.git`。
- `.GIT/config`、`NODE_MODULES/pkg.js`、`.DEV` 文件：`projectFilePaths` 排除；`.github` 保留。

## 全量

```text
npm test
→ 78 files / 1 failed / 820 passed (821)
  failure: test/git-commit-gate.test.ts submodule case hit its 5s timeout under full parallel load
npx vitest run test/git-commit-gate.test.ts
→ 31/31 passed
```

A1 新增 4 个用例，基线 817 → 821。开发全量首跑在 `git-commit-gate` 的既有 submodule 用例上出现并行负载超时；该文件单独运行 31/31，全绿。独立 Test 隔离重跑全量 **78 文件 / 821 用例通过**，同一用例也通过，确认是既有并行负载抖动，不是 A1 行为失败。

## 类型检查

```text
npm run typecheck
→ exit 2（既有 12 个 Web UI/i18n 测试诊断）
```

过滤 `src/runtime/tool-guard.ts`、`src/runtime/deliverable.ts`、对应测试后无诊断。

## 负向控制

- 若去掉 `gitMetadataSegment`，`.git` 写入用例返回 `undefined`，测试失败。
- 若只在目录分支跳过名称，linked worktree 的 `.git` 文件进入 `snapshot.paths`，测试失败。
- `.gitignore`/`.github` 正向断言防止把“以 .git 开头”误判为元数据。
- `isWalkedProjectFile` 直接断言 `.GIT/config` 为 false；旧代码把它当可观察文件，测试失败。

## 未覆盖

- 未在真实 Linux `bwrap` 下复跑 `.git` 写入；该路径由现有 OS 沙箱测试覆盖，A1 只改 native write/edit 的路径边界。
- 未改 `read`/`grep` 读取 `.git` 的行为。

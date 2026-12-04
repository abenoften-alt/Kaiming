# Implementation — A1

## Changed

| Path | Purpose |
|---|---|
| `kaiming/src/runtime/tool-guard.ts` | write/edit 解析后的路径含 `.git` 路径段（大小写不敏感）时拒绝；read/ls/find/grep 不受影响；不解析 gitdir |
| `kaiming/src/runtime/deliverable.ts` | `SKIP_DIRS` 改为按名称的 `SKIP_NAMES`，目录和文件都跳过，大小写不敏感；`isWalkedProjectFile` 复用同一规则 |
| `kaiming/test/tool-guard.test.ts` | `.git/hooks`、`.GIT/config`、嵌套 `.git`、根 `.git` 文件负向；`.gitignore`/`.github` 正向；read 不拦截 |
| `kaiming/test/deliverable.test.ts` | linked worktree `.git` 指针不进入交付；`.GIT`/`NODE_MODULES`/`.DEV` 大小写名称排除；`.github` 保留 |

## Behavior

- 成员原生 `write`/`edit` 不能写主仓、linked worktree 指针文件、子模块或嵌套仓库的 `.git`。
- 读取 `.git` 仍由普通文件工具执行；本轮不扩大 read 限制。
- 交付快照不再把文件型 `.git`、目录型 `.git`、`node_modules`、`.dev` 当成交付；`.github`、`.gitignore` 不受影响。
- `isWalkedProjectFile` 与交付遍历使用同一名称规则，脏基线不会记录 Git 元数据。

## Tests changed

- `test/tool-guard.test.ts` 新增 1 个正负向用例。
- `test/deliverable.test.ts` 新增 3 个用例，其中一个使用真实 linked worktree，一个直接覆盖 `isWalkedProjectFile`。

## Plan deviations

无。A2a/A2b/A3 未进入本次实现。

## Document impact

- `agents-and-tools.md` 的交付排除描述与实现现已一致；无需改变契约。
- `validation.md` 待补 A1 证据。

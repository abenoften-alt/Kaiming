# A1：Git 元数据写入与交付排除

日期：2026-12-04
基线：`eb7e9ef`
验证档：`broad`（文件权限边界 + 全项目交付绑定）
状态：已完成实现、独立 Review PASS、独立 Test PASS；A2a/A2b/A3 未开始。

## 目标

补上两个会影响所有 Worktree Task 的安全/交付缺口：

1. 成员的原生 `write`/`edit` 不能写入任何 Git 元数据 `.git`（主仓、linked worktree 的 `.git` 文件、子模块/嵌套仓库），即使目标在成员文件边界内。
2. 交付快照按路径名排除 `.git`、`node_modules`、`.dev`，文件或目录都排除；linked worktree 的 `.git` 指针文件不能再进入 `deliveryState.paths`。

这是 A 组的第一项。A2a/A2b/A3 不在本次范围。

## 范围

- `kaiming/src/runtime/tool-guard.ts`
  - 新增 write/edit 的路径段检查：解析后的路径任一段等于 `.git`（大小写不敏感）即拒绝。
  - 保持 `read`/`ls`/`find`/`grep` 可读 `.git`；不解析 `gitdir:`，linked gitdir 本来在工作区边界外。
  - 错误原因明确指向 Git 元数据，不改私有目录优先顺序。
- `kaiming/test/tool-guard.test.ts`
  - 正向：`.gitignore`、`.github/...`、普通源码可写。
  - 负向：`.git/hooks/pre-commit`、`.GIT/config`、嵌套 `pkg/.git/config`、linked worktree 根 `.git` 文件都必须拒绝；`read` 同一路径不拒绝。
- `kaiming/src/runtime/deliverable.ts`
  - 目录/文件遍历入口按小写名称跳过 `.git`、`node_modules`、`.dev`；覆盖文件型 `.git`。
  - `isWalkedProjectFile` 使用同一名称集合，避免基线/范围检查把 Git 元数据当交付。
- `kaiming/test/deliverable.test.ts`
  - 用真实 linked worktree 造 `.git` 指针文件，断言 `snapshotDelivery` 只含真实交付文件。
  - 增加大小写名称的遍历断言，确保普通 `.github`、`.gitignore` 不被误跳过。

## 不做

- 不实现 A2a 的合流锁、landing、`.dev` 提交门禁。
- 不实现 A2b 的清理/启动对账。
- 不改 `read`/`grep` 访问 `.git` 的权限。
- 不新增 `KAIMING_WORKSPACE_SLOT` 或新 workspace 状态。
- 不修改任何用户项目、Worktree、Task 数据。

## 验收

- `write`/`edit` 指向 `.git` 或 `.GIT` 路径段时被拒绝，错误说明为 Git 元数据；`read` 同一路径仍可执行。
- 普通文件、`.gitignore`、`.github/**` 写入不被误拒。
- linked worktree 的 `.git` 文件不出现在 `snapshotDelivery(...).paths`；普通交付文件仍出现。
- `.GIT` / `NODE_MODULES` / `.DEV` 在交付遍历中按名称排除；`.github`、`.gitignore` 保留。
- 定向测试、全量服务端测试与类型检查通过。

## 验证

```bash
cd kaiming
npx vitest run test/tool-guard.test.ts test/deliverable.test.ts test/worktree.test.ts
npm test
npm run typecheck
```

`broad` 原因：文件权限边界和交付绑定是共享安全/完成契约；全量服务端测试用于确认没有放宽其他角色或交付路径。

## 风险

- 大小写不敏感跳过在大小写敏感系统上会多排除 `.GIT` 等名称；这些名称不应作为正常交付，接受。
- 只拦 `write`/`edit`，`bash` 仍由 OS 沙箱的 `.git` 只读约束负责；不在本轮合并两层机制。
- 真实 linked worktree `.git` 测试依赖本机 git；测试用临时仓库，不接触工作区。

## 文档影响

- `docs/technicalnew/agents-and-tools.md` 已声明交付排除 `.git`、`.dev`、`node_modules`，本次使实现与文档一致。
- `docs/technicalnew/validation.md` 增加 A1 证据条目。
- 若最终发现需要新的权限措辞，只改受影响的 G1/交付说明，不扩展角色边界。

## 批准

用户已确认 A 组及 A1 方向，要求先出 Plan 再实施；本 Plan 作为 A1 实施依据。

# 测试：active worktree 范围核对与缓存绑定

## 定向

- `git-commit-gate.test.ts` 新增：worktree Task 的 `get`/`update` `scopeCheck` 为 `['src/out.ts']`；主项目 `main-dirty.ts` 不计入。修复前 get/update 会读取主项目，结果为 `declared:null` 或错误范围。
- `registry.test.ts` 扩展：`fileBoundaryRoot` 从 A 到 B 必须分别重建实例；相同 root 复用。
- `runtime.test.ts` 扩展：同一 Reviewer 读取 worktree 文件成功，读取独立 outside 目录和主项目根都失败；主项目内容不进入会话。

## 全量

- `npx vitest run test/git-commit-gate.test.ts test/registry.test.ts test/runtime.test.ts` → 3 文件 / 100 用例通过。
- `npm test` → 77 文件 / 808 用例通过。
- `npm --prefix kaiming/webapp run typecheck` 通过。
- `npm --prefix kaiming run typecheck` 仍有 12 个既有 Web UI/i18n 测试诊断，未改动这些文件；本次改动的 runner/tools/registry 无诊断。

## 边界

- 修复生效需重启工作台。
- `inspect` 的 active worktree 观察仍是后续功能；当前 Chief 可用 bash 观察。
- `rebindProject` 的 RPC 入口已由 `projectRebindGaps` 挡住未结束 Task 和未停稳输入；未改 store 内部方法。

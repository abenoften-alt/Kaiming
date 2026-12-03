# active worktree 的范围核对与缓存绑定

日期：2026-12-03
基线：`46fa06e`，上一轮成员文件边界修复之后。

## 问题

同一“active worktree 仍按主项目 cwd 处理”的根因还有三处：

- `delegation-tools.ts` 构建派发信封的 `scopeLine`；
- `task(op=update)` 返回的 `scopeCheck`；
- `task(op=get)` 返回的 `scopeCheck/scopeCheckText`。

它们都调用 `scopeCheckFor(context.cwd, ...)`，在 worktree Task 中查主项目 git 状态，会漏报 worktree 越界或误算主项目脏文件。另有两个加固点：

- `SessionRegistry` 复用 Pi 实例的 `bindingHash` 未包含 `fileBoundaryRoot`，Task workspace 状态变化后可能复用旧 guard；
- 成员读取主项目根尚未有负向断言。

## 范围

- `kaiming/src/tools/delegation-tools.ts`
- `kaiming/src/tools/task-tools.ts`
- `kaiming/src/runtime/registry.ts`
- `kaiming/src/runtime/runner.ts`
- 测试：`kaiming/test/git-commit-gate.test.ts`、`registry.test.ts`、`runtime.test.ts`
- 文档同步：`agents-and-tools.md`、`gap-register.md`、`validation.md`

## 不做

- 不给 Chief `inspect` 增加 `taskId`；这是后续功能，不阻塞本次同源 bug。
- 不改 `rebindProject`；RPC 入口已由 `projectRebindGaps` 拒绝未结束 Task 和 queued/processing/interrupted 输入，store 内部方法没有模型入口。
- 不扩大成员可读根到主项目；负向测试锁死。

## 验收

- active worktree 中 `task(op=get)` 和 `task(op=update)` 的 `scopeCheck` 来自 worktree，不包含主项目脏文件。
- 派发信封的 Scope 行使用同一 Task cwd。
- `fileBoundaryRoot` 变化会使 `SessionRegistry` 重建实例。
- 成员仍不能读取主项目根或 worktree 外文件。
- 定向与全量测试通过。

## 验证档

`focused`：三个调用点使用现有 helper，外加 registry 键位测试；不需要迁移或页面 E2E。

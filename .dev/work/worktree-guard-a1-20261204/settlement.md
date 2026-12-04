# 结算 — A1：Git 元数据写入与交付排除

日期：2026-12-04
基线：`eb7e9ef`
结论：**completed**

## 实际改变

- `kaiming/src/runtime/tool-guard.ts`：write/edit 解析后的路径任一段为 `.git`（大小写不敏感）即拒绝；read/ls/find/grep 不变；不解析 `gitdir:`。
- `kaiming/src/runtime/deliverable.ts`：`SKIP_DIRS` 改为按名称的 `SKIP_NAMES`，目录与文件都跳过 `.git`、`node_modules`、`.dev`；`isWalkedProjectFile` 复用同一规则。
- `kaiming/test/tool-guard.test.ts`：1 个正负向用例，覆盖 `.git`/`.GIT`/嵌套/linked 根 `.git`、`.gitignore`/`.github` 放行、read 不拦截。
- `kaiming/test/deliverable.test.ts`：3 个用例，覆盖真实 linked worktree `.git`、名称大小写、`isWalkedProjectFile` 直接断言。
- `docs/technicalnew/validation.md`：增加 A1 证据条目。

## 验证

- 开发定向：3 文件 **43/43**。
- 独立 Test：隔离全量 **78 文件 / 821 用例通过**；`git-commit-gate` 单独 31/31。
- 开发全量首跑：`78 文件 / 1 failed / 820 passed`，失败为既有 `git-commit-gate` submodule 用例全并行 5s 超时；独立重跑未复现。已在 test.md 与独立报告如实记录。
- 类型检查：`tsc --noEmit` 退出 2，既有 12 条 Web UI/i18n 诊断；改动文件 0 条。
- 基线 `eb7e9ef` 负向对照：旧代码把 `.GIT/config`、linked `.git` 收入路径且 `.git` 写入放行；新增断言在旧行为上失败。

## 独立结论

- Review：**passed**，无 P0–P2；非阻塞备注仅剩 `.GIT` 错误文本措辞和 A2 范围的 settler/bash 观察。
- Test：**passed**；报告 `.dev/work/worktree-guard-a1-20261204/test-independent.md`。

## 文档

- `agents-and-tools.md` 已声明交付排除 `.git`/`node_modules`/`.dev`，本次实现与契约一致，无需改契约。
- `validation.md` 已加入 A1 条目。

## 未做 / 边界

- A2a（合流事务 + `.dev` 提交门禁）、A2b（回收闭环 + 启动对账）、A3（成员 Session 收口 + rebind）未开始。
- 只收紧原生 write/edit；bash 的 `.git` 约束仍由 OS 沙箱负责。
- 不接受“只改目录跳过”或“只改文档”来替代本结论。

## 完成条件

- Plan：`.dev/work/worktree-guard-a1-20261204/plan.md`
- 独立 Review：`review.md`
- 独立 Test：`test-independent.md`
- 证据：`test.md`、`implementation.md`
- 提交：A1 代码、测试、验证记录和本任务记录一并提交后完成。

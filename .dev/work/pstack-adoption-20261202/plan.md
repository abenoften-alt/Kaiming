# P1-lite：吸收 pstack 提示词纪律并登记 P2 合流待办

- Task: `pstack-adoption-20261202`
- Kind: `document`（无代码验证档，`requiresTest=false`）
- Owner: 本次文档交付；独立 Review 后结算
- Baseline: `c3b34e5`

## 目标

吸收 pstack 中与 Kaiming 当前架构匹配的软工程纪律，不引入 Slash 命令、Skill 路由、外部 Todo/TSV、Swarm、角色或新协议：

1. `developer.md`：Bug 复现优先、Refactor 特征测试优先、Perf 基线优先、同一假设连续两次失败即停止叠加补丁并质疑前提。
2. `reviewer.md`：增加“先做减法”的审查视角，限定为非阻断启发式；Reviewer 无 bash/LSP，不要求它证明跨文件调用关系。
3. `chief.md`：对 broad/模糊输入先做一小段问题、边界、明确不做项的重述；简单、已定问题不增加仪式。
4. `settler.md`：仅当 Plan 或已验证报告记录了确认过的取舍/未选方案时，写 1～3 行；没有则省略，不虚构。
5. `docs/install.md` 与 `docs/install.en.md`：同步角色模型搭配建议；不引入跨厂商 family 分类器，也不要求跨 provider。
6. `docs/technicalnew/gap-register.md`：把 `branch_kept` 受控合流登记为 P2 待办/待设计，不开始实现。

## 范围

允许修改：

- `docs/technicalnew/prompts/developer.md`
- `docs/technicalnew/prompts/reviewer.md`
- `docs/technicalnew/prompts/chief.md`
- `docs/technicalnew/prompts/settler.md`
- `docs/install.md`
- `docs/install.en.md`
- `docs/technicalnew/gap-register.md`
- `docs/technicalnew/validation.md`（仅追加本次证据）
- `.dev/work/pstack-adoption-20261202/`（Plan、实现、Review、结算）

不做：

- 不改角色工具、权限、状态机、数据库、消息协议或模型解析。
- 不新增 `workKind`、`modelOverride`、OAuth、跨厂商分类器、Settings 提示或任何代码。
- 不改 UI；顶部项目导航的 `+ 项目 / − 项目` 简化另立 focused Task。

## 验收

1. 四个提示词正文为英文，改动落在注入正文内，`npm --prefix kaiming run check:prompts` 通过。
2. `docs/install.md` 与 `docs/install.en.md` 都出现同义的“角色模型搭配建议”，且不要求跨 provider。
3. `settler.md` 的取舍记录明确“无则不写、不得虚构”。
4. `gap-register.md` 的 P2 待办明确：Host 独占 `.git` 合流、集成分支/Worktree、冲突 abort、组合树重新独立 Review/Test、失败回滚、项目级锁；不授予 developer `.git` 写权限，不让 settler 充当合流角色。
5. 独立 Review 对上述文档交付给出结论；不声称模型行为已运行验证。

## 验证

- `npm --prefix kaiming run check:prompts`（静态门禁，不是独立 Test）。
- 独立 Review 阅读实际 diff、`install` 中英镜像一致性与 P2 待办边界。
- 不运行全量测试、浏览器 E2E 或真实模型；文档 Task 无验证档。
- 提示词按进程缓存，运行中的工作台需重启后才使用新正文；本次只记录该事实，不重启生产工作台。

## 风险

- 提示词新增规则可能让成员更保守，需后续真实模型运行观察；本次不把静态检查当成行为已验证。
- P2 只是待办，不代表合流能力已实现；当前 `branch_kept` 仍需手工合流。

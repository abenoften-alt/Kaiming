# P1-lite Settlement

- Task: `pstack-adoption-20261202`
- Kind: `document`; no code verification profile; `requiresTest=false`
- Plan: `.dev/work/pstack-adoption-20261202/plan.md`
- Implementation: `.dev/work/pstack-adoption-20261202/implementation.md`
- Independent Review: `.dev/work/pstack-adoption-20261202/review.md` — `PASS`; re-check after five wording fixes also `PASS`
- Baseline: `c3b34e5`
- Delivery commit: this settlement's commit; after it the working tree is clean

## 已落地

- `developer.md`：新增 `Task-shape rules`——Bug 先复现、Refactor 先特征测试、Perf 先基线、同一假设两次失败即停止叠加补丁。
- `reviewer.md`：新增 `Subtract before adding`——在明显可见范围内检查单调用者包装层、不可达路径、重复契约/状态、只复述代码的注释/脚手架；仅接口或实质维护风险阻塞，风格不阻塞。
- `chief.md`：broad/模糊请求进入 Plan 前，用一小段重述问题、边界、不做项；简单请求不增加仪式。
- `settler.md`：仅当 Plan/已验证上游报告记录了确认过的取舍或未选方案时，写 1～3 行；无记录省略，不虚构。
- `install.md` / `install.en.md`：同步 4.4 角色模型搭配建议；建议 reviewer 与 developer 至少使用不同模型，不要求跨 provider，也不把不同模型等同于独立 Review。
- `gap-register.md`：新增 P2-3 待办，先设计后实施；Host 独占 `.git` 合流、集成分支/Worktree、冲突 abort、组合树重新独立 Review/Test、回滚与项目级锁；不授予 developer `.git` 写权限，不让 settler 充当合流角色。
- `validation.md`：追加 2026-12-02 P1-lite 记录，修正提示词基线链接数为 40。

## 验证

- `npm --prefix kaiming run check:prompts`：**15/15 通过**（9 份注入正文英文、装配顺序、边界可解析、40 个链接目标全部可解析）。
- `git diff --check`：通过。
- 独立 Review：`PASS`；非阻断项已修正，复核 `PASS`。
- 未运行全量测试、浏览器 E2E 或真实模型；本 Task 为 document，无代码验证档。

## 边界

- `check:prompts` 是静态契约门禁，不证明模型实际遵守新增规则。
- 提示词按进程缓存，工作台重启后才使用新正文；本次未重启生产工作台。
- P2-3 只是待办，当前 `branch_kept` 仍需人工合流；合流设计未开始。
- Settings 同模型提示未做；若要做，另开 focused 代码 Task。
- 顶部项目导航的 `+ 项目 / − 项目` 简化未在本 Task 内；用户已提出按标签内移除、切换器内添加的方向，另立 focused Task。

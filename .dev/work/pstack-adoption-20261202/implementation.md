# P1-lite Implementation

- Task: `pstack-adoption-20261202`
- Plan: `.dev/work/pstack-adoption-20261202/plan.md`
- Baseline: `c3b34e5`

## 交付

### developer

`docs/technicalnew/prompts/developer.md` 新增 `Task-shape rules`：

- 缺陷修复先在失败入口复现；复现不稳定就停止并报告，不连续猜补丁。
- 行为保持的重构先写/复用特征测试，不把行为改变混入重构。
- 性能改动先记录可复现基线与结果，再在同一负载下对比。
- 同一假设连续两次失败即停止，报告被质疑的前提，不叠加第三次投机补丁。

### reviewer

`docs/technicalnew/prompts/reviewer.md` 新增 `Subtract before adding`：

- 在交付代码已能明显看出的范围内，检查新增的单调用者包装层、不可达路径、重复状态/契约、只复述代码的注释与脚手架。
- 只有改变接口、隐藏契约或实质增加维护风险时才阻塞；格式/风格偏好保持非阻断。
- 明确不要求 Reviewer 证明跨文件调用关系；它没有 bash/LSP，因此该检查只在交付代码已能明显看出的范围内作为非阻断启发式。

### chief

`docs/technicalnew/prompts/chief.md` 的 `Keep the work proportionate` 增加：

- broad/模糊请求进入 Plan 前，用一小段重述具体问题、边界和本轮不做项，把工作做深而非做大。
- 已定、狭窄的请求不加这段重述，也不把它变成又一次审批。

### settler

`docs/technicalnew/prompts/settler.md` 增加条件式取舍记录：

- 仅当 Plan 或已验证上游报告记录了确认过的取舍/未选方案时，写 1～3 行选择及未选原因。
- 没有记录则省略；不从开发聊天推断，不虚构被否决方案。

### install

`docs/install.md` / `docs/install.en.md` 同步新增 `4.4`：

- 建议 `reviewer` 与 `developer` 使用不同模型，减少写审共享同一盲区。
- 不要求跨 provider；不同模型不能替代独立 Review。
- 给出 chief/designer 与 tester/settler 的上下文/速度取向，实际值以解析结果为准。

### P2 待办

`docs/technicalnew/gap-register.md` 新增 `P2-3`：

- 当前只 ff-only；`branch_kept` 手工合流。
- 设计必须先定 Host 独占 `.git` 合流、集成分支/Worktree、冲突 abort、组合树重新独立 Review/Test、回滚与项目级锁。
- 不授予 developer `.git` 写权限，不让 settler 充当合流角色，不先做看板推荐并行。

## 验证

- `npm --prefix kaiming run check:prompts`：15/15 通过（9 份角色正文英文、装配顺序、边界、链接锚点）。
- 未运行全量测试、浏览器 E2E 或真实模型；本 Task 为 document，无代码验证档。
- 提示词按进程缓存，工作台重启后才使用新正文；本次未重启生产工作台。

## 边界

- `check:prompts` 是静态契约门禁，不证明模型实际遵守新规则。
- P2-3 只是待办，不代表合流能力已实现。
- Settings 同模型提示不在本 Task；如做，应另开 focused 代码 Task。

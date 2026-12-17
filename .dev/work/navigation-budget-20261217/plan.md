# 导航文件预算警告 Plan

- Task: `navigation-budget-20261217`
- User decision: 2026-12-17 — 预算检查全部只做警告，不阻止 `task(op=end)`，继续实现。
- Product basis: `docs/productnew/modules/project-knowledge.md` K-02 / K-05 / K-06
- Technical basis: `docs/technicalnew/agents-and-tools.md` G2/G3

## Goal

给 `.dev/INDEX.md` 和 `.dev/PROJECT.md` 增加确定性、非阻塞的体积警告，提醒主管与 settler 保持导航文件只做导航/当前态，不把实现细节、文案、锁顺序或逐迁移历史写进去。不引入定时任务、自动改写、硬门禁或数据库字段。

## Acceptance

1. `.dev/INDEX.md` 超过 8 KB 软阈值时产生警告；超过 16 KB 硬阈值时产生更明确的警告，但仍不阻止任何 Task 操作。
2. `.dev/PROJECT.md` 超过 12 KB 软阈值时产生警告；超过 24 KB 硬阈值时产生更明确的警告，但仍不阻止任何 Task 操作。
3. 文件不存在、为空或未超过软阈值时不产生警告；读取失败不使 Task 操作失败。
4. `task(op=get)` 与成功的 `task(op=end)` 在 `warnings` 字段中返回警告；不存在警告时不改变现有返回结构。
5. 派发给 designer / settler 的宿主信封在存在警告时附带一条非阻塞提醒；其他角色不额外增加噪音。
6. 提示词与文档明确 INDEX 只做导航、PROJECT 只做当前态，禁止复制实现细节和逐迁移历史；提示词检查通过。
7. 负向控制：超过硬阈值仍能 `task(op=end)` 成功；未超软阈值不产生警告；警告不进入 `gaps`。

## Scope

`kaiming/src/runtime/knowledge-budget.ts`
`kaiming/src/tools/task-tools.ts`
`kaiming/src/tools/delegation-tools.ts`
`kaiming/test/knowledge-budget.test.ts`
`kaiming/test/task-tools.test.ts`
`kaiming/test/delegation.test.ts`
`docs/productnew/modules/project-knowledge.md`
`docs/technicalnew/agents-and-tools.md`
`docs/technicalnew/prompts/base.md`
`docs/technicalnew/prompts/chief.md`
`docs/technicalnew/prompts/designer.md`
`docs/technicalnew/prompts/settler.md`
`docs/technicalnew/validation.md`
`.dev/work/navigation-budget-20261217/plan.md`
`.dev/work/navigation-budget-20261217/implementation.md`
`.dev/work/navigation-budget-20261217/review.md`
`.dev/work/navigation-budget-20261217/test.md`
`.dev/work/navigation-budget-20261217/settlement.md`

## Implementation

1. 新增 `knowledge-budget.ts`：定义两个文件与软/硬字节阈值；用 `statSync` 读实际文件大小（在 Task 的 cwd/worktree 下）；返回确定性字符串警告；不读取正文、不修改文件。
2. `task-tools.ts`：`getOp` 增加可选 `warnings`；`endOp` 在成功返回和缺项失败返回中附带同一 `warnings`，不加入 `gaps`。
3. `delegation-tools.ts`：`DispatchEnvelopeFacts` 增加 `knowledgeBudgetWarnings`；`envelopeFacts` 计算；信封只对 designer / settler 输出非阻塞提示。
4. 更新提示词与文档：INDEX 只登记路径/职责/何时读，仅文档增删改拆分时更新；PROJECT 只写当前态与当前 schema 版本，不写逐迁移历史；主设计/结算默认最小修改。
5. 测试：新增预算单元测试（全阈值、缺失、边界）；补充 task get/end 与 dispatch 信封测试；负向控制覆盖“超硬阈值不阻塞”。

## Non-goals

- 不新增定时任务、后台巡检进程或自动改写文档。
- 不修改数据库 schema、不记录 Task 起始字节数、不做“只减不增”硬棘轮。
- 不改变 `task(op=end)` 的完成条件、Review/Test 绑定或 Git 提交门禁。
- 不新增 UI 页面/看板组件；警告通过现有工具返回和宿主信封呈现。
- 不删除或改写现有项目的 `.dev/INDEX.md`、`.dev/PROJECT.md`。

## Risks

- 提示词修改需重启工作台后才对缓存中的 prompt body 生效；结算记录写明。
- 警告字符串包含具体字节数和阈值，测试需断言稳定片段而非固定完整文案。
- `task(op=get)` 是高频调用；只做两次 `stat`，不读文件内容，避免上下文与磁盘成本。

## Verification profile

Verification profile: focused

- `npm --prefix kaiming test -- test/knowledge-budget.test.ts test/task-tools.test.ts test/delegation.test.ts`
- `npm --prefix kaiming run check:prompts`
- `npm --prefix kaiming run typecheck`
- `git diff --check`
- 独立 Review + Test；负向控制由测试与独立 Test 覆盖。

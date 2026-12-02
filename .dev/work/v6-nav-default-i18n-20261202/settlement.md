# v6 默认入口 / 稳定项目标签 / 多语言 Settlement

- Task: `v6-nav-default-i18n-20261202`
- Plan: `.dev/work/v6-nav-default-i18n-20261202/plan.md`
- Implementation: `.dev/work/v6-nav-default-i18n-20261202/implementation.md`
- Test: `.dev/work/v6-nav-default-i18n-20261202/test.md`（独立 Test PASS；当前树 30 文件 / 189 用例、v6 浏览器 14/14、classic smoke/project 14/14、独立 harness 56/56）
- Review: `.dev/work/v6-nav-default-i18n-20261202/review.md`（独立 Review PASS；reload 竞态修复后最终 PASS）
- Profile: `broad`（默认入口、共享 shell、classic 兼容路由、项目标签状态与 i18n 公共层）
- Completion gate: 本次提交完成后生效。

## 稳定事实

- `/` 默认挂载 v6，并在客户端规范到 `/v6?...`；`/classic` 是 classic 兼容入口，`/project`、`/settings/*`、`/requirements` 旧地址继续由 classic 处理。
- classic 在 `/classic` 下保留前缀；`parsePath` 去前缀解析，`hrefOf`/`navigate` 在 classic 入口下补前缀，reload 不会落回 `/`。
- 顶栏项目标签是用户集合（最多 4）：首页取项目列表前 4 并加入当前项目；切换只改高亮/`aria-current`，不重排、不移动；`+ 项目` 打开切换器，`− 项目` 收起一个非当前标签（不删除项目/会话/数据）。
- 打开项目成功后才由 active-project effect 加标签；打开失败不改集合；reload 保留首四 + 当前项目，不塌缩。
- v6 全部用户可见文案走 `webapp/src/v6/i18n/` 的模块化 en / zh-CN catalog；浏览器语言决定首次语言，`localStorage['kaiming.locale']` 记忆，Appearance 即时切换；`<html lang>` 同步；两语 key/placeholder 对齐。
- 技术事实不翻译：项目名/路径、Task/分支/模型/Provider id、服务端错误原文、文件字节。
- 共享阶段/状态/角色/成员标签显式接收 `Translate`；纯 `addProjectTab`/`removeProjectTab` 有单元测试。

## 验证

- `npm --prefix kaiming/webapp run typecheck`：通过。
- `npm --prefix kaiming/webapp test`：30 文件 / 189 用例通过。
- `npm --prefix kaiming/webapp run build`：通过（仅既有 >500 kB chunk warning）。
- `browser/v6-html.spec.ts`：14/14；含 `/` 默认 v6、两项目 bounding box 不变、`+ / −`、`−` count/移除/恢复、reload 多标签、英文 shell + 项目页。
- classic `smoke/project/project-per-tab`：16/16；`/classic` 与旧业务路由、reload 保持地址。
- 全量浏览器 90 跑为 85/90；2 个 classic 文件画布旧 URL 断言已改为 `/classic` 并单跑 2/2；3 个失败是已登记 pre-existing classic 债务（task-strip、status-bar model width、report md-body，`.dev/work/v6-ui-refactor-20261128/test.md`），不归因本次。
- 全量服务端 77 文件为 76/77；仅 `test/git-commit-gate.test.ts` 并行负载下 2 个 5s 超时，单跑 30/30。`test/web-i18n-keys.test.ts` 4/4（含 v6 catalog key/placeholder 对齐）。
- 独立 Test：PASS，独立 harness 56/56；独立 Review 最终 PASS。

## 已知边界

- P3 非阻断：少量 count=1 英文语法（`chat.questions.more`、`shell.otherProjects`、`rail.worktrees`、`task.step.members`）；`project.list` 读失败后成功打开项目的标签降级；未提交 v6 320/英文断言（独立 Test 已覆盖 320/390 无溢出）；committed catalog 负向控制使用合成字典（独立带真实 catalog 删除/额外 key 控制）。
- `− 项目` 只收起顶栏标签，不删除项目；标签集合不落服务端，刷新后按项目列表前 4 + 当前项目重建。
- classic 代码、旧地址和旧浏览器用例保留，不删除；密度仍只有舒适档。
- v6 文案迁移不改变服务端错误原文与技术标识。

# v6 其他页面与 backlog 读路径 settlement

- Task: `v6-pages-perf-20261201`
- Plan: `.dev/work/v6-pages-perf-20261201/plan.md`
- Implementation: `.dev/work/v6-pages-perf-20261201/implementation.md`
- Review: `.dev/work/v6-pages-perf-20261201/review.md`（独立 `PagesPerfReview`，两轮 `passed`）
- Test: `.dev/work/v6-pages-perf-20261201/test.md`（独立 `PagesPerfTest`，最终 `passed`）
- Completion gate: passed; delivery commit created by this settlement.

## 稳定事实

- 待办 `规格` 引用的存在性检查走 `refExists`：只解析引用、校验项目内路径、普通文件与可读性；不读正文、不启动 Git。`parseBacklog` 与缓存命中的 `freshSpecWarnings` 两条路径都使用它。
- 真实 `prepdex` backlog（41 条、112 个规格引用）：
  - 旧代码新进程冷读 6087.3ms，最大事件循环间隔 12996.7ms。
  - 新代码冷读 7.9ms，最大间隔 11.3ms；隔离服务热读 4–10ms。
  - 旧页面刷新同批 RPC 约 6160ms，文件页一次 24.6s；新隔离实例项目/文件/等你决定/工作区页 `goto+700ms` 0.79–0.92s，API 最大 165ms。
- 项目页在 backlog 加载完成前五个统计显示 `…`；完成后为真实值（`0/0/36/1/4`）。任务页签为“1 进行中 · 共 9”。无直接 Task 时不再渲染“直接工作”空块；`task.list` 失败时也不残留加载文案。
- 等你决定页空态只显示“这个项目目前没有待答问题。”一次，页脚说明保留一次；backlog/问题读取失败时不会伪装成空态。
- 写入语义不变：`addItem`/`updateItem` 仍用 `parseRef` 拒绝非法引用；缺失规格仍只是 warning，不阻断写入。

## 验证

- `npx vitest run test/backlog-store.test.ts test/refs.test.ts test/backlog-rpc.test.ts test/server-read.test.ts`：4 files / 74 tests passed。
- `npm --prefix webapp test -- --run`：24 files / 161 tests passed。
- `npx tsc --noEmit`：0 errors；`npm --prefix webapp run typecheck`：0 errors。
- `npm --prefix webapp run build`：成功（265 modules；仅 chunk 体积警告）。
- 负向控制：同一 fake-git 测试在旧提交 `864d88a` 上 2 failed（marker 被创建、`refExists` 不存在）；新代码 marker 不存在、测试通过。
- 独立 Test 额外用 1200ms RPC 延迟捕获加载态，五个统计均为 `…`；分别阻断 `task.list`/`backlog.list` 后，错误横幅出现、无假加载/假空态。
- 截图：`project-board.webp`、`inbox-empty.webp`。

## 已知边界

- 未重启用户正在使用的 4173；后端新代码只在隔离 4183 + 数据副本验证。4173 需要重启工作台才采用新读路径。
- `resolveRef`/`versionOf` 目前生产无调用方（仅 `refs.test.ts` 使用）；本 Task 保留其完整解析契约，未删除。
- 项目切换不重挂载时可能短暂显示上一个项目的已加载看板；既有行为。
- 390px 只验证无横向溢出；未做移动端导航重排。
- 未跑完整 server 全量套件（focused profile）；本次无 RPC 字段、写入或权限变更。

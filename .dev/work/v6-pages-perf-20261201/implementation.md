# v6 其他页面与后端读路径优化 implementation

- Task: `v6-pages-perf-20261201`
- Plan: `.dev/work/v6-pages-perf-20261201/plan.md`
- Changed: `kaiming/src/runtime/refs.ts`, `kaiming/src/runtime/backlog-store.ts`, `kaiming/webapp/src/v6/project/ProjectPage.tsx`, `kaiming/webapp/src/v6/inbox/InboxPage.tsx`, `kaiming/test/refs.test.ts`, `kaiming/test/backlog-store.test.ts`, `docs/technicalnew/v6-rebuild.md`, `docs/technicalnew/validation.md`.

## 1. 后端 backlog 读路径

`freshSpecWarnings` 和 `parseBacklog` 过去对每条 `规格` 引用调用 `resolveRef`；`resolveRef` 为计算版本执行 3 次同步 Git。真实项目 41 条待办、多条规格引用，`backlog.list` 达 5.7s；同步阻塞拖慢同批 RPC，并让静态资源加载延迟/中断。

- `refs.ts` 新增 `refExists(cwd, ref)`：`parseRef` + 项目内路径 + 普通文件 + 可读性；不读正文、不算 Git version。
- `backlog-store.ts` 两处规格警告都改用 `refExists`；缺失文案、警告行号、排序、缓存失效规则不变。
- 写路径不再因为读取历史待办而逐引用启动 Git。

## 2. 页面状态与文案

- 项目页：统计在 `backlog.loaded` 前显示 `…`，不再用 0 冒充未知；无直接 Task 时隐藏“直接工作”空块；任务页签改为“N 进行中 · 共 M”。
- 等你决定页：空态改为“这个项目目前没有待答问题。”，页脚说明只保留一次。

## 3. 实测

- 旧运行实例 4173（旧代码）：
  - `backlog.list` 5678ms；同批 `backlog.list`/`recovery.inspect`/`stream.prepare`/`project.list` 约 6160ms。
  - 项目页刷新出现 0 计数后跳到 36；文件页一次刷新 24.6s（静态资源 `ERR_ABORTED`）。
- 隔离 4183 + 复制数据目录（新代码）：
  - `backlog.list` 冷读 18ms、热读 5ms；`project.list` 109ms。
  - 项目/文件/等你决定/工作区页 `goto+700ms` 0.79–0.92s，API 最大 165ms。
- 浏览器：项目页早期显示 `… 想法 … 设计中 … 就绪 … 实施中 … 已完成`，完成后 `0 想法 0 设计中 36 就绪 1 实施中 4 已完成`；页签 `任务 1 进行中 · 共 9`；无直接 Task 时无“直接工作”块；等你决定空态仅一句。
- 截图：`project-board.webp`、`inbox-empty.webp`（隔离 4183）。

## 4. 验证命令

- `npx vitest run test/backlog-store.test.ts test/refs.test.ts test/backlog-rpc.test.ts test/server-read.test.ts`：4 files / 74 tests passed。
- `npm --prefix webapp test -- --run`：24 files / 161 tests passed。
- `npx tsc --noEmit`：0 errors。
- `npm --prefix webapp run build`：成功（265 modules；仅 chunk 体积警告）。
- 负向控制：新 fake-git 测试在 `864d88a` 旧代码上失败（marker 被创建；`refExists` 不存在），在新代码上通过。
- 未运行完整 server 全量套件（focused profile；本次只影响 backlog 读路径与页面状态）。

- 独立 Test：`PagesPerfTest` `passed`；旧代码冷读 6087.3ms、最大事件循环间隔 12996.7ms；新代码冷读 7.9ms、最大间隔 11.3ms。测试用 1200ms RPC 延迟捕获加载态，五个统计均为 `…`，未出现 0。
- 详见 `.dev/work/v6-pages-perf-20261201/test.md`。
- 独立 Review：`PagesPerfReview` 两轮均 `passed`；第二轮确认两条错误态备注（`tasksState.loading` 占位、backlog 错误空句）已修复。

## 5. 边界

- 未改 backlog 文件格式、写锁、缓存键、RPC 字段、Task/交付语义。
- 未重启用户正在使用的 4173；本次后端验证在隔离 4183 + 数据副本上完成。4173 采用新代码需要用户确认后重启。
- 未新增 API、状态或权限层。

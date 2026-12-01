# v6 其他页面与后端读路径优化 Plan

- Task: `v6-pages-perf-20261201`
- Type: write
- Verification profile: focused
- Scope: v6 非对话页面加载状态与后端 backlog 读路径；不改业务语义、不改协议、不改权限。

## 观察（实测）

- 在运行中的 4173，真实项目 `prepdex` 上依次调用 RPC：
  - `runtime.status` 2ms、`project.list` 89ms、`session.list` 13ms、`session.get` 1ms、`session.stream.prepare` 2ms、`project.worktrees` 74ms、`project.files.list('.')` 6ms。
  - `backlog.list` **5678ms**（46KB backlog、41 条待办）。
- 页面刷新瀑布图中，`backlog.list` 与同批 `session.recovery.inspect`、`session.stream.prepare`、`project.list` 全部约 6160ms 才返回；`project.list`、`runtime.status` 本身只需 1–89ms。原因是 `backlog.list` 的同步工作阻塞 Node 事件循环，连带静态资源请求被延迟甚至 `ERR_ABORTED`（文件页一次刷新耗时 24s）。
- 根因：`readBacklog` 的 `freshSpecWarnings` 对每个 `规格` 引用调用 `resolveRef`；`resolveRef` 计算 `versionOf` 时对每个引用执行 3 次同步 `git`（status / ls-files / hash-object）。真实 backlog 有 41 条、多条规格引用，累计数百次进程启动。
- 其他页面可见缺陷：
  - 项目页在 backlog 未加载时把统计显示为 0（0 想法 / 0 设计中…），随后跳到 36，读取期间的信息不诚实。
  - 项目页“直接工作”区域在没有任何直接 Task 时重复显示“没有正在直接工作的 Task”。
  - 项目页“任务”页签写作“1 进行中 · 9”，缺少“共”导致误读。
  - 等你决定页空态与页脚重复同一句“处理完这里，工作会自己继续”。

## 改动

1. `kaiming/src/runtime/refs.ts`
   - 新增 `refExists(cwd, ref): boolean`：只做 `parseRef` + 项目内路径 + 文件存在/可读判断，不读全文、不计算 Git version。
   - 保持 `resolveRef` 现有契约不变。

2. `kaiming/src/runtime/backlog-store.ts`
   - `freshSpecWarnings` 改用 `refExists`；警告文案与缺失判定保持不变。
   - 这样 `backlog.list` 不再为每个规格引用启动 Git 进程。

3. `kaiming/webapp/src/v6/project/ProjectPage.tsx`
   - 统计数字在 `backlog.loaded` 前显示 `…`，不把未加载显示为 0。
   - “直接工作”区域仅在存在直接 Task 或仍在加载时显示；加载完成且为空时不再重复空句。
   - 任务页签改为“N 进行中 · 共 M”。

4. `kaiming/webapp/src/v6/inbox/InboxPage.tsx`
   - 空态改为“这个项目目前没有待答问题。”，页脚保留一次行为说明。

5. 文档
   - `docs/technicalnew/v6-rebuild.md` 增补读路径规则：规格引用存在性检查不得逐引用启动 Git；页面聚合读不得阻塞事件循环。
   - `docs/technicalnew/validation.md` 记录本次实测与结果。

## 验收

- `npm --prefix kaiming test -- --run test/backlog-store.test.ts test/refs.test.ts`：新增“存在性检查不调用 git”的负向控制，旧实现会命中假 git 并失败。
- `npm --prefix kaiming test -- --run test/backlog-rpc.test.ts test/server-read.test.ts`：backlog 读投影与 RPC 契约不回归。
- `npm --prefix kaiming run typecheck`（或项目等价命令）。
- 在隔离端口 + 复制数据目录启动工作台，实测 `backlog.list` 从 5.7s 降到 <500ms；页面刷新不再被阻塞。
- 浏览器：项目页加载态与完成态、等待决定空态、任务页签文案、文件页刷新。
- 独立 Review/Test：Review 核对根因、警告语义与无 Git 依赖；Test 运行上述检查并做旧实现负向对照。

## 边界

- 不改 backlog 文件格式、写入逻辑、缓存失效规则。
- 不新增 API、不新增状态、不改 Task/交付语义。
- 不改用户正在运行的 4173 进程；验证使用隔离端口与数据副本。需要让 4173 采用新代码时，由用户确认后重启工作台。

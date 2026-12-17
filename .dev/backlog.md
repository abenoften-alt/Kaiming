# 待办

以 `### 编号 标题` 开头的一条是一件事；`- 状态:` 只能是 open / done / dropped。
改坏了会在项目页显示位置和原因；修复只需改原文。

## 未完成

### B-1 拆分 store.ts 核心存储文件
- 状态: open
- 规格: docs/technicalnew/architecture.md
- 来源: 代码评审 2026-12-17
- 创建人: local
- 创建: 2026-12-17T04:02:39Z
- 更新: 2026-12-17T04:02:39Z

`kaiming/src/store/store.ts` 当前 4665 行，schema/migrations、projects、sessions、tasks、interactions、usage 等聚合都放在同一文件，是当前最突出的单文件瓶颈。按聚合域拆分，共享同一 SQLite 连接与事务封装；保持现有 schema、迁移、错误码、事务语义和对外行为不变，并用现有 store/集成测试与负向控制验证。先产出拆分边界与迁移顺序的设计切片。

### B-2 收敛 classic 与 v6 的重复数据层和 i18n
- 状态: open
- 规格: docs/technicalnew/ui-design.md
- 来源: 代码评审 2026-12-17
- 创建人: local
- 创建: 2026-12-17T04:02:39Z
- 更新: 2026-12-17T04:02:39Z

前端保留 `/classic` 兼容壳后出现成对重复：`webapp/src/state/slot.ts` 709 行 vs `v6/data/slot.ts` 708 行，`state/useSession.ts` 544 行 vs `v6/data/useSession.ts` 578 行；i18n 同时维护 classic `catalog.ts` 1263 行和 v6 `i18n/messages/*` 约 2300 行，合计超过 3000 行。评估下线 `/classic` 或抽取共享 headless 数据层/i18n 源，明确兼容边界；这是产品决策，实施前先确认 `/classic` 的去留与兼容承诺，避免 v6 反向依赖 classic。

### B-3 拆分 v6 大页面组件
- 状态: open
- 规格: docs/technicalnew/ui-design.md
- 来源: 代码评审 2026-12-17
- 创建人: local
- 创建: 2026-12-17T04:02:39Z
- 更新: 2026-12-17T04:02:39Z

v6 页面组件粒度偏粗：`SettingsPage.tsx` 1557 行、`ProjectPage.tsx` 1545 行、`FilesPage.tsx` 1141 行、`WelcomePage.tsx` 1025 行。按清晰的交互区域/功能区拆成子组件，优先行为保持与局部状态边界，避免为拆而拆；用现有 webapp 测试、typecheck 及对应浏览器路径验证，不改变后端核心逻辑与视觉设计。

### B-4 清理 tracked 的临时 smoke 脚本并评估 webui legacy 去留
- 状态: open
- 来源: 代码评审 2026-12-17
- 创建人: local
- 创建: 2026-12-17T04:02:39Z
- 更新: 2026-12-17T04:02:39Z

当前 Git tracked 的 `kaiming/smoke-name.cjs`、`kaiming/smoke-prov.cjs` 未找到代码引用，确认无历史/验收用途后删除或归档。`webui/` 是 AGENTS.md 标明的 legacy mock，另做去留评估并检查文档/路由引用；不要删除 `workbench-v6/`，它是当前 v6 前端的权威视觉原型与交互参考。`oldcode/`、`workbench-v6.zip`、`.backup-*`、`Claude outputs`、`.swp`、`kaiming/state.db` 是本地 ignored 文件，不在 Git 仓库，清理不属于本次仓库卫生项。

### B-5 增加最小 CI 门禁
- 状态: open
- 来源: 代码评审 2026-12-17
- 创建人: local
- 创建: 2026-12-17T04:02:39Z
- 更新: 2026-12-17T04:02:39Z

仓库当前没有 `.github/workflows`，质量主要依赖人工/Agent 流程纪律。增加最小 GitHub Actions 工作流，在 push/PR 上自动运行服务端与 webapp 的 typecheck 和现有测试；Node 版本按项目要求固定，缓存 npm 依赖，避免把全量浏览器 E2E 作为首版阻塞项。先确认 CI 环境能运行 SQLite/临时目录相关测试，并记录任何平台差异。

### B-6 接入最小静态 lint 基线
- 状态: open
- 来源: 代码评审 2026-12-17
- 创建人: local
- 创建: 2026-12-17T04:02:39Z
- 更新: 2026-12-17T04:02:39Z

`kaiming/package.json` 与 `kaiming/webapp/package.json` 没有 lint 脚本，也未发现 ESLint/Biome 配置。选择与现有 TS/React 工具链匹配的轻量工具，先建立可执行基线和忽略范围，处理或记录存量问题，再接入 B-5 的 CI；不把首次接入变成对 6 万行代码的全量风格重写。

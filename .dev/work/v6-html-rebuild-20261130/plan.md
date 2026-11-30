# v6 HTML 1:1 重建计划

- 任务：`v6-html-rebuild-20261130`
- 状态：`Awaiting Plan Confirmation`
- 验证档：`broad`
- 原因：删除并重建整个 v6 前端，涉及路由、全部页面、数据层、视觉系统、测试与只读查询扩展。

## 1. 用户决定（本次唯一验收来源）

1. 现有 `kaiming/webapp/src/v6/` 全部删除，按 `workbench-v6/*.html` 重建。
2. `workbench-v6/*.html` + `prototype.css` + `HANDOFF.md` 是视觉与交互基准，不是“参考截图”。
3. 原型缺失的功能，按原型的结构、样式和交互语言补设计，不另造一套风格。
4. 原型与真实业务冲突时，以真实业务和核心功能为准；视觉按原型规范适配。
5. 核心功能不变；为适配页面，可以增加或修改只读查询层，不改写业务语义。

## 2. 权威与上下文

| 来源 | 用途 |
|---|---|
| `workbench-v6/01-chat.html` … `18-onboarding.html` | 每页结构、组件、状态、文案、间距的 1:1 基准 |
| `workbench-v6/prototype.css` | 令牌、几何、组件类名、浅色/深色样式 |
| `workbench-v6/HANDOFF.md` | 信息架构、页面清单、组件与数据来源对应 |
| `docs/technicalnew/v6-rebuild.md` | 页面职责、数据契约、验收门禁 |
| `docs/technicalnew/ui-design.md` U12 | 现有 v6 行为契约与接口边界 |
| `docs/productnew/` | 业务事实与核心功能，不得被视觉实现改变 |
| `kaiming/src/server/read-methods.ts` 及既有 RPC | 真实数据来源；只读扩展的落点 |

明确排除：现有 v6 实现不作为重写参考；classic 页面不重做；旧 v6 测试不以“保住旧结构”为目标。

## 3. 页面矩阵

| HTML | 路由/形态 | 交付内容 |
|---|---|---|
| `01-chat` | `/v6` | 进行中对话：三栏、用户气泡、工具活动聚合、Task 事件、派发行、账本、输入区 |
| `02-chat-ask` | `/v6` | 等你回答：问题卡停靠输入框上方、数字直选、自行输入、排队发送 |
| `03-chat-error` | `/v6` | 模型失败横幅、服务商原文、去设置、账本空态 |
| `04-chat-new` | `/v6` | 新会话空态、说明、就绪待办预填 |
| `05-inbox` | `/v6/inbox` | 跨项目待答问题、就地答复、跳转来源 |
| `06-project-board` | `/v6/project?tab=board` | 流程带、新增待办、直接工作、四列看板 |
| `07-backlog-drawer` | 项目页抽屉 | 正文编辑、规格引用、来源、交付 Task、操作 |
| `08-project-tasks` | `/v6/project?tab=tasks` | 任务表、筛选搜索、右侧详情 |
| `09-files` | `/v6/files` | 目录树、main/Worktree 切换、源码/Markdown/媒体/下载 |
| `10-workspace` | `/v6/workspace` | main、Worktree、残留、重叠、收口预期 |
| `11-workspace-clean` | 工作区抽屉 | 清理确认：删除目录、不可恢复文件、保留分支 |
| `12-project-switcher` | 顶栏浮层 | 运行中/其他项目、搜索、添加项目、新标签打开 |
| `13-settings-providers` | `/v6/settings/providers` | Provider 列表、试连、编辑入口 |
| `14-settings-provider-edit` | 设置弹框 | Provider 编辑、模型行、焦点陷阱 |
| `15-settings-models` | `/v6/settings/models` | 全局/项目模型、角色、继承来源、压缩 |
| `16-settings-usage` | `/v6/settings/usage` | 本项目/全部、角色/模型聚合 |
| `17-settings-appearance` | `/v6/settings/appearance` | 主题、语言、密度 |
| `18-onboarding` | `/v6/welcome` | 添加模型服务、添加项目目录、下一步 |

## 4. 实施步骤

| # | 责任 | 变更 | 验证 |
|---|---|---|---|
| 0 | 主管 + 只读调查 | 逐页建立 HTML 区块 → 组件 → 数据字段 → 交互状态清单；记录原型缺失项和业务冲突项 | 清单覆盖 18 个 HTML，无未映射区块 |
| 1 | developer | 删除 `kaiming/webapp/src/v6/**`；创建新 v6 目录与路由骨架；不让旧 v6 代码参与构建 | 目录与路由可编译；无 classic import |
| 2 | developer | 从 `prototype.css` 提取 `.v6` 作用域令牌与组件几何；建立 Button、Icon、State、Card、Tabs、Drawer、Dialog、Table、Empty、Error、Toast、PhaseTrack 等原语 | 组件截图与 HTML 对应；classic 样式不受污染 |
| 3 | developer | 重建数据层：RPC/SSE、分页、竞态、流式合并、view model；所有展示字段有真实来源，不造数据 | 现有 server 契约测试通过；无假数据路径 |
| 4 | developer | 重建 App Shell：顶栏、项目左栏、项目切换浮层、Git 摘要、路由 | 项目/会话切换、390px 无溢出 |
| 5 | developer | Chat 页：`01`–`04` 四个状态同一组件树；用户气泡、聚合工具活动、Task 事件、派发行、耗时、账本、问题卡、错误横幅、空态 | 1440/1100/390 与 HTML 截图对照；核心发送/停止/排队/答复可用 |
| 6 | developer | Inbox、Project（board/tasks/modules/drawer）、Files、Workspace（含清理）、Settings（5 页 + Provider 弹框）、Welcome | 每页正常/空/失败/关键交互/窄屏 |
| 7 | developer | 仅当真实数据缺失时增加只读查询字段或方法；每个扩展配 server 测试 | 只读、无副作用、字段与既有契约一致 |
| 8 | developer | 重建 v6 测试：页面渲染、真实数据映射、视觉对照、路由与交互；删除只服务于旧结构的断言 | `webapp test`、v6 browser、classic smoke |
| 9 | reviewer | 独立 Review：HTML 对照、业务冲突处理、删除完整性、数据真实性和竞态 | 阻断项闭环后才能 Test |
| 10 | tester | 真实浏览器覆盖 18 页与核心路径，四档截图对；独立负控 | 通过后才结算 |
| 11 | settle | 回写 `ui-design.md` U12、`v6-rebuild.md` 状态、`validation.md`、缺口登记与索引；提交 | 文档与代码一致 |

## 5. 验收门槛

### 视觉

- 每页在 1440 宽截图与对应 HTML 在 1440 宽截图对照：主结构、栏宽、区块顺序、间距、字号、圆角、状态符号、按钮位置一致。
- 真实数据可改变文本和行数，但不能改变页面骨架。
- 390/320 宽按原型组件语言收缩，不横向溢出，不新增未出稿的移动端形态。
- 一页的主结构不对，不允许进入下一页。

### 行为

- 现有核心功能全部保留：会话、流式、发送/停止/排队、问题答复、Task 账本与控制、待办编辑、文件查看、工作区清理、设置保存、首次引导。
- 原型有但现实现缺失的交互，按原型补齐；不出现“原型有入口但实现是死按钮”。
- 原型与业务冲突时，记录在 `decisions.md` 并说明采用方式。

### 数据

- 前端不生成假状态、不推断业务事实。
- 新增查询只做只读投影，不写库、不触发副作用。
- 每个新增字段有 server 测试与前端消费证据。

### 工程

- `npm --prefix webapp run typecheck`
- `npm --prefix webapp run build`
- `npm --prefix webapp test`
- `npx playwright test browser/v6*.spec.ts browser/smoke.spec.ts`
- `webapp/test/v6-isolation.test.ts` 继续拒绝越界 import
- 负控：至少一个故意错误断言或错误页面截图对照必须失败，证明视觉门禁真的有效

## 6. 风险与处理

| 风险 | 处理 |
|---|---|
| 18 个 HTML 是静态假数据，直接照搬会产生假实现 | HTML 只提供结构/视觉；所有数据和状态来自真实 RPC/SSE/view model |
| HTML 大量 inline style，逐字复制会难维护 | 提取为令牌与 `.v6` 作用域类，几何值保持不变 |
| 删除旧 v6 会让 `/v6` 中途不可用 | 这是明确的重建方式；最终 cutover 前不声明完成；git 历史提供回滚 |
| 真实数据字段不足 | 先列缺口，再加只读查询；不把缺失数据伪装成 0 或空字符串 |
| 视觉验收再次流于“测试绿” | Review/Test 必须附每页对照截图；主结构不一致直接失败 |
| 范围过大导致每页又成骨架 | 按页整页交付，chat 作为第一块黄金样板，未通过不推进 |

## 7. 回滚

删除与重建在独立提交中完成；回滚使用 git 历史恢复旧 `src/v6` 与旧测试，不影响 classic、server 业务或其他工作区改动。

## 8. 待确认

- Approval: `pending`
- 确认后从步骤 1 开始执行，不再新增抽象方向讨论。

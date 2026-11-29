# v6 从零重写

日期：2026-11-29  
状态：实施中  
验证档：`broad`  
原因：v6 是整层公共 UI 重建，涉及路由外壳、布局令牌、全部页面与 API 消费面；不是局部页面或纯样式改动。

## 目标

把 `/v6` 的前端按 `workbench-v6/` 设计原型从零重写为**独立 v6 UI**：只依赖后端 API/SSE 与设计原型，不复用、不参照、不兼容旧页面组件与样式。

用户可见结果：

1. 顶栏、项目左栏、主区、Task 账本按原型几何与令牌呈现。
2. 对话、等你决定、项目、文件、Git 工作区、设置、首次使用均从新组件树实现。
3. 样式细节与原型可核对：边距、间距、字号、行高、栏宽、圆角、状态符号、层级。
4. 旧 classic 页面继续在 `/`、`/project`、`/settings/*` 正常运行，v6 不影响它。

## 范围

### 允许依据

- `workbench-v6/HANDOFF.md`
- `workbench-v6/prototype.css`
- `workbench-v6/01-*.html` 至 `18-*.html`
- `docs/technicalnew/ui-design.md` U9/U12 的方法消费表与路由范围
- `kaiming/src/server/**` 的实际 API 契约
- 现有后端接口与只读聚合方法

### 明确禁止

- 不 import classic 的页面、组件、hooks、布局、CSS。
- 不把旧 v6 实现当参考。
- 不为旧页面兼容保留 v6 专用覆盖样式。
- 不改动 classic UI。
- 不新增后端业务语义；若 API 缺口阻塞，先记录并最小补只读/展示支持。

### 路由

- `/v6`
- `/v6/inbox`
- `/v6/project?tab=board|tasks|modules`
- `/v6/files`
- `/v6/workspace`
- `/v6/settings/providers|models|usage|appearance`
- `/v6/welcome`

## 依据

- 产品行为：`docs/productnew/`
- 技术契约：`docs/technicalnew/ui-design.md`
- 设计原型：`workbench-v6/`
- 用户决定：2026-11-29 明确要求重写，不再在旧 v6 上补样式。

## 步骤与角色

| 步骤 | 责任 | 结果 |
|---|---|---|
| 1. 研究 | 主管 + 只读调查 | API/SSE 清单、原型结构/令牌/状态清单 |
| 2. 重建外壳 | developer | 独立 v6 目录、路由、令牌、顶栏/左栏/主区骨架 |
| 3. API 客户端 | developer | v6 专用薄客户端与类型，不继承旧状态模型 |
| 4. 黄金样板 | developer | 对话页按原型还原，含转录、输入、Task 账本 |
| 5. 其他页面 | developer | inbox/project/files/workspace/settings/welcome |
| 6. 验证 | developer + reviewer + tester | 构建、类型、浏览器视觉/交互、独立 Review/Test |
| 7. 结算 | settle | 更新权威文档、验证记录、提交 |

## 验收

### 视觉还原

- 全局令牌来自 `HANDOFF.md`：浅色底、边框、墨色、状态色。
- 顶栏高 48px，左栏宽 264px，Task 账本宽 364px；`<1280px` 账本收成抽屉。
- 对话转录内容最大宽 720px，左右 48px；会话标题栏高 52px。
- 控件 6px、卡片 8px、输入区 10px 圆角。
- 状态一律有符号 + 文字，不只靠颜色。
- 在 320 / 390 / 1100 / 1440 宽度下无横向溢出。

### 行为还原

- 顶栏项目页签可切换；运行中项目可见。
- 左栏分：菜单、运行中、其他会话、已归档；底部 Git 摘要。
- 对话页可读快照/流式转录、发送输入、展示工具行、Task 账本、问题卡片、错误横幅。
- 等你决定页可就地回答。
- 项目页支持待办看板、任务表、模块页签；待办详情可编辑与操作。
- 文件页使用只读文件接口，支持 main / Worktree 切换。
- Git 工作区页展示 main、worktree、残留、重叠；清理确认列出不可恢复影响。
- 设置页显示 Providers / Models / Usage / Appearance。
- 首次使用引导添加模型服务与项目目录。

### 防回归

- `v6` 目录不得 import classic 页面/组件/样式；建立静态检查。
- classic 相关浏览器用例不因 v6 重写失败。
- 服务端已有接口测试保持通过。

## 验证

- 开发自查：
  - `npm --prefix webapp run typecheck`
  - `npm --prefix webapp run build`
  - 固定视口截图对照原型：1440 / 1100 / 390 / 320
  - 浏览器路径：登录 → 项目 → 对话 → 发送 → 问题 → 项目 → 文件 → 工作区 → 设置
- 独立 Review：只看设计原型、实际渲染、代码与 API 契约；不看开发自评。
- 独立 Test：真实浏览器覆盖本 Plan 验收与关键回归；按 broad 允许相关套件与全量浏览器用例。
- 静态门禁：检查 `webapp/src/v6` 不引用 `webapp/src/app|chat|project|settings|files|state|theme`。

## 风险与处理

| 风险 | 处理 |
|---|---|
| SSE / 流式转录复杂 | 先按服务端契约实现最小可靠快照 + 事件合并，再补 UI 状态 |
| 设计原型是静态假数据 | 以 API 字段为数据权威；原型只定结构与视觉 |
| 旧 v6 文件残留误导 | 重写期间不读；路由切通后删除废弃文件 |
| 工作量大 | 按外壳 → 对话页黄金样板 → 其他页面顺序推进，不在六个页面同时铺开 |

## 需要用户决定的事项

无。用户已确认从零重写。

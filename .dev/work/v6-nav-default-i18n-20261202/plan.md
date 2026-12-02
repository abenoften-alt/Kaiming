# v6 项目导航 / 默认入口 / 多语言 Plan

- Task: `v6-nav-default-i18n-20261202`
- Date: 2026-12-02 (+08:00)
- Profile: `broad` — default entry routing, shared v6 shell, project-tab identity and the i18n foundation are common layers; full server suite and browser acceptance are allowed.
- Baseline: `ea1cda1`; current v6 is reachable at `/v6` while `/` still mounts the classic shell; v6 text is hardcoded Chinese; top project tabs reorder on activation.

## 请求

1. 顶栏项目导航点击项目后不再移动；项目标签使用稳定的 `+ 项目` / `− 项目` 控制。
2. 默认使用 v6。
3. 开始多语言与国际化优化。

## 决定

### 项目导航

- 顶栏项目标签不再按“当前项目第一 / 运行中优先 / 最近活动”排序。标签集合有稳定顺序：首次登录取项目列表前 4；之后只有用户显式添加或移除会改变集合，切换项目不改变任何标签位置。
- `+ 项目` 打开项目切换器；选中一个项目时打开它，并在标签集合末尾加入（已有则只切换）。
- `− 项目` 从顶栏收起一个非当前项目标签（优先最右侧非当前项），不删除项目、目录、会话或任何数据；当前项目标签始终保留，左栏仍显示当前项目。再次通过切换器选择被收起的项目会恢复标签。
- 标签集合上限 4。超出项目进入“其他 N 个项目”切换器；不做自动轮换。
- 标签宽度固定上限并用省略号；选中状态只用背景和 `aria-current`，不改变几何。
- 不再用活动时间决定标签集合；服务端的项目顺序只用于首次默认标签。

### 默认 v6

- `/` 默认挂载 v6；`/v6*` 保持现有地址；v6 首次绘制会把 `/` 规范到 `/v6?project=...`。
- classic 兼容入口改为 `/classic`；现有 classic 业务路由 `/project`、`/settings/*`、`/requirements`、`/files` 继续由 classic 路由处理，避免旧书签 404。
- `/classic` 只作为兼容入口，不再是默认入口。浏览器 classic 用例改用 `/classic`。
- 不删除 classic 代码，不修改 classic 业务行为。

### i18n

- 新增 v6 自己的 `src/v6/i18n/`：`Locale = 'zh-CN' | 'en'`、浏览器语言检测、`localStorage['kaiming.locale']` 记忆、`<html lang>` 同步、`{name}` 插值、中英 key 集一致性检查。
- 默认语言按浏览器：`zh-*` → 简体中文，其余 → English；用户选择后持久化，切换即时生效，无需刷新。
- v6 Appearance 的语言按钮启用；切换后顶栏、左栏、页面、空态、错误文案、aria-label、相对时间都使用当前语言。
- v6 全部用户可见文案进入 v6 catalog；不把中文 JSX 留给“后续”。服务端错误原文、项目名、Task/分支标识、模型 id、Git 路径等技术事实不翻译。
- 日期/相对时间用 locale-aware 格式；中文保持“刚刚 / N 分钟前”，英文用 `just now / N min ago` 等词，不改变时间事实。
- 语言 key 使用模块化 catalog（shell / chat / pages / settings / common），build-time 检查中英 key 对齐；负向控制故意删一个 key 证明检查会失败。

## 改动面

| 文件 | 改动 |
|---|---|
| `webapp/src/main.tsx` | `/` → v6；`/classic` 与旧业务路由 → classic |
| `webapp/src/v6/App.tsx` | 语言 Provider、稳定项目标签集合、`+/-` 回调 |
| `webapp/src/v6/shell/TopBar.tsx` | 稳定顺序、+/-、i18n |
| `webapp/src/v6/shell/ProjectRail.tsx`、`ProjectSwitcher.tsx`、`LoginPage.tsx` | i18n、相对时间、aria |
| `webapp/src/v6/**` | 页面文案、aria、空态/错误态迁移到 catalog |
| `webapp/src/v6/i18n/**` | 新增 Provider + 模块 catalog；语言按钮 |
| `webapp/src/v6/settings/SettingsPage.tsx` | Appearance 语言切换；设置页 i18n |
| `webapp/test/v6-project-tabs.test.ts` | 稳定标签顺序、+/- 集合测试 |
| `webapp/test/v6-i18n.test.ts` | key 对齐、默认检测、格式化、负向控制 |
| `browser/v6-html.spec.ts` | 默认 `/`、标签位置不变、语言切换 |
| `browser/*.spec.ts` classic URL | `/classic` 兼容入口 |
| `docs/technicalnew/ui-design.md`、`v6-rebuild.md`、`validation.md`、`gap-register.md` | 默认入口、导航、i18n 状态 |

## 验收

1. 三个项目标签时，依次点击第 2、第 3、第 1 个项目，标签 bounding box 不移动、顺序不变；当前项目始终高亮。
2. `+ 项目` 打开切换器；选择新项目后标签追加并打开；已有项目只切换。
3. `− 项目` 收起一个非当前标签但不删除项目；当前标签仍在，左栏仍显示当前项目；切换器重新选择后标签恢复。
4. 新浏览器访问 `/`（无 `/v6` 地址）直接得到 v6；`/classic` 得到 classic；旧 `/project`、`/settings` 仍可用。
5. 浏览器语言 `en-US` 默认 English；`zh-CN` 默认中文。Appearance 切换语言后顶栏、左栏、页面文案立即变化，刷新后保持。
6. 所有 v6 catalog 中英 key 对齐；负向删 key 测试会失败。
7. 320/390/1100/1440 无横向溢出；项目标签不因切换重排或撑出视口。
8. `npm run typecheck`、`npm run build`、v6 unit tests、v6 browser spec、classic smoke（`/classic`）通过。

## 风险与边界

- 路由默认切换会影响 classic 浏览器用例的入口地址；只改 URL 入口，不改 classic 业务。
- 全量 v6 文案迁移会触碰大量页面；每个页面必须保留真实错误原文和技术标识，不翻译数据。
- 项目标签集合是前端导航状态，不写入 SQLite，不改变项目注册/删除权限。

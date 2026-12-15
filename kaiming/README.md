# kaiming

开明的常驻 Server、MCP 入口、Telegram Bridge 与 Web 前端外壳源码目录。完整文档体系位于仓库根目录与 `docs/`：

- [项目总览 (`README.md`)](../README.md) — 产品定位、核心工作方式与快速开始
- [安装与快速上手 (`docs/install.md`)](../docs/install.md) — 环境要求、首次安装、模型配置与可选能力
- [运行与日常运维 (`docs/operations.md`)](../docs/operations.md) — 全量环境变量、数据目录、MCP、Telegram Bridge、备份升级与故障排查
- [部署与生产实践 (`docs/deployment.md`)](../docs/deployment.md) — `launchd`/`systemd` 托管、反向代理与安全加固
- [技术设计 (`docs/technicalnew/README.md`)](../docs/technicalnew/README.md) — 架构与各链路实现契约

## 常用开发与运行命令

```bash
# 安装依赖与构建前端静态资源（kaiming/web-static/）
npm ci
npm --prefix webapp ci
npm run build

# 启动服务与外围入口
npm start                        # 启动常驻 Server
npm run mcp                      # 启动 stdio MCP 入口
npm run bridge                   # 启动 Telegram 通知与决策桥接（独立进程）
npm run build:gui                # 构建 macOS 原生只读截屏助手 GuiCapture.app（仅 macOS）

# 测试与类型检查
npm test                         # 服务端单元与集成测试
npm --prefix webapp test         # 前端组件与状态测试
npm run typecheck                # 服务端类型检查
npm --prefix webapp run typecheck
npm run test:browser             # Playwright 真实 Chromium + 真实 Server 端到端测试
```

`npm start`、`npm run mcp` 与 `npm run bridge` 均按 `KAIMING_ENV_FILE` → `<KAIMING_DATA_DIR>/.env`（默认 `.kaiming-data/.env`）→ 旧位置 `.env` 的优先级读取配置；缺少 `KAIMING_ACCESS_PASSWORD` 时服务端直接退出。

真实模型检查使用独立的 `config/model.json`（已 gitignore，与服务端 `<dataDir>/models.json` 无关）：

```bash
cp config/model.example.json config/model.json
npm run check:model
npm run check:runtime
npm run check:workflow
npm run check:tools
npm run check:backlog
```

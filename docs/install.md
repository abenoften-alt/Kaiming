# 开明安装与快速上手

**简体中文** | [English](install.en.md)

本页涵盖**环境准备、首次安装、启动登录、模型配置与可选能力开启**。完成本地启动后，可继续查阅：

- **[运行与日常运维指南](operations.md)**：完整环境变量、数据目录、MCP 接入、Telegram Bridge、沙箱/Worktree 运维、备份升级与故障排查
- **[部署与生产实践指南](deployment.md)**：`launchd`/`systemd` 常驻托管、Tailscale/Caddy/Nginx 反向代理与安全加固
- **[项目概览](../README.md)** 与 **[文档索引](INDEX.md)**

---

## 1. 环境要求

| 组件 | 要求 | 说明 |
| :--- | :--- | :--- |
| **操作系统** | macOS 或 Linux（POSIX） | Windows 暂未验证 |
| **Node.js** | **24 LTS**（推荐 `24.22.1+`） | 内置 `node:sqlite` 与原生 TS 运行；低于 `24.22.1` 的 24.x 可运行，但 `officeparser` 可能打印 engine warning |
| **Git** | 2.25+ | 用于仓库检查、交付绑定与 Task 级 `git worktree` 隔离 |
| **OS 沙箱后端** | macOS `/usr/bin/sandbox-exec`（系统自带）<br>Linux `bubblewrap`（`bwrap`） | 默认开启 `KAIMING_SANDBOX=auto`；缺失后端时按 fail-closed 拒绝 `bash`，仅显式 `KAIMING_SANDBOX=off` 允许无沙箱运行 |
| **模型服务** | 任一可用 LLM 端点 | 支持 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages 或本地兼容服务 |

> 无需安装 Docker 或外部数据库；开明不是全局 CLI 命令，克隆到任意目录即可使用。Linux 安装 `bwrap` 命令见 [部署指南 · 宿主机环境准备](deployment.md#22-linux-os-沙箱后端bubblewrap)。

---

## 2. 推荐安装：一键脚本

在仓库根目录执行：

```bash
./scripts/setup.sh
./scripts/start.sh
```

`scripts/setup.sh` 自动完成四步：
1. 检查 Node 24+ 并在 `kaiming/` 与 `kaiming/webapp/` 安装依赖（存在 lockfile 时使用 `npm ci`）；
2. 构建 Web 前端静态资源至 `kaiming/web-static/`；
3. 当数据目录 `.env`（新装默认 `kaiming/.kaiming-data/.env`）与旧位置 `kaiming/.env` 均不存在时，生成随机访问口令（18 字节 Base64URL）并写入 `kaiming/.kaiming-data/.env`（权限 `600`）；
4. 打印访问地址与初始口令。

启动后在浏览器打开：

```text
http://127.0.0.1:4173
```

使用终端打印的 `KAIMING_ACCESS_PASSWORD` 登录。根地址默认进入 v6 工作台（同时适配移动端浏览器）；旧界面保留在 `/classic`。

> 重复运行 `./scripts/setup.sh` **不会覆盖已有 `.env`**，也不会改变访问口令。日常升级代码后再次执行它即可刷新依赖与前端构建。

---

## 3. 手动安装与启动

如果不使用辅助脚本，可在 `kaiming/` 目录下手动执行：

```bash
cd kaiming

# 1. 安装服务端与前端依赖并构建 Web 静态产物
npm ci
npm --prefix webapp ci
npm run build

# 2. 初始化私密配置文件（推荐放在数据目录内）
mkdir -p .kaiming-data
cp .env.example .kaiming-data/.env
chmod 600 .kaiming-data/.env
# 编辑 .kaiming-data/.env，务必将 KAIMING_ACCESS_PASSWORD 改为高强度随机口令

# 3. 启动常驻服务
npm start
```

`npm start` 与 `scripts/start.sh` 均按以下优先级解析配置文件：
1. 显式指定的 `KAIMING_ENV_FILE`
2. `<KAIMING_DATA_DIR>/.env`（默认 `kaiming/.kaiming-data/.env`）
3. 兼容旧位置的 `kaiming/.env`

实际加载的那份 `.env` 会通过 `KAIMING_ENV_FILE` 传递给服务端并加入私有路径屏蔽。缺少 `KAIMING_ACCESS_PASSWORD` 时进程会直接退出（退出码 `2`），不会启动无密码工作台。

---

## 4. 配置模型

### 4.1 在 Web 界面中配置（推荐）

登录后进入右上角 **Settings → Models**：

1. 添加 Provider：填写名称、Base URL 与协议（`openai-completions`、`openai-responses` 或 `anthropic-messages`）；
2. 添加模型 ID，按需声明推理（reasoning）能力与上下文窗口；
3. 保存 API Key（密钥仅保存在服务端，页面不再回显明文）；
4. 选择默认模型并点击测试连接，确认返回正常。

### 4.2 通过环境变量指定默认模型

也可在 `.env` 中预设 Server 级默认模型（需与 `<dataDir>/models.json` 中的 ID 对应）：

```dotenv
KAIMING_MODEL_PROVIDER=deepseek
KAIMING_MODEL_ID=deepseek-flash
```

两者默认均为 `unset`。未配置模型时工作台仍可启动并浏览历史项目、会话、待办与报告，但新输入会排队等待并在界面提示 `MODEL_UNAVAILABLE`，不会静默切换模型。

### 4.3 直接维护模型文件

服务端将模型凭证交由 Pi SDK 管理，对应文件位于数据目录内：

```text
<dataDir>/models.json     Provider 定义（baseUrl / api / apiKey / models）
<dataDir>/auth.json       Pi 认证状态文件（通常为 []）
```

OpenAI 兼容端点示例（`<dataDir>/models.json`）：

```json
{
  "providers": {
    "deepseek": {
      "baseUrl": "https://api.deepseek.com/v1",
      "api": "openai-completions",
      "apiKey": "<your-api-key>",
      "models": [{ "id": "deepseek-flash", "name": "deepseek-flash" }]
    }
  }
}
```

> `kaiming/config/model.json` 仅用于 `npm run check:model` 等真实模型验证脚本，服务端不读取它，且已被 gitignore。

### 4.4 多角色模型分层与搭配建议

模型解析遵循 **「项目内角色 → 全局角色 → 项目默认 → Server 默认」** 四层覆盖规则：
- **强烈建议至少为 `reviewer` 与 `developer` 分配不同模型**，降低同一模型自审盲区（不强制跨厂商，也不替代独立 Review 上下文）；
- `chief` / `designer` 适合上下文窗口更长、规划与抽象能力强的模型；
- `tester` / `settler` 可选用响应较快、指令遵循稳定的模型。

实际生效结果以 **Settings → Models** 中的解析视图为准。

---

## 5. 开启可选能力

以下组件均为可选，不安装不影响工作台核心功能：

### 5.1 浏览器验证工具（Playwright Chromium）

供 `developer` / `tester` 的 `browser` 工具进行真实页面渲染与端到端验证：

```bash
cd kaiming
npx playwright install chromium
```

### 5.2 macOS 原生只读截屏助手（`gui` 工具）

仅 macOS 需要，用于在不放宽测试沙箱权限的前提下截取原生桌面、菜单栏或窗口作为验收证据：

```bash
npm --prefix kaiming run build:gui
```

构建生成 `kaiming/native/GuiCapture.app` 后，在 macOS **「系统设置 → 隐私与安全性 → 录屏」** 中勾选 `Kaiming GUI Capture`。

### 5.3 联网检索增强（`web_search`）

`web_search` 默认按 `DeepSeek → Brave → DuckDuckGo` 顺序尝试。若希望接入 Brave Search，可在 `.env` 中配置 `BRAVE_API_KEY` 后重启服务。

### 5.4 Telegram 桥接安装与首次配置（Telegram Bridge）

Telegram Bridge 是开明内置的独立本地进程（随 `kaiming/` 依赖一起安装，**无需额外安装包**），可将全部项目的待决策交互（`confirm` / `select` / `input`）实时推送到你的 Telegram 私聊并支持直接回复确认。

#### 第 1 步：创建 Bot 并获取用户 ID

1. 在 Telegram 中搜索 **`@BotFather`**，发送 `/newbot`，按提示设置名称与用户名，记下返回的 **Bot Token**（形如 `123456:ABC-DEF...`）。
2. 搜索 **`@userinfobot`**（或 `@raw_data_bot`），向其发送任意消息，记下你自己的**纯数字 User ID**（如 `12345678`）。
3. **关键**：在 Telegram 中打开你刚创建的 Bot 私聊窗口，点击 **Start**（发送 `/start`）。Telegram 要求用户先主动开启私聊，Bot 才能向你推送卡片。

#### 第 2 步：在 `.env` 中写入配置

编辑工作台当前生效的 `.env`（新装为 `kaiming/.kaiming-data/.env`，旧位置为 `kaiming/.env`），追加：

```dotenv
# 必填：BotFather 返回的 Token
TG_BOT_TOKEN=123456:ABC-DEF...

# 必填：允许交互的 Telegram 数字用户 ID 白名单（多个用逗号分隔；仅私聊有效）
TG_ALLOWED_USER_IDS=12345678

# 可选：访问 api.telegram.org 需要代理时配置
# TG_PROXY_URL=http://127.0.0.1:7890
```

> 同一 `.env` 已包含 `KAIMING_ACCESS_PASSWORD` 与 `KAIMING_PORT`，Bridge 会自动复用它们登录本地工作台，无需重复填写。

#### 第 3 步：启动并验证

确保开明主服务（`./scripts/start.sh`）已运行，然后在仓库根目录另开终端执行：

```bash
npm --prefix kaiming run bridge
```

看到如下日志即表示连接与登录均成功：

```text
[kaiming-bridge] ready as @your_bot_name; workbench http://127.0.0.1:4173
```

随后在 Telegram 私聊中向 Bot 发送 `/projects`、`/asks` 或 `/status` 验证连通性：
- `/projects`：查看并切换当前关注的项目
- `/asks`：列出待答问题
- `/status`：查看当前项目进展

> 生产环境长期后台托管（`launchd` / `systemd`）见 [部署指南](deployment.md#3-进程托管与开机自启)；完整环境变量、单实例锁、交互规则与故障排查见 [运行与日常运维](operations.md#5-即时消息桥接telegram-bridge)。

---

## 6. 首次运行自检清单

完成上述步骤后，建议按以下顺序确认工作台状态正常：

1. **启动日志**：终端显示 `workbench listening on http://127.0.0.1:4173 (data: ...)`，无报错退出；
2. **登录访问**：浏览器打开 `http://127.0.0.1:4173`，使用口令成功进入 v6 工作台；
3. **模型连通**：在 **Settings → Models** 测试默认模型通过；
4. **项目接入**：选择你的一个本地 Git 项目目录，在主管对话中确认能正常读取仓库文件与状态；
5. **沙箱状态**：确认会话详情未出现「保护已关闭」警告（说明 OS 沙箱已正常接管）。

---

## 7. 下一步

- 查看全部 25+ 环境变量、数据目录结构、MCP 接入、Telegram Bridge、备份升级与故障排查 → **[运行与日常运维指南](operations.md)**
- 配置 `launchd` / `systemd` 开机自启、Tailscale / Caddy / Nginx 远程安全访问与安全加固 → **[部署与生产实践指南](deployment.md)**

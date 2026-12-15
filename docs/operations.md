# 开明运行与日常运维指南

本页覆盖开明（Kaiming）日常运行中的全部配置、进程形态、数据目录、外部集成（MCP / Telegram Bridge）、沙箱与 Worktree 运维、监控、备份升级及故障排查。

- 首次安装与快速启动见 [安装与启动](install.md)
- 进程托管、反向代理与安全加固见 [部署与生产实践](deployment.md)
- 项目概览与文档总索引见 [README](../README.md) 与 [文档索引](INDEX.md)

---

## 1. 运行形态与进程拓扑

开明采用**单常驻 Server + 独立外围客户端**架构，核心事实统一落在本地 SQLite（WAL 模式）与原生会话文件中：

| 进程 | 启动入口 | 职责 | 生命周期与隔离性 |
| :--- | :--- | :--- | :--- |
| **常驻 Server**（核心） | `./scripts/start.sh` 或 `npm --prefix kaiming start` | 托管 v6/classic Web 前端、JSON-RPC（`/api/v1/rpc`）、SSE 会话流、`/mcp` 端点、Pi Runtime 调度、SQLite 事实源与 OS 沙箱执行 | **同一数据目录全局仅允许一个实例**；关闭浏览器不影响后台 Task 运行 |
| **MCP stdio 子进程**（按需） | `node kaiming/src/mcp/main.ts` 或 `npm --prefix kaiming run mcp` | 供 Claude Code / Codex / Cursor 等外部编码助手通过 stdio 接入 | 优先附着已运行的常驻 Server；仅在无存活实例时拉起进程内工作台并写入 `mcp-instance.json` 锁文件 |
| **Telegram Bridge**（可选） | `npm --prefix kaiming run bridge` | 轮询全部项目待决策交互并推送到 Telegram 私聊，支持远程确认/选择/回复 | 独立 Node 进程，仅通过公开 JSON-RPC 通信、不碰 SQLite；自带 `<stateDir>/bridge.lock` 单实例锁，崩溃或停机不影响 Server |

> **关键约束**：绝不要用两个独立的 Server 进程同时打开同一个 `KAIMING_DATA_DIR`。否则两个调度器会争抢同一批输入队列并破坏会话恢复状态。

---

## 2. 完整环境变量参考

所有环境变量均由工作台或其外围进程在**启动时读取**；修改 `.env` 后需重启对应进程生效。

`.env` 文件解析优先级（`scripts/start.sh`、`npm start`、`npm run mcp`、`npm run bridge` 保持一致）：
1. 显式指定的 `KAIMING_ENV_FILE`
2. 数据目录下的 `<KAIMING_DATA_DIR>/.env`（新装默认为 `kaiming/.kaiming-data/.env`）
3. 兼容旧位置的 `kaiming/.env`

### 2.1 核心服务与认证

| 变量 | 必填 | 默认值 | 说明 |
| :--- | :---: | :--- | :--- |
| `KAIMING_ACCESS_PASSWORD` | **是** | 无 | 浏览器登录与 `/mcp` Bearer 认证的统一访问口令；为空时服务端拒绝启动（退出码 `2`） |
| `KAIMING_HOST` | 否 | `127.0.0.1` | 监听地址；远程访问建议保持回环并配合反向代理或私网隧道，见 [部署指南](deployment.md#4-远程访问与反向代理) |
| `KAIMING_PORT` | 否 | `4173` | 监听端口 |
| `KAIMING_DATA_DIR` | 否 | `./.kaiming-data` | 数据与模型凭证根目录（相对路径按启动目录解析；`scripts/start.sh` 启动时为 `kaiming/.kaiming-data`） |
| `KAIMING_ENV_FILE` | 否 | 自动解析 | 显式指定 `.env` 文件绝对路径；实际加载的 `.env` 会被加入私有路径保护 |

### 2.2 默认模型

| 变量 | 必填 | 默认值 | 说明 |
| :--- | :---: | :--- | :--- |
| `KAIMING_MODEL_PROVIDER` | 否 | `unset` | Server 级默认模型 Provider ID（需与 `<dataDir>/models.json` 一致） |
| `KAIMING_MODEL_ID` | 否 | `unset` | Server 级默认模型 ID；与 `KAIMING_MODEL_PROVIDER` 同为 `unset` 时服务可正常浏览历史，但新输入需在界面配置模型后方可执行 |

### 2.3 运行时限与并发控制

| 变量 | 必填 | 默认值 | 说明 |
| :--- | :---: | :--- | :--- |
| `KAIMING_RUN_STALL_MS` | 否 | `900000`（15 分钟） | 单次 Run 连续无任何 Pi 事件输出超过该时长即中止 |
| `KAIMING_RUN_TOTAL_MS` | 否 | `5400000`（90 分钟） | 单次 Run 计费执行时长上限（等待用户决策或子成员的时间不计入） |
| `KAIMING_BASH_TIMEOUT_SECONDS` | 否 | `600`（10 分钟） | 模型未显式指定 `bash` 超时时的宿主默认值；设为 `0` 关闭默认超时 |
| `KAIMING_MAX_CONCURRENT_SPECIALISTS` | 否 | `4` | 全局同时运行的专业角色（Specialist）会话并发上限 |

### 2.4 OS 执行沙箱调优

| 变量 | 必填 | 默认值 | 说明 |
| :--- | :---: | :--- | :--- |
| `KAIMING_SANDBOX` | 否 | `auto` | OS 文件系统沙箱模式：`auto`（默认，放行 Docker socket）、`strict`（禁止 Docker socket）、`off`（关闭沙箱并在界面显式标示「保护已关闭」） |
| `KAIMING_TOOLCHAIN_CACHE_DIR` | 否 | `${XDG_CACHE_HOME:-~/.cache}/kaiming-toolchains` | 沙箱内共享工具链缓存根目录（必须为绝对路径），承载 npm/pnpm/go/gradle/playwright 等缓存 |
| `KAIMING_SANDBOX_WRITABLE_ROOTS` | 否 | 空 | 逗号分隔的额外可写目录绝对路径列表（用于放行自定义工具缓存或构建目录；工作台私有路径会被自动剔除） |
| `KAIMING_SANDBOX_EXTRA_ENV` | 否 | 空 | 逗号分隔的额外透传环境变量名白名单（如自定义代理或构建变量名，仅匹配合法标识符） |

### 2.5 Git Worktree 与扩展工具

| 变量 | 必填 | 默认值 | 说明 |
| :--- | :---: | :--- | :--- |
| `KAIMING_WORKTREE_ROOT` | 否 | `~/.kaiming-worktrees` | Task 级隔离 Git Worktree 的存放根目录（必须为绝对路径，且不能位于工作台私有目录内） |
| `BRAVE_API_KEY` | 否 | 空 | 启用 Brave Search 作为 `web_search` 检索源（检索优先级：DeepSeek → Brave → DuckDuckGo） |
| `KAIMING_GUI_HELPER` | 否 | `kaiming/native/GuiCapture.app` | macOS 原生只读截屏工具 `gui` 的辅助应用路径（Linux 不支持） |

### 2.6 MCP 外部接入

| 变量 | 必填 | 默认值 | 说明 |
| :--- | :---: | :--- | :--- |
| `KAIMING_MCP_PROJECT` | 否 | 未设置 | 指定默认绑定的项目绝对路径；stdio 模式推荐显式配置，常驻 `/mcp` 端点未配置时每次工具调用必须显式传 `project_path` |
| `KAIMING_MCP_URL` | 否 | 自动探测 | 强制 stdio MCP 附着到指定工作台 URL（如 `http://127.0.0.1:4173`）；目标不可达时直接报错退出，不自启新实例 |

### 2.7 Telegram Bridge（独立进程）

| 变量 | 必填 | 默认值 | 说明 |
| :--- | :---: | :--- | :--- |
| `TG_BOT_TOKEN` | **是** | 无 | Telegram Bot Token（从 `@BotFather` 获取） |
| `TG_ALLOWED_USER_IDS` | **是** | 无 | 逗号分隔的 Telegram 数字用户 ID 白名单；仅接受白名单内私聊，群组/频道和非白名单消息静默丢弃 |
| `TG_CHAT_ID` | 否 | 白名单首个用户 | 卡片推送目的地私聊 ID（若显式设置，必须位于 `TG_ALLOWED_USER_IDS` 内） |
| `KAIMING_URL` | 否 | `http://127.0.0.1:${KAIMING_PORT:-4173}` | 目标工作台地址 |
| `KAIMING_BRIDGE_POLL_MS` | 否 | `2000` | 轮询工作台待决策交互的间隔（毫秒） |
| `KAIMING_BRIDGE_STATE_DIR` | 否 | `${XDG_STATE_HOME:-~/.local/state}/kaiming-bridge` | Bridge 游标、消息映射与单实例锁目录（权限 `0700`） |
| `TG_PROXY_URL` | 否 | 空 | Telegram API 代理 URL（通过 `undici` `ProxyAgent` 显式接入） |
| `TG_API_BASE` | 否 | `https://api.telegram.org` | Telegram Bot API 基础地址（主要用于本地集成测试或自建反代） |

---

## 3. 数据目录与文件系统布局

### 3.1 工作台数据目录（`<KAIMING_DATA_DIR>`）

默认位于 `kaiming/.kaiming-data`：

```text
<dataDir>/
├── .env                       # 访问口令与运行配置（权限 600，新装默认位置）
├── state.db                   # SQLite 主库（项目、会话、输入、Task、报告账本、交互）
├── state.db-wal / -shm        # SQLite WAL 日志与共享内存文件（运行期产生）
├── sessions/*.jsonl           # Pi 原生会话历史（决定历史会话能否无缝续办）
├── models.json                # 模型 Provider 定义与 API Key
├── auth.json                  # Pi 认证状态文件
├── attachments/               # 上传的图片与文档附件
├── work/<sessionId>/web/      # web_fetch 落盘正文
└── mcp-instance.json          # stdio MCP 自启实例时的 PID/Origin 锁文件
```

### 3.2 数据目录之外的相关路径

| 路径 | 职责 | 维护方式 |
| :--- | :--- | :--- |
| 你的各本地项目目录 | 真实源码与 `.dev/` 项目记忆（工作台就地工作，不复制项目） | 由你自己的 Git / 备份策略维护 |
| `kaiming/web-static/` | Web 前端构建产物 | 由 `npm --prefix kaiming run build` 或 `./scripts/setup.sh` 生成 |
| `~/.kaiming-worktrees/` | Task 级 Git Worktree 隔离目录（可由 `KAIMING_WORKTREE_ROOT` 覆盖） | 由工作台在 Task 生命周期中创建与合流清理 |
| `~/.cache/kaiming-toolchains/` | 沙箱共享工具链缓存（可由 `KAIMING_TOOLCHAIN_CACHE_DIR` 覆盖） | 可随时安全清理重建 |
| `~/.local/state/kaiming-bridge/` | Telegram Bridge 的 `state.json` 与 `bridge.lock` | 独立于主数据目录，不存密钥与消息正文 |

> **严禁将项目目录放在 `<KAIMING_DATA_DIR>` 内部**：工作台的文件守卫与 OS 沙箱会将数据目录视为私有禁区，放进去的项目会被拒绝读写。

---

## 4. 外部 Agent 接入（MCP）

开明同时提供 **stdio** 与 **Streamable HTTP（`/mcp`）** 两种 MCP 传输，与浏览器工作台共享同一个 Server、SQLite 事实源、项目固定会话和交付门禁。

### 4.1 stdio 模式（推荐用于 Claude Code / Codex / Cursor）

在外部客户端的 MCP 配置中添加：

```json
{
  "mcpServers": {
    "kaiming": {
      "command": "node",
      "args": ["/absolute/path/to/repo/kaiming/src/mcp/main.ts"],
      "env": {
        "KAIMING_ACCESS_PASSWORD": "<与当前 .env 一致的口令>",
        "KAIMING_DATA_DIR": "/absolute/path/to/repo/kaiming/.kaiming-data",
        "KAIMING_MCP_PROJECT": "/absolute/path/to/your/project"
      }
    }
  }
}
```

运行行为要点：
- **优先附着**：若已设置 `KAIMING_MCP_URL`，或本地默认端口/`mcp-instance.json` 已有存活且应答的 Server，stdio 进程直接附着，不会拉起第二个实例。
- **项目路径显式化**：`KAIMING_MCP_PROJECT` 必须为绝对路径；不要把含口令的客户端配置提交到公开仓库。

### 4.2 常驻 HTTP 端点（`/mcp`）

当常驻 Server 运行在 `http://127.0.0.1:4173` 时，`/mcp` 端点自动挂载（支持 `POST`/`GET`/`DELETE`）：
- **认证**：HTTP Header 携带 `Authorization: Bearer <KAIMING_ACCESS_PASSWORD>`（同源浏览器会话也可复用 Cookie）。
- **多项目路由**：若部署时未设置全局 `KAIMING_MCP_PROJECT`，每次工具调用需在参数中显式传入 `project_path`。

完整工具面、错误码与契约见 [MCP 服务契约](technicalnew/mcp-service.md)。

---

## 5. 即时消息桥接（Telegram Bridge）

Telegram Bridge 允许你在离开电脑时，通过手机 Telegram 私聊实时接收开明所有项目的待决策交互（`confirm` / `select` / `input`）并直接作答，同时支持只读查看项目与任务状态。

### 5.1 启动与验证

首次申请 Bot 与写入 `.env` 的完整安装步骤见 [安装与快速上手 · Telegram 桥接安装](install.md#54-telegram-桥接安装与首次配置telegram-bridge)。配置完成后，确保常驻 Server 已运行，在仓库根目录独立启动 Bridge：

```bash
npm --prefix kaiming run bridge
```

正常启动日志如下：

```text
[kaiming-bridge] ready as @your_bot_name; workbench http://127.0.0.1:4173
```

### 5.2 指令、交互与安全边界

- **内置只读指令**（私聊发送）：
  - `/projects`：查看并切换当前关注的项目
  - `/asks`：列出待答问题
  - `/status`：查看当前项目进展
- **交互方式**：
  - `confirm` / `select`：直接点击消息下方的 Inline 按钮；提交成功后原消息会移除按钮并标记「已选择/已提交」。
  - `input`：对提示消息使用 Telegram 的 **Reply（回复）** 功能提交文本，普通闲聊不会被误判为答案。
- **防重复与跨端同步**：在浏览器已回答的交互，Bridge 会在下一轮对账时自动移除按钮并标记为「已处理或已失效」；同一按钮重复点击会被 `update_id` 与 `expectedRevision` 幂等拦截。
- **一期能力边界**：仅支持私聊（群组/频道消息一律忽略）、只读查看状态与回答待决策交互；不支持从 Telegram 直接向主管派发新开发任务或中止 Task。完整实现契约见 [Telegram Bridge 契约](technicalnew/telegram-bridge.md)。

---

## 6. OS 沙箱与 Worktree 日常运维

### 6.1 OS 沙箱模式切换

在 `.env` 中设置 `KAIMING_SANDBOX` 后重启 Server：

| 模式 | 适用场景 | 行为特征 |
| :--- | :--- | :--- |
| `auto`（默认） | 日常本地开发（推荐） | 强制启用 macOS `sandbox-exec` / Linux `bwrap`；放行 Docker socket；缺后端或探针失败时拒绝执行 `bash`（fail-closed） |
| `strict` | 需要阻断容器逃逸面 | 在 `auto` 基础上进一步禁止访问 Docker socket |
| `off` | 无沙箱后端的受控环境（如受限容器内） | 关闭 OS 沙箱，界面会话详情显式标示「保护已关闭」 |

如果项目构建工具需要写入特定缓存目录或读取特定环境变量，无需关闭沙箱，优先使用：
- `KAIMING_TOOLCHAIN_CACHE_DIR`：指定共享工具链缓存目录
- `KAIMING_SANDBOX_WRITABLE_ROOTS`：逗号分隔追加允许写入的绝对目录
- `KAIMING_SANDBOX_EXTRA_ENV`：逗号分隔追加允许透传的环境变量名

### 6.2 Task 级 Git Worktree 运维

当项目以隔离 Worktree 模式推进并行 Task 时，工作台会在 `KAIMING_WORKTREE_ROOT`（默认 `~/.kaiming-worktrees`）下创建独立的 Git worktree 与分支，不污染主工作区：
- 在 v6 界面中可直接查看当前会话绑定的 Worktree 上下文，并在合流门禁通过后一键将保留分支合并回主工作区。
- 磁盘空间紧张时，请先通过工作台或 `git worktree list` 确认无活跃 Task 正在使用对应目录，再执行 `git worktree remove` / `git worktree prune`。

---

## 7. 进程监控与优雅停机

### 7.1 启动日志核对

正常启动时，标准输出会打印监听地址与实际生效的数据目录：

```text
workbench listening on http://127.0.0.1:4173 (data: /abs/path/to/kaiming/.kaiming-data)
```

### 7.2 实时观察子进程树

仓库内置了 `scripts/watch-kaiming.sh`，可每秒刷新展示工作台 Server 当前派生的全部子进程（如沙箱 bash、测试进程、浏览器进程）：

```bash
# 自动查找正在运行的 src/server/main.ts 进程
./scripts/watch-kaiming.sh

# 或显式指定 Server PID
./scripts/watch-kaiming.sh <PID>
```

### 7.3 优雅停机

向 Server 进程发送 `SIGINT`（Ctrl-C）或 `SIGTERM`（推荐用于 `systemd`/`launchd`）：
- Server 会依次停止调度 Worker、关闭 HTTP 监听、释放 Pi 会话与认证会话、关闭 SQLite 连接并清理本次运行创建的沙箱临时目录。
- 避免直接 `kill -9`，以免遗留未刷盘的 WAL 状态或孤儿沙箱临时目录。

---

## 8. 备份、恢复与版本升级

### 8.1 冷备份（推荐）

先优雅停止 Server，再打包整个数据目录：

```bash
tar -czf kaiming-backup-$(date +%Y%m%d).tgz -C kaiming .kaiming-data
```

- **敏感性**：备份包内包含 `.env`（新装）、`models.json`（API Key）、SQLite 数据库与完整会话历史，请按密钥级别加密或权限保管。
- **旧版迁移注意**：若仍在使用旧路径 `kaiming/.env`，需单独妥善备份该文件。
- **项目源码**：工作台不代管你的项目仓库，请按各自 Git 远端或备份方案处理。

### 8.2 恢复

```bash
# 1. 确保当前工作台已停止
# 2. 解压到原数据目录位置
tar -xzf kaiming-backup-YYYYMMDD.tgz -C kaiming
# 3. 启动工作台（确保 KAIMING_DATA_DIR 与备份时一致）
./scripts/start.sh
```

> 务必将 `state.db` 与 `sessions/*.jsonl` **一起恢复**；缺失 `sessions/*.jsonl` 会导致历史原生 Pi 会话无法续办。

### 8.3 升级

```bash
# 1. 停止工作台并完成备份
# 2. 拉取最新代码
git pull
# 3. 刷新依赖并重新构建前端（不会覆盖已有 .env 或数据目录）
./scripts/setup.sh
# 4. 重新启动（首次启动时自动执行 SQLite schema 迁移）
./scripts/start.sh
```

> **升级排障原则**：如果启动时数据库迁移报错，**切勿删除 `.kaiming-data`** 来“跳过”问题。请立即保留数据目录与完整报错日志，回退代码版本或排查迁移原因。

---

## 9. 故障排查手册

| 现象 | 常见原因 | 排查与处理 |
| :--- | :--- | :--- |
| `scripts/start.sh` 提示 `no env file found` | 尚未初始化 `.env` | 运行 `./scripts/setup.sh`，或按 [安装指南](install.md#3-手动安装与启动) 手动创建 |
| 启动直接退出并提示 `KAIMING_ACCESS_PASSWORD is required` | `.env` 缺少访问口令或口令为空 | 检查实际加载的 `.env`（`<dataDir>/.env` 或 `kaiming/.env`）并设置高强度口令 |
| 登录提示口令错误 | 读错了 `.env` 文件（存在新旧两份 `.env`） | 确认加载优先级：`KAIMING_ENV_FILE` → `<dataDir>/.env` → `kaiming/.env`，对实际生效文件执行 `grep KAIMING_ACCESS_PASSWORD` |
| 打开页面提示前端未构建 / 404 | `kaiming/web-static/index.html` 不存在 | 运行 `npm --prefix kaiming run build` 或 `./scripts/setup.sh` |
| 输入一直排队并提示 `MODEL_UNAVAILABLE` | 未配置模型或 Provider 不可达 | 进入 **Settings → Models** 检查 Base URL、协议与 Key 并点击测试连接；或核对 `<dataDir>/models.json` |
| 角色执行 `bash` 被拒绝（沙箱报错） | Linux 缺 `bwrap` 或内核禁止 userns；或沙箱探针失败 | Linux 安装 `bubblewrap` 并验证 `bwrap --version`；仅在受控隔离环境确认无后端时才显式设 `KAIMING_SANDBOX=off` |
| 浏览器工具返回 `BROWSER_UNAVAILABLE` | 未安装 Playwright Chromium | 执行 `cd kaiming && npx playwright install chromium` |
| macOS `gui` 截屏工具失败或无权限 | 未构建 `GuiCapture.app` 或未授 TCC 录屏权限 | 执行 `npm --prefix kaiming run build:gui`，并在「系统设置 → 隐私与安全性 → 录屏」勾选 `Kaiming GUI Capture` |
| 端口被占用（`EADDRINUSE`） | `4173` 已被旧实例或其他服务占用 | 用 `lsof -i :4173` 检查旧进程并优雅停止，或在 `.env` 修改 `KAIMING_PORT` |
| 远程经反代访问时接口报 `403 FORBIDDEN` | 反向代理未透传正确 `Host` / `Origin` | 检查 Nginx/Caddy 配置中的 `Host` 头与同源策略，见 [部署指南](deployment.md#4-远程访问与反向代理) |
| 流式输出卡顿、很久才一次性吐出 | 反向代理开启了响应缓冲 | 为 `/api/v1/sessions/` 配置 `proxy_buffering off` 与 `proxy_cache off` |
| Telegram Bridge 启动即报错退出 | 已有另一个 Bridge 进程持锁，或口令/Token 错误 | 检查 `bridge.lock` 对应 PID 是否存活；核对 `TG_BOT_TOKEN`、`TG_ALLOWED_USER_IDS` 与 `KAIMING_ACCESS_PASSWORD` |
| npm 安装时打印 Node engine warning | Node 24 小版本低于 `24.22.1` | 升级至 Node 24.22.1+；较早 24.x 通常可运行但建议升级 |

---

## 10. 本地开发与验证命令

在 `kaiming/` 目录下执行：

```bash
cd kaiming

# 构建与类型检查
npm run build                    # 构建前端静态资源到 kaiming/web-static/
npm run typecheck                # 服务端 TypeScript 类型检查
npm --prefix webapp run typecheck # 前端 TypeScript 类型检查

# 自动化测试
npm test                         # 服务端单元与集成测试（Vitest）
npm --prefix webapp test         # 前端组件与状态测试（Vitest）
npm run test:browser             # 构建并运行 Playwright 真实 Chromium + 真实 Server 端到端测试

# 可选服务与辅助工具
npm run mcp                      # 直接启动 stdio MCP 入口
npm run bridge                   # 启动 Telegram Bridge
npm run build:gui                # 构建 macOS GuiCapture.app（仅 macOS）
```

### 真实模型验证（独立配置）

真实模型检查脚本使用单独的 `kaiming/config/model.json`（已 gitignore，与服务端 `<dataDir>/models.json` 互相独立）：

```bash
cd kaiming
cp config/model.example.json config/model.json
# 填入测试用 provider / model / apiKey
npm run check:model
npm run check:runtime
npm run check:workflow
npm run check:tools
npm run check:backlog
```

参与本项目代码与文档交付的流程规范、验证档位（`visual` / `focused` / `broad`）与结算要求见 [AGENTS.md](../AGENTS.md) 与 [任务交付契约](productnew/modules/delivery.md)。

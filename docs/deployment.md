# 开明部署与生产实践指南

本页说明如何将开明（Kaiming）作为**长期常驻、安全可控的自托管工作台**部署在 macOS 或 Linux 主机上，涵盖部署拓扑、进程托管（`launchd` / `systemd` / `tmux`）、远程访问与反向代理（Tailscale / SSH 隧道 / Caddy / Nginx）、安全加固与升级回滚流程。

- 首次安装与模型配置见 [安装与启动](install.md)
- 环境变量全表、MCP / Telegram Bridge 与故障排查见 [运行与日常运维](operations.md)

---

## 1. 部署架构与定位

开明定位为**单用户自托管研发工作台**：
- **零外部中间件依赖**：内置 Node.js `node:sqlite`（WAL 模式），无需安装 Docker、PostgreSQL 或 Redis。
- **直接就地操作仓库**：工作台部署在你的本机或专属开发工作站上，直接读写你授权接入的本地项目目录。
- **不适合作为多租户公网 SaaS**：不存在团队 RBAC、多用户隔离或租户计费体系。

### 推荐部署拓扑

| 拓扑模式 | 适用场景 | 网络监听 | 安全等级 |
| :--- | :--- | :--- | :--- |
| **A. 本机常驻**（推荐） | 个人主力 Mac / Linux 开发机 | `127.0.0.1:4173` | 最高（仅回环访问） |
| **B. 开发机 + 私网隧道**（远程首选） | 在家/手机访问公司或家庭开发工作站（配合 v6 移动端与 Telegram Bridge） | `127.0.0.1:4173` + Tailscale / SSH 隧道 | 高（零公网端口暴露） |
| **C. 内网/域名 HTTPS 反代** | 固定工作站经自有域名与 TLS 访问 | `127.0.0.1:4173` + Caddy / Nginx TLS + 访问控制 | 中高（必须配 HTTPS 与强口令/前置认证） |

```text
  桌面浏览器 / 手机 v6 浏览器 ──(HTTPS / Tailscale / 回环)──► 反向代理 / 隧道（可选）
                                                                │
  外部 Agent (Codex / Claude Code) ──(stdio / /mcp)─────────────┼──► 127.0.0.1:4173
                                                                │    Kaiming Server (Node 24)
  Telegram Bridge (独立进程) ────────(本地 JSON-RPC)────────────┘      ├── SQLite WAL (.kaiming-data)
                                                                       ├── OS Sandbox (sandbox-exec / bwrap)
                                                                       └── 本地项目仓库 & Worktree
```

---

## 2. 宿主机环境准备

### 2.1 基础软件要求

- **操作系统**：macOS 13+ 或现代 Linux（x86_64 / arm64 POSIX）
- **Node.js**：**24 LTS**（推荐 `24.22.1+`），内置 `node:sqlite` 与原生 TypeScript strip-types 支持
- **Git**：2.25+（支持 `git worktree`）

### 2.2 Linux OS 沙箱后端（`bubblewrap`）

Linux 上开明默认启用 `KAIMING_SANDBOX=auto`，强依赖 `bwrap`（缺失时 `bash` 工具会按 fail-closed 原则拒绝执行）：

```bash
# Ubuntu / Debian
sudo apt-get update && sudo apt-get install -y bubblewrap

# Fedora / RHEL / Rocky
sudo dnf install -y bubblewrap

# Arch Linux
sudo pacman -S bubblewrap

# 验证 bwrap 可在非特权 user namespace 下正常工作
bwrap --ro-bind / / --dev /dev --proc /proc -- /bin/true && echo "bwrap OK"
```

> **Ubuntu 24.04+ AppArmor 注意**：若上述探针因 `unprivileged user namespaces` 报错，请检查系统 sysctl/AppArmor 策略，为 `bwrap` 放行 userns 权限，不要盲目关闭 `KAIMING_SANDBOX`。

### 2.3 可选组件准备

- **Playwright Chromium**（供 Agent `browser` 工具验证前端页面）：
  ```bash
  cd kaiming
  npx playwright install chromium
  # Linux 无头服务器建议同时安装系统依赖：
  # npx playwright install-deps chromium
  ```
- **macOS 原生截屏助手**（供 `gui` 工具在沙箱外只读截取桌面/菜单栏）：
  ```bash
  npm --prefix kaiming run build:gui
  ```
  构建完成后，在「系统设置 → 隐私与安全性 → 录屏」中勾选 `Kaiming GUI Capture`（无需给 Node 或终端额外提权）。

---

## 3. 进程托管与开机自启

建议先在仓库根目录完成 `./scripts/setup.sh` 初始化，再通过以下任一方式托管常驻进程。**托管进程发送 `SIGTERM` 停止**，确保 SQLite 刷盘与沙箱临时目录清理。

### 3.1 macOS：`launchd`（推荐）

创建用户级 LaunchAgent：`~/Library/LaunchAgents/io.kaiming.workbench.plist`（将 `/path/to/repo` 与 `/path/to/node-bin` 替换为实际绝对路径，如 Homebrew 的 `/opt/homebrew/bin`）：

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>io.kaiming.workbench</string>

  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>/path/to/repo/scripts/start.sh</string>
  </array>

  <key>WorkingDirectory</key>
  <string>/path/to/repo</string>

  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>

  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>

  <key>StandardOutPath</key>
  <string>/tmp/kaiming-workbench.out.log</string>
  <key>StandardErrorPath</key>
  <string>/tmp/kaiming-workbench.err.log</string>
</dict>
</plist>
```

加载与管理命令：

```bash
# 加载并启动
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/io.kaiming.workbench.plist

# 查看状态与日志
launchctl print gui/$(id -u)/io.kaiming.workbench
tail -f /tmp/kaiming-workbench.out.log /tmp/kaiming-workbench.err.log

# 重启（修改 .env 或升级后）
launchctl kickstart -k gui/$(id -u)/io.kaiming.workbench

# 停止并卸载
launchctl bootout gui/$(id -u)/io.kaiming.workbench
```

> 如需同时托管 Telegram Bridge，可按同样结构新增 `io.kaiming.bridge.plist`，将 `ProgramArguments` 设为 `["/opt/homebrew/bin/npm", "--prefix", "/path/to/repo/kaiming", "run", "bridge"]`。

### 3.2 Linux：`systemd`（推荐）

推荐使用当前开发用户的 **用户级 systemd 服务**（避免以 `root` 运行导致项目文件属主错乱及 `bwrap` 权限异常）。

1. 创建 `~/.config/systemd/user/kaiming.service`：

```ini
[Unit]
Description=Kaiming Self-Hosted AI Engineering Workbench
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/path/to/repo
ExecStart=/bin/bash /path/to/repo/scripts/start.sh
Restart=on-failure
RestartSec=5
KillSignal=SIGTERM
TimeoutStopSec=30
Environment=PATH=/usr/local/bin:/usr/bin:/bin

[Install]
WantedBy=default.target
```

2. （可选）创建 Telegram Bridge 服务 `~/.config/systemd/user/kaiming-bridge.service`：

```ini
[Unit]
Description=Kaiming Telegram Notification Bridge
After=kaiming.service
Wants=kaiming.service

[Service]
Type=simple
WorkingDirectory=/path/to/repo/kaiming
ExecStart=/usr/bin/env npm run bridge
Restart=on-failure
RestartSec=5
KillSignal=SIGTERM
TimeoutStopSec=15
Environment=PATH=/usr/local/bin:/usr/bin:/bin

[Install]
WantedBy=default.target
```

3. 启用与管理：

```bash
# 重载配置并启动
systemctl --user daemon-reload
systemctl --user enable --now kaiming.service

# 如需用户退出 SSH 后服务继续常驻，开启 linger（只需一次）
sudo loginctl enable-linger "$USER"

# 查看状态与日志
systemctl --user status kaiming.service
journalctl --user -u kaiming.service -f

# 升级或改配置后重启
systemctl --user restart kaiming.service
```

### 3.3 轻量常驻：`tmux`

适合快速试用或临时工作站：

```bash
tmux new -s kaiming -d 'cd /path/to/repo && ./scripts/start.sh'
# 查看实时输出：tmux attach -t kaiming（按 Ctrl-B 再按 D 脱离）
```

---

## 4. 远程访问与反向代理

开明默认仅绑定 `127.0.0.1:4173`。**切勿直接把 `KAIMING_HOST=0.0.0.0` 裸露到公网**——明文 HTTP 会泄露登录口令与会话 Cookie。

### 4.1 方案 A：Tailscale / SSH 隧道（最推荐）

无需开放公网端口或维护证书，Server 始终保持 `KAIMING_HOST=127.0.0.1`：

- **SSH 端口转发**：
  ```bash
  ssh -N -L 4173:127.0.0.1:4173 user@your-workstation
  ```
  然后在本地浏览器打开 `http://127.0.0.1:4173`。
- **Tailscale Serve**（自动提供私网 HTTPS，手机浏览器可直接打开 v6 移动端界面）：
  ```bash
  tailscale serve --bg http://127.0.0.1:4173
  ```

### 4.2 方案 B：Caddy 反向代理（自动 HTTPS）

Caddy 原生支持 SSE 流式转发与自动签发 TLS 证书：

```caddyfile
kaiming.example.com {
    reverse_proxy 127.0.0.1:4173 {
        flush_interval -1
        header_up Host {host}
    }
}
```

### 4.3 方案 C：Nginx 反向代理

配置 Nginx 时必须满足三个关键要求：
1. **关闭响应缓冲**：SSE 流端点 `/api/v1/sessions/<id>/stream` 需要实时推送事件；
2. **透传 `Host` 与 `Origin`**：工作台对 `/api/v1/rpc` 与 `/mcp` 强制执行同源检查（`Origin` 必须匹配 `http(s)://<Host>`）；
3. **调大上传限制**：`/api/v1/uploads` 支持上传图片与文档附件，需放宽 `client_max_body_size`。

```nginx
server {
    listen 443 ssl http2;
    server_name kaiming.example.com;

    ssl_certificate     /etc/letsencrypt/live/kaiming.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/kaiming.example.com/privkey.pem;

    client_max_body_size 32m;

    # SSE 会话事件流：关闭缓冲与超时中断
    location ~ ^/api/v1/sessions/[^/]+/stream$ {
        proxy_pass http://127.0.0.1:4173;
        proxy_http_version 1.1;
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_cache off;
        chunked_transfer_encoding off;
        proxy_read_timeout 3600s;
    }

    # 主页面、JSON-RPC、附件与 /mcp 端点
    location / {
        proxy_pass http://127.0.0.1:4173;
        proxy_http_version 1.1;
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_read_timeout 300s;
    }
}
```

> **安全建议**：如果部署在公网域名，强烈建议在反向代理层额外叠加 IP 白名单、Cloudflare Access、Authentik 或 HTTP Basic Auth 作为外层纵深防御。

---

## 5. 安全模型与加固清单

### 5.1 认证与会话安全

- **访问口令**：`KAIMING_ACCESS_PASSWORD` 通过恒定时间摘要比对校验；建议使用至少 24 字节随机串（`setup.sh` 默认生成 18 字节 Base64URL 随机串）。
- **浏览器会话**：登录签发 `HttpOnly; SameSite=Strict` 的 `kaiming_session` Cookie（默认 12 小时空闲过期，活跃请求自动续期）；所有写 RPC 额外校验 `x-kaiming-csrf` 头与同源 `Origin`。
- **机器客户端（`/mcp`）**：支持 `Authorization: Bearer <KAIMING_ACCESS_PASSWORD>`，同样校验同源 `Origin`。

### 5.2 文件权限与私有存储屏蔽

- 实际加载的 `.env` 保持 `chmod 600`；数据目录 `<KAIMING_DATA_DIR>` 保持 `chmod 700`；Telegram Bridge 状态目录保持 `chmod 700`（`state.json` 为 `chmod 600`）。
- 工作台数据目录（数据库、凭证、会话历史）与**实际加载的那份 `.env`** 均受文件工具守卫与 OS 沙箱内核规则双重屏蔽——即使在工作台内自举开发开明仓库本身，Agent 也无法通过 `read`/`grep`/`bash` 读取这些敏感文件。
- 严禁将 `.env`、`kaiming/config/model.json` 或 `.kaiming-data/` 提交至任何 Git 仓库。

### 5.3 OS 沙箱权限矩阵与边界声明

| 角色 / 场景 | `bash` 权限 | 项目工作区 | 项目 `.git` | `.git/hooks` |
| :--- | :---: | :---: | :---: | :---: |
| **主管 (`chief`)** | 沙箱只读 | 只读 | 只读 | 只读 |
| **设计 / 开发 / 测试 (`designer` / `developer` / `tester`)** | 沙箱可写工作区 | 可写 | 只读 | 只读 |
| **结算 (`settler`)** | 沙箱可写 `.git` | 可写 | 可写 | 只读 |
| **审核 / 调查 / read Task** | 无 `bash` 工具 | 只读工具 | 只读 | 只读 |

**明确不在沙箱保护范围内的边界**：
- `auto` 放行 Docker socket，`strict` 禁止；两者均保留网络访问与 SSH Agent。
- 项目目录自身的 `.env`、用户 Home 下其他密钥、Docker 挂载宿主机路径及远端网络副作用**不在本机文件沙箱保护范围内**。
- **处理来源不可信的外部代码仓库时**，请将整个工作台运行在独立虚拟机、容器或隔离系统用户下。

---

## 6. 升级、回滚与灾备演练

### 6.1 标准升级步骤

```bash
# 1. 优雅停止服务（以 systemd 为例；macOS 使用 launchctl bootout）
systemctl --user stop kaiming.service
systemctl --user stop kaiming-bridge.service 2>/dev/null || true

# 2. 冷备份数据目录（保留版本号或日期）
tar -czf ~/kaiming-backup-$(date +%Y%m%d-%H%M).tgz -C /path/to/repo/kaiming .kaiming-data

# 3. 拉取新版本并重新构建
cd /path/to/repo
git pull --ff-only
./scripts/setup.sh

# 4. 启动并检查日志
systemctl --user start kaiming.service
journalctl --user -u kaiming.service -n 50 --no-pager
```

### 6.2 升级异常回滚

如果新版本启动失败或数据库迁移报错：
1. 立即停止服务，**保留报错日志，不要删除现场 `.kaiming-data`**；
2. 将仓库切回升级前 commit：`git checkout <previous-commit>` 并执行 `./scripts/setup.sh`；
3. 将故障现场目录改名留证后，从升级前的 `kaiming-backup-*.tgz` 恢复 `.kaiming-data`；
4. 重新启动服务并确认项目、会话与待办列表正常。

---

## 7. 生产上线前检查清单

- [ ] Node.js 为 `24.22.1+` LTS，`git --version` 正常
- [ ] OS 沙箱探针通过（macOS `/usr/bin/sandbox-exec` 存在；Linux `bwrap` 测试通过），未意外配置 `KAIMING_SANDBOX=off`
- [ ] `KAIMING_ACCESS_PASSWORD` 已设为高强度随机口令，`.env` 权限为 `600`
- [ ] 监听地址保持 `127.0.0.1`；远程访问已通过 Tailscale / SSH 隧道或带 HTTPS + SSE 无缓冲的反向代理
- [ ] 进程托管配置为 `SIGTERM` 优雅停机，并已验证重启后会话与 Task 正常恢复
- [ ] 已在 **Settings → Models** 完成默认模型（及建议的独立 `reviewer` 模型）连通性测试
- [ ] 已建立定期备份 `<KAIMING_DATA_DIR>`（含 `state.db`、`sessions/*.jsonl`、`models.json`、`.env`）的例行计划

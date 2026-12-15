# Kaiming Installation & Quick Start

[简体中文](install.md) | **English**

This guide covers **system requirements, initial installation, first sign-in, model configuration, and optional capabilities**. Once the workbench is running locally, continue with:

- **[Operations & Runbook (`docs/operations.md`, Chinese)](operations.md)**: full environment variable reference, data directory layout, MCP integration, Telegram Bridge, sandbox/worktree ops, backup/upgrade, and troubleshooting
- **[Deployment & Production Guide (`docs/deployment.md`, Chinese)](deployment.md)**: `launchd`/`systemd` process supervision, Tailscale/Caddy/Nginx reverse proxy, and security hardening
- **[Project Overview](../README.en.md)** and **[Documentation Index](INDEX.md)**

---

## 1. Requirements

| Component | Requirement | Notes |
| :--- | :--- | :--- |
| **OS** | macOS or Linux (POSIX) | Windows is unverified |
| **Node.js** | **24 LTS** (`24.22.1+` recommended) | Built-in `node:sqlite` and native TS execution; earlier 24.x works, though `officeparser` may print an engine warning |
| **Git** | 2.25+ | Required for repo checks, delivery binding, and Task-level `git worktree` isolation |
| **OS Sandbox Backend** | macOS `/usr/bin/sandbox-exec` (built-in)<br>Linux `bubblewrap` (`bwrap`) | `KAIMING_SANDBOX=auto` is enabled by default; missing backend fails closed (refuses `bash`) unless `KAIMING_SANDBOX=off` is explicitly set |
| **Model Endpoint** | Any supported LLM API | OpenAI Chat Completions, OpenAI Responses, Anthropic Messages, or local OpenAI-compatible services |

> Docker and external databases are not required. Kaiming is not a global CLI—clone the repository anywhere. For Linux `bwrap` installation and AppArmor userns verification, see [Deployment Guide](deployment.md).

---

## 2. Recommended Install: Setup Script

From the repository root:

```bash
./scripts/setup.sh
./scripts/start.sh
```

`scripts/setup.sh` performs four steps:
1. Checks Node 24+ and installs dependencies in `kaiming/` and `kaiming/webapp/` (`npm ci` when lockfiles exist);
2. Builds the static frontend bundle into `kaiming/web-static/`;
3. Generates a random access password (18-byte Base64URL) and writes `kaiming/.kaiming-data/.env` (mode `600`) if neither the data-directory `.env` nor legacy `kaiming/.env` exists;
4. Prints the local URL and initial password.

Open in your browser:

```text
http://127.0.0.1:4173
```

Sign in with the printed `KAIMING_ACCESS_PASSWORD`. The root path opens the v6 workbench (desktop & mobile responsive); the legacy UI remains available at `/classic`.

> Re-running `./scripts/setup.sh` **never overwrites an existing `.env`** and never changes your password. Re-run it after `git pull` to refresh dependencies and rebuild the UI.

---

## 3. Manual Install & Start

Without the helper scripts:

```bash
cd kaiming

# 1. Install server & webapp dependencies and build the static UI
npm ci
npm --prefix webapp ci
npm run build

# 2. Create the private env file (data directory is recommended)
mkdir -p .kaiming-data
cp .env.example .kaiming-data/.env
chmod 600 .kaiming-data/.env
# Edit .kaiming-data/.env and set a strong KAIMING_ACCESS_PASSWORD

# 3. Start the resident server
npm start
```

Both `npm start` and `scripts/start.sh` resolve `.env` in the same order:
1. Explicit `KAIMING_ENV_FILE`
2. `<KAIMING_DATA_DIR>/.env` (default `kaiming/.kaiming-data/.env`)
3. Legacy `kaiming/.env`

The actually loaded `.env` is passed via `KAIMING_ENV_FILE` and protected as an exact private path. Without `KAIMING_ACCESS_PASSWORD`, the server exits immediately (exit code `2`) rather than booting passwordless.

---

## 4. Configure Models

### 4.1 In the Web UI (Recommended)

Sign in and open **Settings → Models**:

1. Add a provider: name, Base URL, and protocol (`openai-completions`, `openai-responses`, or `anthropic-messages`);
2. Add model IDs and optionally declare reasoning support and context window;
3. Save the API key (stored server-side only; never displayed again in plaintext);
4. Select a default model and click Test Connection.

### 4.2 Via Environment Variables

You can set a server-level default model in `.env` (must match `<dataDir>/models.json`):

```dotenv
KAIMING_MODEL_PROVIDER=deepseek
KAIMING_MODEL_ID=deepseek-flash
```

Both default to `unset`. When unset, the workbench still boots and lets you browse projects, sessions, backlog, and reports, while new inputs stay queued with `MODEL_UNAVAILABLE` rather than silently falling back to another model.

### 4.3 Maintaining Model Files Directly

The server delegates credentials to the Pi SDK inside the data directory:

```text
<dataDir>/models.json     Provider definitions (baseUrl / api / apiKey / models)
<dataDir>/auth.json       Pi auth state (typically [])
```

Example OpenAI-compatible provider (`<dataDir>/models.json`):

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

> `kaiming/config/model.json` is used only by real-model check scripts (`npm run check:model`, etc.); the server never reads it and it is gitignored.

### 4.4 Role-Based Model Layering & Pairing Tips

Models resolve in four layers: **project role → global role → project default → server default**:
- **Assign a different model to `reviewer` than `developer`** to reduce shared blind spots (cross-vendor is optional; this complements rather than replaces isolated Review contexts);
- Use longer-context reasoning models for `chief` / `designer`, and fast, reliable models for `tester` / `settler`.

Check the resolved effective model for each role in **Settings → Models**.

---

## 5. Optional Capabilities

All items below are optional and do not block core workbench features:

### 5.1 Browser Verification Tool (Playwright Chromium)

Enables the `browser` tool for `developer` / `tester` to verify web UIs in real Chromium:

```bash
cd kaiming
npx playwright install chromium
```

### 5.2 macOS Native Read-Only Screenshot Helper (`gui` tool)

macOS only—captures native desktop, menu bar, or window screenshots without widening the tester sandbox:

```bash
npm --prefix kaiming run build:gui
```

After building `kaiming/native/GuiCapture.app`, grant Screen Recording permission to `Kaiming GUI Capture` under **System Settings → Privacy & Security → Screen Recording**.

### 5.3 Web Search Enhancement (`web_search`)

`web_search` tries providers in order: `DeepSeek → Brave → DuckDuckGo`. Set `BRAVE_API_KEY` in `.env` and restart the server to enable Brave Search.

### 5.4 Telegram Bridge Installation & First-Time Setup

Telegram Bridge is a built-in standalone local process (**no extra npm packages needed** beyond `kaiming/`). It relays pending decisions (`confirm` / `select` / `input`) across all projects to your Telegram private chat and syncs responses back to the workbench.

#### Step 1: Create a Bot & Find Your Numeric User ID

1. Message **`@BotFather`** in Telegram, send `/newbot`, and save the generated **Bot Token** (`123456:ABC-DEF...`).
2. Message **`@userinfobot`** (or `@raw_data_bot`) to get your **numeric Telegram User ID** (e.g., `12345678`).
3. **Important**: Open a private chat with your newly created bot and tap **Start** (`/start`)—Telegram requires users to initiate the chat before a bot can send messages.

#### Step 2: Add Configuration to `.env`

Append the following to the active `.env` file (`kaiming/.kaiming-data/.env` for new installs, or legacy `kaiming/.env`):

```dotenv
# Required: token from @BotFather
TG_BOT_TOKEN=123456:ABC-DEF...

# Required: comma-separated numeric Telegram user IDs allowed in private chat
TG_ALLOWED_USER_IDS=12345678

# Optional: proxy URL if api.telegram.org requires a proxy
# TG_PROXY_URL=http://127.0.0.1:7890
```

> Bridge automatically reuses `KAIMING_ACCESS_PASSWORD` and `KAIMING_PORT` from the same `.env`.

#### Step 3: Start & Verify

With the main Kaiming server running (`./scripts/start.sh`), launch Bridge in another terminal from the repo root:

```bash
npm --prefix kaiming run bridge
```

A healthy startup prints:

```text
[kaiming-bridge] ready as @your_bot_name; workbench http://127.0.0.1:4173
```

Send `/projects`, `/asks`, or `/status` to your bot in private chat to verify:
- `/projects`: list and switch the focused project
- `/asks`: list pending decisions
- `/status`: inspect current project progress

> For background supervision (`launchd` / `systemd`), see [Deployment Guide (Chinese)](deployment.md); for full env vars, lock behavior, and troubleshooting, see [Operations & Runbook (Chinese)](operations.md).

---

## 6. First-Run Verification Checklist

1. **Startup log**: terminal prints `workbench listening on http://127.0.0.1:4173 (data: ...)` cleanly;
2. **Sign in**: open `http://127.0.0.1:4173` and reach the v6 workbench with your access password;
3. **Model check**: test connection in **Settings → Models** succeeds;
4. **Project access**: attach a local Git repository and confirm the Chief can inspect files and repo status;
5. **Sandbox active**: verify session details do not display a "protection off" warning.

---

## 7. Next Steps

- Full environment variable reference (25+ vars), data directory layout, MCP setup, Telegram Bridge, backup/upgrade, and troubleshooting → **[Operations & Runbook (Chinese)](operations.md)**
- `launchd` / `systemd` daemonization, Tailscale / Caddy / Nginx reverse proxy, and security hardening → **[Deployment Guide (Chinese)](deployment.md)**

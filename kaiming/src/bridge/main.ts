/**
 * `npm run bridge`: a separate local process that relays pending interactions to Telegram. It is
 * not a child of the workbench and never opens the database; stopping it leaves Server and Tasks
 * untouched. Configuration is environment-only so no secret is written to disk.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { RpcClient } from './rpc-client.ts';
import { BridgeRunner } from './runner.ts';
import { StateStore, defaultStateDir } from './state-store.ts';
import { TelegramApi, TelegramError } from './telegram.ts';
import type { BridgeConfig } from './types.ts';

const POLL_BACKOFF_MS = [1000, 2000, 5000, 15_000, 30_000] as const;

function log(line: string): void {
  process.stderr.write(`[kaiming-bridge] ${line}\n`);
}

function fail(line: string): never {
  throw new Error(line);
}

function readConfig(): BridgeConfig {
  const password = process.env['KAIMING_ACCESS_PASSWORD'] ?? '';
  if (password.trim() === '') fail('KAIMING_ACCESS_PASSWORD is required');
  const token = process.env['TG_BOT_TOKEN'] ?? '';
  if (token.trim() === '') fail('TG_BOT_TOKEN is required');
  const users = parseUsers(process.env['TG_ALLOWED_USER_IDS'] ?? '');
  if (users.length === 0) fail('TG_ALLOWED_USER_IDS must list at least one Telegram user id');
  const chat = process.env['TG_CHAT_ID'];
  const chatId = chat === undefined || chat.trim() === '' ? users[0] : Number(chat);
  if (chatId === undefined || !Number.isSafeInteger(chatId) || chatId <= 0 || !users.includes(chatId)) {
    fail('TG_CHAT_ID must be a whitelisted private user id');
  }
  const port = process.env['KAIMING_PORT'] ?? '4173';
  const kaimingUrl = (process.env['KAIMING_URL'] ?? `http://127.0.0.1:${port}`).replace(/\/+$/, '');
  const poll = Number(process.env['KAIMING_BRIDGE_POLL_MS'] ?? '2000');
  const pollMs = Number.isFinite(poll) ? Math.min(60_000, Math.max(500, Math.trunc(poll))) : 2000;
  const proxy = process.env['TG_PROXY_URL'];
  return {
    kaimingUrl,
    accessPassword: password,
    telegramToken: token,
    allowedUserIds: users,
    chatId,
    apiBase: (process.env['TG_API_BASE'] ?? 'https://api.telegram.org').replace(/\/+$/, ''),
    stateDir: process.env['KAIMING_BRIDGE_STATE_DIR'] ?? defaultStateDir(),
    pollMs,
    proxyUrl: proxy === undefined || proxy.trim() === '' ? null : proxy,
  };
}

function parseUsers(value: string): number[] {
  const users: number[] = [];
  for (const part of value.split(/[,\s]+/)) {
    if (part === '') continue;
    const id = Number(part);
    if (Number.isSafeInteger(id) && id > 0 && !users.includes(id)) users.push(id);
  }
  return users;
}

function acquireLock(path: string): () => void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      writeFileSync(path, JSON.stringify({ pid: process.pid }), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
      return () => rmSync(path, { force: true });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EEXIST') throw error;
      const pid = readLockPid(path);
      if (pid !== null) {
        if (alive(pid)) throw new Error(`another bridge is already running (pid ${String(pid)})`);
        rmSync(path, { force: true });
        continue;
      }
      // An owner may be between `wx` creation and writing its pid. Do not steal a fresh lock.
      let age = 0;
      try {
        age = Date.now() - statSync(path).mtimeMs;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw error;
      }
      if (age < 5000) throw new Error('another bridge is starting; retry in a moment');
      rmSync(path, { force: true });
    }
  }
  throw new Error(`could not acquire the bridge lock at ${path}`);
}

function readLockPid(path: string): number | null {
  try {
    const value = JSON.parse(readFileSync(path, 'utf8')) as { pid?: unknown };
    return typeof value.pid === 'number' && Number.isSafeInteger(value.pid) ? value.pid : null;
  } catch {
    return null;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  if (signal.aborted) {
    resolve();
    return promise;
  }
  let timer: NodeJS.Timeout;
  const onAbort = (): void => {
    clearTimeout(timer);
    resolve();
  };
  timer = setTimeout(() => {
    signal.removeEventListener('abort', onAbort);
    resolve();
  }, ms);
  signal.addEventListener('abort', onAbort, { once: true });
  return promise;
}

async function main(): Promise<void> {
  const config = readConfig();
  if (!existsSync(config.stateDir)) mkdirSync(config.stateDir, { recursive: true, mode: 0o700 });
  const release = acquireLock(join(config.stateDir, 'bridge.lock'));
  const stateStore = new StateStore(config.stateDir);
  stateStore.assertWritable();
  const state = stateStore.load();
  const rpc = new RpcClient({
    baseUrl: config.kaimingUrl,
    accessPassword: config.accessPassword,
    log,
  });
  const telegram = new TelegramApi({
    token: config.telegramToken,
    apiBase: config.apiBase,
    proxyUrl: config.proxyUrl,
    log,
  });
  const runner = new BridgeRunner({ config, rpc, telegram, stateStore, state, log });
  const abort = new AbortController();
  let stopping = false;

  const shutdown = (signal: string): void => {
    if (stopping) return;
    stopping = true;
    log(`stopping (${signal})`);
    abort.abort();
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  try {
    await rpc.login();
    const me = await telegram.getMe();
    log(`ready as @${me.username ?? String(me.id)}; workbench ${config.kaimingUrl}`);
  } catch (error) {
    release();
    throw error;
  }

  const pollLoop = async (): Promise<void> => {
    let backoff = 0;
    while (!abort.signal.aborted) {
      try {
        await runner.syncOnce();
        backoff = 0;
      } catch (error) {
        const retryAfter = error instanceof TelegramError ? error.retryAfter : null;
        const rateLimited = retryAfter !== null;
        const retry = retryAfter !== null
          ? Math.max(1000, retryAfter * 1000)
          : (POLL_BACKOFF_MS[backoff] ?? 30_000);
        log(`poll failed: ${error instanceof Error ? error.message : String(error)}`);
        await sleep(retry, abort.signal);
        if (!rateLimited) backoff = Math.min(POLL_BACKOFF_MS.length - 1, backoff + 1);
        continue;
      }
      await sleep(config.pollMs, abort.signal);
    }
  };

  const telegramLoop = async (): Promise<void> => {
    let delay = 1000;
    while (!abort.signal.aborted) {
      try {
        const offset = runner.updateId === null ? null : runner.updateId + 1;
        const updates = await telegram.getUpdates(offset, abort.signal);
        for (const update of updates) {
          if (abort.signal.aborted) break;
          await runner.handleUpdate(update);
        }
        delay = 1000;
      } catch (error) {
        if (abort.signal.aborted) break;
        const retry = error instanceof TelegramError && error.retryAfter !== null
          ? Math.max(1000, error.retryAfter * 1000)
          : delay;
        log(`telegram failed: ${error instanceof Error ? error.message : String(error)}`);
        await sleep(retry, abort.signal);
        delay = Math.min(30_000, delay * 2);
      }
    }
  };

  await Promise.allSettled([pollLoop(), telegramLoop()]);
  release();
  log('stopped');
}

try {
  await main();
} catch (error) {
  log(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}

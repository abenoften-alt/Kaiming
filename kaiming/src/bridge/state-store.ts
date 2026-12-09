/**
 * The bridge's own state file. It carries message ids and the Telegram update cursor so a restart
 * can still map an old button to the interaction it was sent for. It carries no secrets and no
 * question/answer bodies; those stay in the workbench's WAL.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { emptyState, type BridgeState, type MessageRecord } from './types.ts';

export function defaultStateDir(): string {
  const base = process.env['XDG_STATE_HOME'] ?? join(homedir(), '.local', 'state');
  return join(base, 'kaiming-bridge');
}

export class StateStore {
  readonly path: string;

  constructor(dir: string) {
    this.path = join(dir, 'state.json');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    try {
      chmodSync(dir, 0o700);
    } catch {
      // A platform that cannot chmod still gets the file mode below; do not fail startup for it.
    }
  }

  assertWritable(): void {
    const probe = `${this.path}.write-probe-${String(process.pid)}`;
    writeFileSync(probe, '', { encoding: 'utf8', mode: 0o600 });
    rmSync(probe, { force: true });
  }

  load(): BridgeState {
    if (!existsSync(this.path)) return emptyState();
    let text: string;
    try {
      text = readFileSync(this.path, 'utf8');
    } catch {
      return emptyState();
    }
    try {
      return normalize(JSON.parse(text) as unknown);
    } catch {
      const corrupt = `${this.path}.corrupt-${String(Date.now())}`;
      try {
        renameSync(this.path, corrupt);
      } catch {
        // If even the rename fails, starting empty is still better than refusing to run.
      }
      return emptyState();
    }
  }

  save(state: BridgeState): void {
    const temporary = `${this.path}.${String(process.pid)}.${String(Date.now())}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    try {
      chmodSync(temporary, 0o600);
    } catch {
      // Best effort; writeFileSync already requested 0600.
    }
    renameSync(temporary, this.path);
  }
}

function normalize(value: unknown): BridgeState {
  if (typeof value !== 'object' || value === null) return emptyState();
  const record = value as Record<string, unknown>;
  const telegram = typeof record['telegram'] === 'object' && record['telegram'] !== null
    ? (record['telegram'] as Record<string, unknown>)
    : {};
  const updateId = telegram['updateId'];
  const focus: Record<string, string> = {};
  if (typeof record['focus'] === 'object' && record['focus'] !== null) {
    for (const [key, entry] of Object.entries(record['focus'] as Record<string, unknown>)) {
      if (typeof entry === 'string') focus[key] = entry;
    }
  }
  const messages: Record<string, MessageRecord> = {};
  if (typeof record['messages'] === 'object' && record['messages'] !== null) {
    for (const [key, entry] of Object.entries(record['messages'] as Record<string, unknown>)) {
      if (typeof entry !== 'object' || entry === null) continue;
      const row = entry as Record<string, unknown>;
      if (
        typeof row['chatId'] !== 'number' ||
        typeof row['messageId'] !== 'number' ||
        typeof row['projectId'] !== 'string' ||
        typeof row['revision'] !== 'number' ||
        typeof row['method'] !== 'string'
      ) {
        continue;
      }
      const options = row['options'];
      messages[key] = {
        chatId: row['chatId'],
        messageId: row['messageId'],
        projectId: row['projectId'],
        revision: row['revision'],
        method: row['method'],
        options: Array.isArray(options) && options.every((item) => typeof item === 'string') ? options : null,
      };
    }
  }
  return {
    version: 1,
    telegram: { updateId: typeof updateId === 'number' ? updateId : null },
    focus,
    messages,
  };
}

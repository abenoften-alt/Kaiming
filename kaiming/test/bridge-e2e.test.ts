import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AuthService } from '../src/server/auth.ts';
import { createWorkbenchServer, type WorkbenchServer } from '../src/server/http.ts';
import { registerReadMethods } from '../src/server/read-methods.ts';
import { registerWriteMethods } from '../src/server/write-methods.ts';
import { RpcRouter } from '../src/server/rpc.ts';
import { Store } from '../src/store/store.ts';
import { BridgeRunner } from '../src/bridge/runner.ts';
import { RpcClient } from '../src/bridge/rpc-client.ts';
import { StateStore } from '../src/bridge/state-store.ts';
import { emptyState, type BridgeConfig, type CardButton, type SentMessage, type TelegramPort, type TelegramUpdate } from '../src/bridge/types.ts';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

class FakeTelegram implements TelegramPort {
  sent: Array<{ chatId: number; text: string; buttons: readonly (readonly CardButton[])[] }> = [];
  edits: Array<{ chatId: number; messageId: number; text: string; buttons: readonly (readonly CardButton[])[] }> = [];
  answers: string[] = [];
  async getUpdates(): Promise<TelegramUpdate[]> { return []; }
  async sendMessage(chatId: number, text: string, buttons: readonly (readonly CardButton[])[]): Promise<SentMessage> {
    this.sent.push({ chatId, text, buttons });
    return { chatId, messageId: 700 + this.sent.length };
  }
  async editMessage(chatId: number, messageId: number, text: string, buttons: readonly (readonly CardButton[])[]): Promise<void> {
    this.edits.push({ chatId, messageId, text, buttons });
  }
  async answerCallback(callbackId: string, text: string): Promise<void> {
    this.answers.push(`${callbackId}:${text}`);
  }
}

interface Harness {
  readonly runner: BridgeRunner;
  readonly rpc: RpcClient;
  readonly telegram: FakeTelegram;
  readonly store: Store;
  readonly stateStore: StateStore;
  readonly interactionId: string;
}

async function harness(): Promise<Harness> {
  const root = mkdtempSync(join(tmpdir(), 'kaiming-bridge-e2e-'));
  const projectRoot = join(root, 'alpha');
  mkdirSync(projectRoot, { recursive: true });
  const store = new Store({ path: join(root, 'state.db'), serverEpoch: 1 });
  const projectId = 'p-1';
  store.createProject({ id: projectId, realPath: realpathSync(projectRoot) });
  store.createSession({ id: 's-chief', projectId, roleId: 'chief', cwd: realpathSync(projectRoot) });
  const interaction = store.createInteraction({
    interactionId: 'q-1',
    projectId,
    sessionId: 's-chief',
    method: 'select',
    title: '选择合并口径',
    message: '方案 A 或 B？',
    options: ['A', 'B'],
    requestKey: 'q-1',
  });

  const router = new RpcRouter();
  registerReadMethods(router, { store });
  registerWriteMethods(router, {
    store,
    notify: () => undefined,
    stopInput: async () => ({ status: 'stopped', stopRequested: false }),
    controlTask: async () => ({ status: 'paused', revision: 1, currentSessionIds: [] }),
  });
  const auth = new AuthService({ accessPassword: 'e2e-secret' });
  const server: WorkbenchServer = createWorkbenchServer({ store, auth, router });
  const { origin } = await server.listen(0);
  const stateDir = join(root, 'bridge-state');
  const stateStore = new StateStore(stateDir);
  const state = emptyState();
  const rpc = new RpcClient({ baseUrl: origin, accessPassword: 'e2e-secret', log: () => undefined });
  const telegram = new FakeTelegram();
  const config: BridgeConfig = {
    kaimingUrl: origin,
    accessPassword: 'e2e-secret',
    telegramToken: 'unused',
    allowedUserIds: [42],
    chatId: 42,
    apiBase: 'https://api.telegram.org',
    stateDir,
    pollMs: 2000,
    proxyUrl: null,
  };
  const runner = new BridgeRunner({ config, rpc, telegram, stateStore, state, log: () => undefined });
  cleanups.push(async () => {
    await server.close();
    store.close();
    rmSync(root, { recursive: true, force: true });
  });
  return { runner, rpc, telegram, store, stateStore, interactionId: interaction.interactionId };
}

describe('bridge against the real RPC surface', () => {
  it('reads a pending interaction over HTTP, answers it and observes the resolved row', async () => {
    const h = await harness();
    await h.runner.syncOnce();

    expect(h.telegram.sent).toHaveLength(1);
    expect(h.telegram.sent[0]?.text).toContain('[alpha]');
    expect(h.telegram.sent[0]?.text).toContain('选择合并口径');

    await h.runner.handleUpdate({
      update_id: 1,
      callback_query: {
        id: 'cb-1',
        from: { id: 42 },
        message: { message_id: 701, chat: { id: 42, type: 'private' } },
        data: 'a:q-1:1',
      },
    });

    expect(h.store.getInteraction(h.interactionId)?.state).toBe('resolved');
    expect(h.store.getInteraction(h.interactionId)?.response).toBe(JSON.stringify({ value: 'B' }));
    expect(h.telegram.edits.at(-1)?.text).toBe('✅ 已选择：B');
  });

  it('edits a card when the browser resolved it before the next poll', async () => {
    const h = await harness();
    await h.runner.syncOnce();
    h.store.resolveInteraction({
      interactionId: h.interactionId,
      expectedRevision: 1,
      response: { value: 'A' },
      answeredBy: 'local',
      requestKey: 'browser-answer',
    });

    await h.runner.syncOnce();

    expect(h.telegram.edits.at(-1)?.text).toBe('⚪ 已处理或已失效');
  });
});

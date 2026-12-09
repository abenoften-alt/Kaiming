import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BridgeRunner } from '../src/bridge/runner.ts';
import { BridgeRpcError } from '../src/bridge/rpc-client.ts';
import { TelegramError } from '../src/bridge/telegram.ts';
import { StateStore } from '../src/bridge/state-store.ts';
import { emptyState, type BridgeConfig, type BridgeRpc, type BridgeState, type CardButton, type InteractionView, type ProjectSummary, type SentMessage, type TaskView, type TelegramPort, type TelegramUpdate } from '../src/bridge/types.ts';

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

class FakeRpc implements BridgeRpc {
  failProjects = new Set<string>();
  projects: ProjectSummary[] = [];
  interactions = new Map<string, InteractionView[]>();
  goals = new Map<string, string>();
  roles = new Map<string, string>();
  tasks: TaskView[] = [];
  responses: Array<{ interactionId: string; revision: number; response: unknown }> = [];
  failOnce: Error | null = null;

  async login(): Promise<void> {}
  async listProjects(): Promise<ProjectSummary[]> { return this.projects; }
  async listInteractions(projectId: string): Promise<InteractionView[]> {
    if (this.failProjects.has(projectId)) throw new Error(`project ${projectId} unavailable`);
    return this.interactions.get(projectId) ?? [];
  }
  async taskGoal(_projectId: string, taskId: string): Promise<string | null> { return this.goals.get(taskId) ?? null; }
  async sourceRole(_projectId: string, sessionId: string): Promise<string | null> { return this.roles.get(sessionId) ?? null; }
  async listTasks(): Promise<TaskView[]> { return this.tasks; }
  async respond(_projectId: string, interactionId: string, revision: number, response: unknown): Promise<void> {
    const failure = this.failOnce;
    this.failOnce = null;
    if (failure !== null) throw failure;
    this.responses.push({ interactionId, revision, response });
  }
}

class FakeTelegram implements TelegramPort {
  sent: Array<{ chatId: number; text: string; buttons: readonly (readonly CardButton[])[] }> = [];
  edits: Array<{ chatId: number; messageId: number; text: string; buttons: readonly (readonly CardButton[])[] }> = [];
  answers: Array<{ callbackId: string; text: string }> = [];
  failNextSend: TelegramError | null = null;
  private next = 100;

  async getUpdates(): Promise<TelegramUpdate[]> { return []; }
  async sendMessage(chatId: number, text: string, buttons: readonly (readonly CardButton[])[]): Promise<SentMessage> {
    const failure = this.failNextSend;
    this.failNextSend = null;
    if (failure !== null) throw failure;
    this.sent.push({ chatId, text, buttons });
    this.next += 1;
    return { chatId, messageId: this.next };
  }
  async editMessage(chatId: number, messageId: number, text: string, buttons: readonly (readonly CardButton[])[]): Promise<void> {
    this.edits.push({ chatId, messageId, text, buttons });
  }
  async answerCallback(callbackId: string, text: string): Promise<void> {
    this.answers.push({ callbackId, text });
  }
}

function config(): BridgeConfig {
  return {
    kaimingUrl: 'http://127.0.0.1:4173',
    accessPassword: 'secret',
    telegramToken: 'token',
    allowedUserIds: [42],
    chatId: 42,
    apiBase: 'https://api.telegram.org',
    stateDir: '',
    pollMs: 2000,
    proxyUrl: null,
  };
}

function interaction(overrides: Partial<InteractionView> = {}): InteractionView {
  return {
    interactionId: 'q-1',
    method: 'select',
    title: '选择口径',
    message: '方案 A 或 B？',
    options: ['A', 'B'],
    placeholder: null,
    inputId: 'i-1',
    taskId: null,
    sourceSessionId: 's-1',
    chiefSessionId: 's-1',
    revision: 1,
    createdAt: '2026-12-09T00:00:00Z',
    ...overrides,
  };
}

function harness(): { rpc: FakeRpc; telegram: FakeTelegram; runner: BridgeRunner; state: BridgeState; stateStore: StateStore; root: string } {
  const root = mkdtempSync(join(tmpdir(), 'kaiming-bridge-runner-'));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const stateStore = new StateStore(root);
  const state = emptyState();
  const rpc = new FakeRpc();
  const telegram = new FakeTelegram();
  const runner = new BridgeRunner({
    config: { ...config(), stateDir: root },
    rpc,
    telegram,
    stateStore,
    state,
    log: () => undefined,
  });
  return { rpc, telegram, runner, state, stateStore, root };
}

function callback(data: string, userId = 42): TelegramUpdate {
  return {
    update_id: 10,
    callback_query: {
      id: 'cb-1',
      from: { id: userId },
      message: { message_id: 100, chat: { id: 42, type: 'private' } },
      data,
    },
  };
}

describe('bridge runner', () => {
  it('sends one card per pending interaction across projects and marks disappearing cards stale', async () => {
    const h = harness();
    h.rpc.projects = [
      { projectId: 'p-1', realPath: '/projects/alpha', pendingDecisions: 1, runningSessions: 0 },
      { projectId: 'p-2', realPath: '/projects/beta', pendingDecisions: 1, runningSessions: 0 },
    ];
    h.rpc.interactions.set('p-1', [interaction({ interactionId: 'q-1', taskId: 't-1' })]);
    h.rpc.interactions.set('p-2', [interaction({ interactionId: 'q-2', method: 'input', title: '补充目标', options: null })]);
    h.rpc.goals.set('t-1', '实现支付页');
    h.rpc.roles.set('s-1', 'developer');

    await h.runner.syncOnce();

    expect(h.telegram.sent).toHaveLength(2);
    expect(h.telegram.sent[0]?.text).toContain('[alpha]');
    expect(h.telegram.sent[0]?.text).toContain('Task: 实现支付页');
    expect(h.telegram.sent[0]?.text).toContain('From: developer');
    expect(h.telegram.sent[0]?.buttons.map((row) => row[0]?.callbackData)).toEqual(['a:q-1:0', 'a:q-1:1']);
    expect(h.telegram.sent[1]?.buttons).toEqual([]);
    expect(Object.keys(h.state.messages).sort()).toEqual(['q-1', 'q-2']);

    h.rpc.interactions.clear();
    await h.runner.syncOnce();
    expect(h.telegram.edits.map((edit) => edit.text)).toEqual(['⚪ 已处理或已失效', '⚪ 已处理或已失效']);
    expect(h.state.messages).toEqual({});
  });

  it('does not stale cards from a project whose poll failed', async () => {
    const h = harness();
    h.rpc.projects = [
      { projectId: 'p-1', realPath: '/projects/alpha', pendingDecisions: 1, runningSessions: 0 },
      { projectId: 'p-2', realPath: '/projects/beta', pendingDecisions: 1, runningSessions: 0 },
    ];
    h.rpc.interactions.set('p-1', [interaction({ interactionId: 'q-1' })]);
    h.rpc.interactions.set('p-2', [interaction({ interactionId: 'q-2' })]);
    await h.runner.syncOnce();

    h.rpc.failProjects.add('p-1');
    h.rpc.interactions.set('p-2', [interaction({ interactionId: 'q-2' }), interaction({ interactionId: 'q-3' })]);
    await h.runner.syncOnce();

    expect(h.telegram.sent).toHaveLength(3);
    expect(h.telegram.edits).toHaveLength(0);
    expect(Object.keys(h.state.messages).sort()).toEqual(['q-1', 'q-2', 'q-3']);
  });

  it('lets a 429 card error stop the round so the poll loop can wait', async () => {
    const h = harness();
    h.rpc.projects = [
      { projectId: 'p-1', realPath: '/projects/alpha', pendingDecisions: 1, runningSessions: 0 },
      { projectId: 'p-2', realPath: '/projects/beta', pendingDecisions: 1, runningSessions: 0 },
    ];
    h.rpc.interactions.set('p-1', [interaction({ interactionId: 'q-1' })]);
    h.rpc.interactions.set('p-2', [interaction({ interactionId: 'q-2' })]);
    h.telegram.failNextSend = new TelegramError(429, 'Too Many Requests', 7);

    await expect(h.runner.syncOnce()).rejects.toMatchObject({ retryAfter: 7 });
    expect(h.telegram.sent).toEqual([]);
  });

  it('edits a card when the interaction revision changes', async () => {
    const h = harness();
    h.rpc.projects = [{ projectId: 'p-1', realPath: '/projects/alpha', pendingDecisions: 1, runningSessions: 0 }];
    h.rpc.interactions.set('p-1', [interaction()]);
    await h.runner.syncOnce();

    h.rpc.interactions.set('p-1', [interaction({ revision: 2, title: '新标题' })]);
    await h.runner.syncOnce();

    expect(h.telegram.sent).toHaveLength(1);
    expect(h.telegram.edits).toHaveLength(1);
    expect(h.telegram.edits[0]?.text).toContain('新标题');
    expect(h.state.messages['q-1']?.revision).toBe(2);
  });

  it('submits a select answer with the original revision and clears the mapping', async () => {
    const h = harness();
    h.rpc.projects = [{ projectId: 'p-1', realPath: '/projects/alpha', pendingDecisions: 1, runningSessions: 0 }];
    h.rpc.interactions.set('p-1', [interaction()]);
    await h.runner.syncOnce();

    await h.runner.handleUpdate(callback('a:q-1:1'));

    expect(h.rpc.responses).toEqual([{ interactionId: 'q-1', revision: 1, response: { value: 'B' } }]);
    expect(h.telegram.answers).toEqual([{ callbackId: 'cb-1', text: '已收到' }]);
    expect(h.telegram.edits.at(-1)?.text).toBe('✅ 已选择：B');
    expect(h.state.messages).toEqual({});
    expect(h.runner.updateId).toBe(10);
  });

  it('keeps a pre-restart button answerable from the persisted state', async () => {
    const h = harness();
    h.rpc.projects = [{ projectId: 'p-1', realPath: '/projects/alpha', pendingDecisions: 1, runningSessions: 0 }];
    h.rpc.interactions.set('p-1', [interaction({ method: 'confirm', options: null })]);
    await h.runner.syncOnce();

    const telegram = new FakeTelegram();
    const restarted = new BridgeRunner({
      config: { ...config(), stateDir: h.root },
      rpc: h.rpc,
      telegram,
      stateStore: h.stateStore,
      state: h.stateStore.load(),
      log: () => undefined,
    });
    await restarted.handleUpdate(callback('a:q-1:0'));

    expect(h.rpc.responses).toEqual([{ interactionId: 'q-1', revision: 1, response: { confirmed: false } }]);
    expect(telegram.edits.at(-1)?.text).toBe('✅ 已取消');
  });

  it('answers an input by replying to the prompt message', async () => {
    const h = harness();
    h.rpc.projects = [{ projectId: 'p-1', realPath: '/projects/alpha', pendingDecisions: 1, runningSessions: 0 }];
    h.rpc.interactions.set('p-1', [interaction({ method: 'input', options: null, title: '补充目标' })]);
    await h.runner.syncOnce();
    const prompt = h.telegram.sent[0];
    if (prompt === undefined) throw new Error('no prompt');

    await h.runner.handleUpdate({
      update_id: 11,
      message: {
        message_id: 200,
        chat: { id: 42, type: 'private' },
        from: { id: 42 },
        text: '/Users/me/repo',
        reply_to_message: { message_id: 101, chat: { id: 42, type: 'private' } },
      },
    });

    expect(h.rpc.responses).toEqual([{ interactionId: 'q-1', revision: 1, response: { value: '/Users/me/repo' } }]);
    expect(h.telegram.edits.at(-1)?.text).toBe('✅ 已提交');
    expect(h.state.messages).toEqual({});
  });

  it('hints on a reply to a pending card and stays silent for an unknown message', async () => {
    const h = harness();
    h.rpc.projects = [{ projectId: 'p-1', realPath: '/projects/alpha', pendingDecisions: 1, runningSessions: 0 }];
    h.rpc.interactions.set('p-1', [interaction()]);
    await h.runner.syncOnce();

    await h.runner.handleUpdate({
      update_id: 20,
      message: {
        message_id: 400,
        chat: { id: 42, type: 'private' },
        from: { id: 42 },
        text: 'hello',
        reply_to_message: { message_id: 101, chat: { id: 42, type: 'private' } },
      },
    });
    expect(h.telegram.sent.at(-1)?.text).toContain('请点击卡片上的按钮作答');

    const count = h.telegram.sent.length;
    await h.runner.handleUpdate({
      update_id: 21,
      message: {
        message_id: 401,
        chat: { id: 42, type: 'private' },
        from: { id: 42 },
        text: 'hello',
        reply_to_message: { message_id: 999, chat: { id: 42, type: 'private' } },
      },
    });
    expect(h.telegram.sent).toHaveLength(count);
  });

  it('ignores a callback from a non-whitelisted user', async () => {
    const h = harness();
    h.rpc.projects = [{ projectId: 'p-1', realPath: '/projects/alpha', pendingDecisions: 1, runningSessions: 0 }];
    h.rpc.interactions.set('p-1', [interaction()]);
    await h.runner.syncOnce();

    await h.runner.handleUpdate(callback('a:q-1:1', 99));

    expect(h.rpc.responses).toEqual([]);
    expect(h.telegram.answers).toEqual([{ callbackId: 'cb-1', text: '' }]);
  });

  it('ignores a duplicated update id', async () => {
    const h = harness();
    const update: TelegramUpdate = {
      update_id: 5,
      message: { message_id: 300, chat: { id: 42, type: 'private' }, from: { id: 42 }, text: '/projects' },
    };
    await h.runner.handleUpdate(update);
    const sent = h.telegram.sent.length;
    await h.runner.handleUpdate(update);
    expect(h.telegram.sent).toHaveLength(sent);
  });

  it('ignores a callback outside a private chat', async () => {
    const h = harness();
    h.rpc.projects = [{ projectId: 'p-1', realPath: '/projects/alpha', pendingDecisions: 1, runningSessions: 0 }];
    h.rpc.interactions.set('p-1', [interaction()]);
    await h.runner.syncOnce();

    await h.runner.handleUpdate({
      update_id: 6,
      callback_query: {
        id: 'cb-group',
        from: { id: 42 },
        message: { message_id: 100, chat: { id: -100, type: 'group' } },
        data: 'a:q-1:1',
      },
    });

    expect(h.rpc.responses).toEqual([]);
    expect(h.telegram.answers).toEqual([{ callbackId: 'cb-group', text: '' }]);
  });

  it('does not keep a stale card after a browser-different conflict', async () => {
    const h = harness();
    h.rpc.projects = [{ projectId: 'p-1', realPath: '/projects/alpha', pendingDecisions: 1, runningSessions: 0 }];
    h.rpc.interactions.set('p-1', [interaction()]);
    await h.runner.syncOnce();
    h.rpc.failOnce = new BridgeRpcError('REQUEST_CONFLICT', 'already answered differently', 409, null);

    await h.runner.handleUpdate(callback('a:q-1:0'));

    expect(h.telegram.edits.at(-1)?.text).toBe('⚪ 已处理或已失效');
    expect(h.state.messages).toEqual({});
  });

  it('lists projects and status as text replies', async () => {
    const h = harness();
    h.rpc.projects = [{ projectId: 'p-1', realPath: '/projects/alpha', pendingDecisions: 2, runningSessions: 1 }];
    h.rpc.tasks = [
      { taskId: 't-1', goal: '实现支付页', phase: 'develop', status: 'active', branchName: null, workspaceState: 'in_place' },
    ];

    await h.runner.handleUpdate({
      update_id: 12,
      message: { message_id: 201, chat: { id: 42, type: 'private' }, from: { id: 42 }, text: '/projects' },
    });
    await h.runner.handleUpdate({
      update_id: 13,
      message: { message_id: 202, chat: { id: 42, type: 'private' }, from: { id: 42 }, text: '/status' },
    });

    expect(h.telegram.sent[0]?.text).toContain('alpha');
    expect(h.telegram.sent[0]?.buttons[0]?.[0]?.callbackData).toBe('p:p-1');
    expect(h.telegram.sent[1]?.text).toContain('实现支付页');
  });
});

/**
 * The channel-independent bridge loop: read pending interactions, render them as cards, accept
 * Telegram answers, and keep the browser and Telegram on the same interaction revision.
 *
 * The runner only knows the RPC and Telegram ports; tests replace both, and the production
 * implementations are the public-RPC client and the Bot API adapter.
 */
import { basename } from 'node:path';
import { BridgeRpcError } from './rpc-client.ts';
import { StateStore } from './state-store.ts';
import { TelegramError } from './telegram.ts';
import { answerData, parseAnswerData, parseProjectData, projectData, truncate } from './callback.ts';
import type {
  BridgeConfig,
  BridgeRpc,
  BridgeState,
  CardButton,
  InteractionView,
  MessageRecord,
  ProjectSummary,
  TelegramCallbackQuery,
  TelegramMessage,
  TelegramPort,
  TelegramUpdate,
} from './types.ts';

const MESSAGE_LIMIT = 4000;
const BUTTON_LIMIT = 64;
const MAX_OPTION_BUTTONS = 10;

interface RunnerOptions {
  readonly config: BridgeConfig;
  readonly rpc: BridgeRpc;
  readonly telegram: TelegramPort;
  readonly stateStore: StateStore;
  readonly state: BridgeState;
  readonly log?: (line: string) => void;
}

export class BridgeRunner {
  private readonly state: BridgeState;
  private readonly options: RunnerOptions;
  private tail: Promise<void>;

  constructor(options: RunnerOptions) {
    this.options = options;
    this.state = options.state;
    this.tail = Promise.resolve();
    this.log = options.log ?? (() => undefined);
  }

  private readonly log: (line: string) => void;

  get updateId(): number | null {
    return this.state.telegram.updateId;
  }

  async syncOnce(): Promise<void> {
    await this.exclusive(async () => {
      const projects = await this.options.rpc.listProjects();
      const labels = labelsFor(projects);
      const current = new Map<string, { readonly project: ProjectSummary; readonly interaction: InteractionView }>();
      const unavailable = new Set<string>();
      for (const project of projects) {
        if (project.pendingDecisions <= 0) continue;
        try {
          for (const interaction of await this.options.rpc.listInteractions(project.projectId)) {
            current.set(interaction.interactionId, { project, interaction });
          }
        } catch (error) {
          unavailable.add(project.projectId);
          this.log(`interaction.list failed for ${project.projectId}: ${describe(error)}`);
        }
      }

      let changed = false;
      for (const [interactionId, entry] of current) {
        const record = this.state.messages[interactionId];
        if (record === undefined) {
          try {
            await this.sendCard(entry.project, entry.interaction, labels);
            changed = true;
          } catch (error) {
            if (error instanceof TelegramError && error.retryAfter !== null) throw error;
            this.log(`card ${interactionId} could not be sent: ${describe(error)}`);
          }
          continue;
        }
        if (record.revision !== entry.interaction.revision) {
          try {
            await this.editCard(record, entry.project, entry.interaction, labels);
            changed = true;
          } catch (error) {
            if (error instanceof TelegramError && error.retryAfter !== null) throw error;
            this.log(`card ${interactionId} could not be edited: ${describe(error)}`);
          }
        }
      }

      for (const [interactionId, record] of Object.entries(this.state.messages)) {
        if (current.has(interactionId) || unavailable.has(record.projectId)) continue;
        await this.markStale(record, interactionId);
        changed = true;
      }

      if (changed) this.persist();
    });
  }

  async handleUpdate(update: TelegramUpdate): Promise<void> {
    await this.exclusive(async () => {
      const known = this.state.telegram.updateId;
      if (known !== null && update.update_id <= known) return;
      await this.dispatch(update);
      this.state.telegram.updateId = update.update_id;
      this.persist();
    });
  }

  private async dispatch(update: TelegramUpdate): Promise<void> {
    if (update.callback_query !== undefined) {
      await this.handleCallback(update.callback_query);
      return;
    }
    if (update.message !== undefined) await this.handleMessage(update.message);
  }

  private async handleCallback(callback: TelegramCallbackQuery): Promise<void> {
    const chatType = callback.message?.chat.type;
    if (!this.allowed(callback.from.id) || (chatType !== undefined && chatType !== 'private')) {
      await this.safeAnswer(callback.id, '');
      return;
    }
    const data = callback.data ?? '';
    const projectId = parseProjectData(data);
    if (projectId !== null) {
      this.state.focus[String(callback.from.id)] = projectId;
      await this.safeAnswer(callback.id, '已切换');
      await this.sendStatus(callback.message?.chat.id ?? this.options.config.chatId, projectId);
      return;
    }
    const answer = parseAnswerData(data);
    if (answer === null) {
      await this.safeAnswer(callback.id, '不支持的操作');
      return;
    }
    const record = this.state.messages[answer.interactionId];
    if (record === undefined) {
      await this.safeAnswer(callback.id, '已失效');
      return;
    }
    if (callback.message !== undefined && callback.message.chat.id !== record.chatId) {
      await this.safeAnswer(callback.id, '已失效');
      return;
    }
    const response = this.responseFor(record, answer.index);
    if (response === undefined) {
      await this.safeAnswer(callback.id, '选项无效');
      return;
    }
    // Answer the callback first: Telegram closes it after 10 seconds even if the RPC is still busy.
    await this.safeAnswer(callback.id, '已收到');
    await this.submit(record, answer.interactionId, response);
  }

  private async handleMessage(message: TelegramMessage): Promise<void> {
    if (message.from === undefined || message.from.is_bot === true) return;
    if (!this.allowed(message.from.id)) return;
    if (message.chat.type === 'group' || message.chat.type === 'supergroup' || message.chat.type === 'channel') return;
    const text = message.text?.trim() ?? '';
    const pending = text === '' ? null : this.pendingInputFor(message);
    if (pending !== null) {
      await this.submit(pending[1], pending[0], { value: text });
      return;
    }
    if (text.startsWith('/')) {
      await this.handleCommand(message, text);
      return;
    }
    if (message.reply_to_message !== undefined && text !== '' && this.knownCardFor(message)) {
      await this.sendText(message.chat.id, '请点击卡片上的按钮作答。');
    }
  }

  private pendingInputFor(message: TelegramMessage): [string, MessageRecord] | null {
    if (message.reply_to_message === undefined) return null;
    const replyId = message.reply_to_message.message_id;
    for (const [interactionId, record] of Object.entries(this.state.messages)) {
      if (record.chatId !== message.chat.id) continue;
      if (record.messageId !== replyId) continue;
      if (record.method !== 'input') continue;
      return [interactionId, record];
    }
    return null;
  }

  private knownCardFor(message: TelegramMessage): boolean {
    if (message.reply_to_message === undefined) return false;
    const replyId = message.reply_to_message.message_id;
    return Object.values(this.state.messages).some(
      (record) => record.chatId === message.chat.id && record.messageId === replyId,
    );
  }

  private async handleCommand(message: TelegramMessage, text: string): Promise<void> {
    if (text === '/projects' || text.startsWith('/projects@')) {
      const projects = await this.options.rpc.listProjects();
      const labels = labelsFor(projects);
      const lines = projects.slice(0, 20).map(
        (project) =>
          `• ${labels.get(project.projectId) ?? project.projectId}：运行 ${String(project.runningSessions)}，待答 ${String(project.pendingDecisions)}`,
      );
      const buttons = projects.slice(0, MAX_OPTION_BUTTONS).map((project) => [
        { text: truncate(labels.get(project.projectId) ?? project.projectId, BUTTON_LIMIT), callbackData: projectData(project.projectId) },
      ]);
      await this.sendText(
        message.chat.id,
        [...(lines.length === 0 ? ['还没有接入项目。'] : lines), '', '点一个项目查看进展。'].join('\n'),
        buttons,
      );
      return;
    }
    if (text === '/asks' || text.startsWith('/asks@')) {
      const projects = await this.options.rpc.listProjects();
      const labels = labelsFor(projects);
      const rows = Object.entries(this.state.messages).map(([interactionId, record]) => {
        const project = projects.find((entry) => entry.projectId === record.projectId);
        return `• ${labels.get(record.projectId) ?? record.projectId} · ${interactionId}` +
          (project === undefined ? '' : `（待答 ${String(project.pendingDecisions)}）`);
      });
      await this.sendText(message.chat.id, rows.length === 0 ? '当前没有待答问题。' : rows.join('\n'));
      return;
    }
    if (text === '/status' || text.startsWith('/status@')) {
      await this.sendStatus(message.chat.id, this.focusFor(message.from?.id ?? 0));
      return;
    }
    await this.sendText(
      message.chat.id,
      ['/projects 切换并查看项目', '/asks 列出待答问题', '/status 查看当前项目进展'].join('\n'),
    );
  }

  private async sendStatus(chatId: number, projectId: string | undefined): Promise<void> {
    const projects = await this.options.rpc.listProjects();
    const labels = labelsFor(projects);
    const project = projects.find((entry) => entry.projectId === projectId) ?? projects[0];
    if (project === undefined) {
      await this.sendText(chatId, '还没有接入项目。');
      return;
    }
    const tasks = await this.options.rpc.listTasks(project.projectId);
    const active = tasks.filter((task) => task.status === 'active' || task.status === 'waiting');
    const lines = [
      `${labels.get(project.projectId) ?? project.projectId}`,
      `运行会话 ${String(project.runningSessions)} · 待答 ${String(project.pendingDecisions)}`,
    ];
    if (active.length === 0) {
      lines.push('没有进行中的 Task。');
    } else {
      for (const task of active.slice(0, 8)) {
        lines.push(
          `• ${truncate(task.goal, 80)} — ${task.phase}/${task.status}` +
            (task.branchName === null ? '' : ` · ${task.branchName}`),
        );
      }
    }
    await this.sendText(chatId, lines.join('\n'));
  }

  private responseFor(record: MessageRecord, index: number): unknown {
    if (record.method === 'confirm') {
      if (index !== 0 && index !== 1) return undefined;
      return { confirmed: index === 1 };
    }
    if (record.method === 'select') {
      const value = record.options?.[index];
      return value === undefined ? undefined : { value };
    }
    return undefined;
  }

  private async submit(
    record: MessageRecord,
    interactionId: string,
    response: unknown,
  ): Promise<void> {
    try {
      await this.options.rpc.respond(record.projectId, interactionId, record.revision, response);
    } catch (error) {
      if (isStale(error)) {
        await this.finish(record, interactionId, '⚪ 已处理或已失效');
        return;
      }
      this.log(`answer ${interactionId} failed: ${describe(error)}`);
      await this.editFailure(record, interactionId, error);
      return;
    }
    await this.finish(record, interactionId, successText(record.method, response));
  }

  private async finish(record: MessageRecord, interactionId: string, text: string): Promise<void> {
    try {
      await this.options.telegram.editMessage(record.chatId, record.messageId, text, []);
    } catch (error) {
      if (!isMessageGone(error)) {
        this.log(`card ${interactionId} could not be edited: ${describe(error)}`);
        return;
      }
    }
    delete this.state.messages[interactionId];
  }

  private async editFailure(record: MessageRecord, interactionId: string, error: unknown): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    try {
      await this.options.telegram.editMessage(
        record.chatId,
        record.messageId,
        `⚠️ 提交失败：${truncate(message, 180)}\n请重试。`,
        buttonsFor(record.method, record.options, interactionId),
      );
    } catch (failure) {
      this.log(`failure card could not be edited: ${describe(failure)}`);
    }
  }

  private async sendCard(
    project: ProjectSummary,
    interaction: InteractionView,
    labels: ReadonlyMap<string, string>,
  ): Promise<void> {
    const text = await this.cardText(project, interaction, labels);
    const sent = await this.options.telegram.sendMessage(
      this.options.config.chatId,
      text,
      buttonsFor(interaction.method, interaction.options, interaction.interactionId),
    );
    this.state.messages[interaction.interactionId] = {
      chatId: sent.chatId,
      messageId: sent.messageId,
      projectId: project.projectId,
      revision: interaction.revision,
      method: interaction.method,
      options: interaction.options,
    };
  }

  private async editCard(
    record: MessageRecord,
    project: ProjectSummary,
    interaction: InteractionView,
    labels: ReadonlyMap<string, string>,
  ): Promise<void> {
    const text = await this.cardText(project, interaction, labels);
    await this.options.telegram.editMessage(
      record.chatId,
      record.messageId,
      text,
      buttonsFor(interaction.method, interaction.options, interaction.interactionId),
    );
    this.state.messages[interaction.interactionId] = {
      ...record,
      revision: interaction.revision,
      method: interaction.method,
      options: interaction.options,
    };
  }

  private async cardText(
    project: ProjectSummary,
    interaction: InteractionView,
    labels: ReadonlyMap<string, string>,
  ): Promise<string> {
    const goal = interaction.taskId === null ? null : await this.options.rpc.taskGoal(project.projectId, interaction.taskId);
    const role = await this.options.rpc.sourceRole(project.projectId, interaction.sourceSessionId);
    const lines = [
      `[${labels.get(project.projectId) ?? project.projectId}]`,
      ...(goal === null ? [] : [`Task: ${truncate(goal, 120)}`]),
      ...(role === null ? [] : [`From: ${role}`]),
      '',
      truncate(interaction.title, 300),
      ...(interaction.message === null || interaction.message === '' ? [] : ['', truncate(interaction.message, 2500)]),
      ...(interaction.method === 'input' ? ['', '回复这条消息即可作答。'] : []),
      ...(interaction.method === 'select' && (interaction.options?.length ?? 0) > MAX_OPTION_BUTTONS
        ? ['', '选项较多，请在浏览器中查看全部选项。']
        : []),
    ];
    return truncate(lines.join('\n'), MESSAGE_LIMIT);
  }

  private async markStale(record: MessageRecord, interactionId: string): Promise<void> {
    try {
      await this.options.telegram.editMessage(record.chatId, record.messageId, '⚪ 已处理或已失效', []);
    } catch (error) {
      if (!isMessageGone(error)) {
        this.log(`stale card ${interactionId} could not be edited: ${describe(error)}`);
        return;
      }
    }
    delete this.state.messages[interactionId];
  }

  private async sendText(
    chatId: number,
    text: string,
    buttons: readonly (readonly CardButton[])[] = [],
  ): Promise<void> {
    await this.options.telegram.sendMessage(chatId, truncate(text, MESSAGE_LIMIT), buttons);
  }

  private async safeAnswer(callbackId: string, text: string): Promise<void> {
    try {
      await this.options.telegram.answerCallback(callbackId, text);
    } catch (error) {
      this.log(`callback ${callbackId} could not be answered: ${describe(error)}`);
    }
  }

  private focusFor(userId: number): string | undefined {
    return this.state.focus[String(userId)];
  }

  private allowed(userId: number): boolean {
    return this.options.config.allowedUserIds.includes(userId);
  }

  private persist(): void {
    this.options.stateStore.save(this.state);
  }

  private async exclusive<T>(action: () => Promise<T>): Promise<T> {
    const run = this.tail.then(action, action);
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

function labelsFor(projects: readonly ProjectSummary[]): Map<string, string> {
  const base = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const project of projects) {
    const name = basename(project.realPath) || project.projectId;
    base.set(project.projectId, name);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const labels = new Map<string, string>();
  for (const project of projects) {
    const name = base.get(project.projectId) ?? project.projectId;
    labels.set(
      project.projectId,
      (counts.get(name) ?? 0) > 1 ? `${name} (${project.projectId.slice(-6)})` : name,
    );
  }
  return labels;
}

function buttonsFor(
  method: string,
  options: readonly string[] | null,
  interactionId: string,
): readonly (readonly CardButton[])[] {
  if (method === 'confirm') {
    return [[
      { text: '✅ 确认', callbackData: answerData(interactionId, 1) },
      { text: '❌ 取消', callbackData: answerData(interactionId, 0) },
    ]];
  }
  if (method === 'select') {
    return (options ?? []).slice(0, MAX_OPTION_BUTTONS).map((option, index) => [
      { text: truncate(option, BUTTON_LIMIT), callbackData: answerData(interactionId, index) },
    ]);
  }
  return [];
}

function successText(method: string, response: unknown): string {
  const value = typeof response === 'object' && response !== null
    ? (response as Record<string, unknown>)
    : {};
  if (method === 'confirm') return value['confirmed'] === true ? '✅ 已确认' : '✅ 已取消';
  if (method === 'input') return '✅ 已提交';
  if (typeof value['value'] === 'string') return `✅ 已选择：${truncate(value['value'], 300)}`;
  return '✅ 已提交';
}

function isStale(error: unknown): boolean {
  return error instanceof BridgeRpcError &&
    (error.code === 'VERSION_CONFLICT' ||
      error.code === 'REQUEST_CONFLICT' ||
      error.code === 'NOT_FOUND' ||
      error.code === 'INTERACTION_STALE');
}

function isMessageGone(error: unknown): boolean {
  return error instanceof TelegramError && /message to edit not found|message can't be edited|message can not be edited/i.test(error.message);
}

function describe(error: unknown): string {
  if (error instanceof BridgeRpcError) return `${error.code}: ${error.message}`;
  if (error instanceof TelegramError) return `${String(error.code)}: ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}


/**
 * Telegram Bridge types: the bridge is a separate local client of the public RPC. These shapes
 * mirror only the facts the bridge reads and writes; no server/store type is imported here.
 */

export interface BridgeConfig {
  readonly kaimingUrl: string;
  readonly accessPassword: string;
  readonly telegramToken: string;
  readonly allowedUserIds: readonly number[];
  readonly chatId: number;
  readonly apiBase: string;
  readonly stateDir: string;
  readonly pollMs: number;
  readonly proxyUrl: string | null;
}

export interface ProjectSummary {
  readonly projectId: string;
  readonly realPath: string;
  readonly pendingDecisions: number;
  readonly runningSessions: number;
}

export interface InteractionView {
  readonly interactionId: string;
  readonly method: string;
  readonly title: string;
  readonly message: string | null;
  readonly options: string[] | null;
  readonly placeholder: string | null;
  readonly inputId: string;
  readonly taskId: string | null;
  readonly sourceSessionId: string;
  readonly chiefSessionId: string;
  readonly revision: number;
  readonly createdAt: string;
}

export interface TaskView {
  readonly taskId: string;
  readonly goal: string;
  readonly phase: string;
  readonly status: string;
  readonly branchName: string | null;
  readonly workspaceState: string;
}

export interface MessageRecord {
  readonly chatId: number;
  readonly messageId: number;
  readonly projectId: string;
  readonly revision: number;
  readonly method: string;
  readonly options: string[] | null;
}

export interface BridgeState {
  readonly version: 1;
  readonly telegram: { updateId: number | null };
  readonly focus: Record<string, string>;
  readonly messages: Record<string, MessageRecord>;
}

export interface CardButton {
  readonly text: string;
  readonly callbackData: string;
}

export interface SentMessage {
  readonly chatId: number;
  readonly messageId: number;
}

export interface TelegramUser {
  readonly id: number;
  readonly is_bot?: boolean;
}

export interface TelegramChat {
  readonly id: number;
  readonly type?: string;
}

export interface TelegramMessage {
  readonly message_id: number;
  readonly chat: TelegramChat;
  readonly from?: TelegramUser;
  readonly text?: string;
  readonly reply_to_message?: TelegramMessage;
}

export interface TelegramCallbackQuery {
  readonly id: string;
  readonly from: TelegramUser;
  readonly message?: TelegramMessage;
  readonly data?: string;
}

export interface TelegramUpdate {
  readonly update_id: number;
  readonly message?: TelegramMessage;
  readonly callback_query?: TelegramCallbackQuery;
}

/** The bridge's view of the public RPC; tests supply a fake with the same methods. */
export interface BridgeRpc {
  login(): Promise<void>;
  listProjects(): Promise<ProjectSummary[]>;
  listInteractions(projectId: string): Promise<InteractionView[]>;
  taskGoal(projectId: string, taskId: string): Promise<string | null>;
  sourceRole(projectId: string, sessionId: string): Promise<string | null>;
  listTasks(projectId: string): Promise<TaskView[]>;
  respond(projectId: string, interactionId: string, revision: number, response: unknown): Promise<void>;
}

/** The bridge's view of Telegram; tests supply an in-memory adapter. */
export interface TelegramPort {
  getUpdates(offset: number | null, signal: AbortSignal): Promise<TelegramUpdate[]>;
  sendMessage(chatId: number, text: string, buttons: readonly (readonly CardButton[])[]): Promise<SentMessage>;
  editMessage(
    chatId: number,
    messageId: number,
    text: string,
    buttons: readonly (readonly CardButton[])[],
  ): Promise<void>;
  answerCallback(callbackId: string, text: string): Promise<void>;
}

export function emptyState(): BridgeState {
  return { version: 1, telegram: { updateId: null }, focus: {}, messages: {} };
}

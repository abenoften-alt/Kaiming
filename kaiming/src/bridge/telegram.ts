/**
 * Telegram Bot API adapter. The bridge owns the channel-specific edges here: long polling, inline
 * keyboards, message edits and the optional HTTP proxy. It never logs message bodies or the token.
 */
import { fetch as undiciFetch, ProxyAgent } from 'undici';
import type {
  CardButton,
  SentMessage,
  TelegramMessage,
  TelegramUpdate,
} from './types.ts';

interface FetchInit {
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: string;
  readonly signal?: AbortSignal;
  readonly dispatcher?: unknown;
}

type FetchLike = (input: string, init: FetchInit) => Promise<Response>;

interface TelegramResponse<T> {
  readonly ok?: boolean;
  readonly result?: T;
  readonly error_code?: number;
  readonly description?: string;
  readonly parameters?: { readonly retry_after?: number };
}

export class TelegramError extends Error {
  readonly code: number;
  readonly retryAfter: number | null;

  constructor(code: number, message: string, retryAfter: number | null) {
    super(message);
    this.name = 'TelegramError';
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export class TelegramApi {
  private readonly base: string;
  private readonly fetchImpl: FetchLike;
  private readonly dispatcher: ProxyAgent | null;

  constructor(options: {
    readonly token: string;
    readonly apiBase: string;
    readonly proxyUrl: string | null;
    readonly fetchImpl?: FetchLike;
    readonly log?: (line: string) => void;
  }) {
    this.base = `${options.apiBase.replace(/\/+$/, '')}/bot${options.token}`;
    this.log = options.log ?? (() => undefined);
    if (options.fetchImpl !== undefined) {
      this.fetchImpl = options.fetchImpl;
      this.dispatcher = null;
    } else if (options.proxyUrl !== null) {
      this.fetchImpl = undiciFetch as unknown as FetchLike;
      this.dispatcher = new ProxyAgent(options.proxyUrl);
    } else {
      this.fetchImpl = globalThis.fetch as unknown as FetchLike;
      this.dispatcher = null;
    }
  }

  private readonly log: (line: string) => void;

  async getMe(): Promise<{ readonly id: number; readonly username: string | null }> {
    const result = await this.request<{ id?: unknown; username?: unknown }>('getMe', {});
    if (typeof result.id !== 'number') throw new TelegramError(0, 'getMe returned no bot id', null);
    return { id: result.id, username: typeof result.username === 'string' ? result.username : null };
  }

  async getUpdates(offset: number | null, signal: AbortSignal): Promise<TelegramUpdate[]> {
    const payload: Record<string, unknown> = {
      timeout: 25,
      allowed_updates: ['message', 'callback_query'],
    };
    if (offset !== null) payload['offset'] = offset;
    return this.request<TelegramUpdate[]>('getUpdates', payload, signal);
  }

  async sendMessage(
    chatId: number,
    text: string,
    buttons: readonly (readonly CardButton[])[],
  ): Promise<SentMessage> {
    const payload: Record<string, unknown> = {
      chat_id: chatId,
      text,
      disable_web_page_preview: true,
    };
    if (buttons.length > 0) payload['reply_markup'] = keyboard(buttons);
    const result = await this.request<TelegramMessage>('sendMessage', payload);
    if (typeof result.message_id !== 'number') throw new TelegramError(0, 'sendMessage returned no message id', null);
    return { chatId, messageId: result.message_id };
  }

  async editMessage(
    chatId: number,
    messageId: number,
    text: string,
    buttons: readonly (readonly CardButton[])[],
  ): Promise<void> {
    try {
      await this.request('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text,
        disable_web_page_preview: true,
        reply_markup: keyboard(buttons),
      });
    } catch (error) {
      // Removing an already-removed keyboard is not a failure: the card is already in the wanted
      // state. Anything else is real and is left to the caller.
      if (error instanceof TelegramError && /message is not modified/i.test(error.message)) return;
      throw error;
    }
  }

  async answerCallback(callbackId: string, text: string): Promise<void> {
    await this.request('answerCallbackQuery', {
      callback_query_id: callbackId,
      text,
    });
  }

  private async request<T>(
    method: string,
    payload: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.base}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        ...(signal !== undefined ? { signal } : {}),
        ...(this.dispatcher !== null ? { dispatcher: this.dispatcher } : {}),
      });
    } catch (error) {
      throw new TelegramError(0, error instanceof Error ? error.message : String(error), null);
    }
    let body: TelegramResponse<T>;
    try {
      body = (await response.json()) as TelegramResponse<T>;
    } catch {
      throw new TelegramError(0, `Telegram ${method} returned non-JSON`, null);
    }
    if (body.ok !== true) {
      throw new TelegramError(
        typeof body.error_code === 'number' ? body.error_code : response.status,
        typeof body.description === 'string' ? body.description : `Telegram ${method} failed`,
        typeof body.parameters?.retry_after === 'number' ? body.parameters.retry_after : null,
      );
    }
    return body.result as T;
  }
}

function keyboard(buttons: readonly (readonly CardButton[])[]): Record<string, unknown> {
  return {
    inline_keyboard: buttons.map((row) =>
      row.map((button) => ({ text: button.text, callback_data: button.callbackData })),
    ),
  };
}


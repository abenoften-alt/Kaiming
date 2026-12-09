import { describe, expect, it } from 'vitest';
import { TelegramApi, TelegramError } from '../src/bridge/telegram.ts';

interface Call {
  readonly url: string;
  readonly body: Record<string, unknown>;
}

function api(response: (method: string) => unknown, calls: Call[]): TelegramApi {
  return new TelegramApi({
    token: 'token',
    apiBase: 'https://tg.test',
    proxyUrl: null,
    fetchImpl: async (url, init) => {
      const method = url.split('/').at(-1) ?? '';
      calls.push({ url, body: JSON.parse(init.body) as Record<string, unknown> });
      return new Response(JSON.stringify(response(method)), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
}

describe('Telegram adapter', () => {
  it('sends a card with inline buttons and edits it back to no buttons', async () => {
    const calls: Call[] = [];
    const telegram = api((method) => {
      if (method === 'sendMessage') return { ok: true, result: { message_id: 9 } };
      return { ok: true, result: true };
    }, calls);

    const sent = await telegram.sendMessage(42, 'question', [[{ text: 'A', callbackData: 'a:q-1:0' }]]);
    expect(sent).toEqual({ chatId: 42, messageId: 9 });
    expect(calls[0]?.url).toBe('https://tg.test/bottoken/sendMessage');
    expect(calls[0]?.body).toMatchObject({
      chat_id: 42,
      text: 'question',
      reply_markup: { inline_keyboard: [[{ text: 'A', callback_data: 'a:q-1:0' }]] },
    });

    await telegram.editMessage(42, 9, 'done', []);
    expect(calls[1]?.body).toMatchObject({
      chat_id: 42,
      message_id: 9,
      text: 'done',
      reply_markup: { inline_keyboard: [] },
    });
  });

  it('passes the offset to getUpdates and keeps the long-poll timeout', async () => {
    const calls: Call[] = [];
    const telegram = api(() => ({ ok: true, result: [] }), calls);
    await telegram.getUpdates(17, new AbortController().signal);
    expect(calls[0]?.body).toMatchObject({
      offset: 17,
      timeout: 25,
      allowed_updates: ['message', 'callback_query'],
    });
  });

  it('surfaces Telegram retry_after and ignores an unchanged edit', async () => {
    const calls: Call[] = [];
    const telegram = api((method) => {
      if (method === 'editMessageText') {
        return { ok: false, error_code: 400, description: 'Bad Request: message is not modified' };
      }
      return { ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 7 } };
    }, calls);

    await expect(telegram.editMessage(42, 9, 'same', [])).resolves.toBeUndefined();
    await expect(telegram.answerCallback('cb', 'ok')).rejects.toMatchObject({ code: 429, retryAfter: 7 });
    expect(calls).toHaveLength(2);
  });

  it('reports a malformed Telegram response as a Telegram error', async () => {
    const telegram = new TelegramApi({
      token: 'token',
      apiBase: 'https://tg.test',
      proxyUrl: null,
      fetchImpl: async () => new Response('not json', { status: 200 }),
    });
    await expect(telegram.getMe()).rejects.toBeInstanceOf(TelegramError);
  });
});

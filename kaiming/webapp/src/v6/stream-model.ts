import type { StreamFrame, TranscriptMessage } from './types';

/** A Pi content block. Shapes come from the Pi message contract; unknown fields are preserved. */
export type StreamBlock = { type: string; [key: string]: unknown };

interface StreamMessage extends TranscriptMessage {
  streaming?: boolean;
}

interface AssistantEvent {
  type?: string;
  contentIndex?: number;
  delta?: string;
  content?: string;
  toolCall?: { id?: string; name?: string; arguments?: unknown };
  message?: { role?: string; content?: unknown; [key: string]: unknown };
}

interface FrameMessage {
  role?: string;
  content?: unknown;
}

export interface StreamApplyResult {
  messages: TranscriptMessage[];
  changed: boolean;
}

const STREAM_KEY = 'entryId';

/** Insert or replace by entry id; late snapshots can never append behind a newer stream entry. */
function upsert(messages: readonly TranscriptMessage[], message: TranscriptMessage): TranscriptMessage[] {
  const index = messages.findIndex((entry) => entry.entryId === message.entryId);
  if (index < 0) return [...messages, message];
  const next = [...messages];
  next[index] = message;
  return next;
}

function blocks(content: unknown): StreamBlock[] {
  if (Array.isArray(content)) return content.filter((block): block is StreamBlock => typeof block === 'object' && block !== null && typeof (block as StreamBlock).type === 'string');
  const text = typeof content === 'string' ? content : '';
  return text === '' ? [] : [{ type: 'text', text }];
}

function streamingId(inputId: string | undefined): string {
  return `streaming-${inputId ?? 'unknown'}`;
}

function newStreaming(inputId: string | undefined, content: StreamBlock[] = []): StreamMessage {
  return { entryId: streamingId(inputId), role: 'assistant', content, inputId: inputId ?? null, timestamp: Date.now(), streaming: true };
}

function withBlocks(message: StreamMessage, index: number, block: StreamBlock): StreamMessage {
  const current = blocks(message.content);
  const next = [...current];
  while (next.length <= index) next.push({ type: 'text', text: '' });
  next[index] = block;
  return { ...message, content: next };
}

function appendDelta(message: StreamMessage, index: number, field: 'text' | 'thinking', delta: string): StreamMessage {
  const current = blocks(message.content);
  const existing = current[index];
  const previous = typeof existing?.[field] === 'string' ? existing[field] as string : '';
  return withBlocks(message, index, { ...(existing ?? { type: field }), [field]: previous + delta });
}

function applyAssistantEvent(message: StreamMessage, event: AssistantEvent): StreamMessage {
  const index = typeof event.contentIndex === 'number' ? event.contentIndex : 0;
  switch (event.type) {
    case 'text_start':
      return withBlocks(message, index, { type: 'text', text: '' });
    case 'text_delta':
      return appendDelta(message, index, 'text', typeof event.delta === 'string' ? event.delta : '');
    case 'text_end':
      return withBlocks(message, index, { type: 'text', text: typeof event.content === 'string' ? event.content : '' });
    case 'thinking_start':
      return withBlocks(message, index, { type: 'thinking', thinking: '' });
    case 'thinking_delta':
      return appendDelta(message, index, 'thinking', typeof event.delta === 'string' ? event.delta : '');
    case 'thinking_end':
      return withBlocks(message, index, { type: 'thinking', thinking: typeof event.content === 'string' ? event.content : '' });
    case 'toolcall_start':
      return withBlocks(message, index, { type: 'toolCall', id: '', name: '', arguments: {}, argumentsText: '' });
    case 'toolcall_delta': {
      const current = blocks(message.content)[index];
      const previous = typeof current?.argumentsText === 'string' ? current.argumentsText as string : '';
      return withBlocks(message, index, { ...(current ?? { type: 'toolCall', id: '', name: '', arguments: {} }), argumentsText: previous + (typeof event.delta === 'string' ? event.delta : '') });
    }
    case 'toolcall_end':
      return withBlocks(message, index, { type: 'toolCall', id: event.toolCall?.id ?? '', name: event.toolCall?.name ?? '', arguments: event.toolCall?.arguments ?? {}, argumentsText: undefined });
    default:
      return message;
  }
}

function messageFromFrame(inputId: string | undefined, value: FrameMessage | undefined): StreamMessage {
  return {
    ...newStreaming(inputId, blocks(value?.content)),
    role: typeof value?.role === 'string' ? value.role : 'assistant',
    streaming: true,
  };
}

/** Merge one Pi frame into the transcript. Business notices are handled by the caller. */
export function applyStreamFrame(messages: readonly TranscriptMessage[], frame: StreamFrame, inputId?: string): StreamApplyResult {
  if (frame.type !== 'pi' || typeof frame.event !== 'object' || frame.event === null) return { messages: [...messages], changed: false };
  const event = frame.event;
  const key = inputId ?? frame.inputId;
  if (event.type === 'tool_call' || event.type === 'tool_result') {
    const toolCallId = typeof event.toolCallId === 'string' ? event.toolCallId : `unknown-${Date.now()}`;
    const toolName = typeof event.toolName === 'string' ? event.toolName : 'tool';
    const callId = event.type === 'tool_call' ? `tool-call-${toolCallId}` : `tool-result-${toolCallId}`;
    const message: StreamMessage = {
      entryId: callId,
      role: event.type === 'tool_result' ? 'toolResult' : 'toolCall',
      content: event.type === 'tool_result' ? event.content : event.input,
      inputId: key ?? null,
      timestamp: Date.now(),
      toolCallId,
      toolName,
      isError: event.type === 'tool_result' ? event.isError === true : undefined,
      streaming: event.type === 'tool_call',
    };
    return { messages: upsert(messages, message), changed: true };
  }
  const id = streamingId(key);

  const existing = messages.find((entry) => entry.entryId === id);

  if (event.type === 'message_start' || event.type === 'message_end') {
    const value = event.message as FrameMessage | undefined;
    const message = messageFromFrame(key, value);
    const next = event.type === 'message_end' ? { ...message, streaming: false } : message;
    return { messages: upsert(messages, next), changed: true };
  }

  if (event.type !== 'message_update') return { messages: [...messages], changed: false };
  const assistantEvent = event.assistantMessageEvent as AssistantEvent | undefined;
  if (assistantEvent === undefined) return { messages: [...messages], changed: false };
  if (assistantEvent.type === 'done' || assistantEvent.type === 'error') {
    const value = assistantEvent.message as FrameMessage | undefined;
    if (value !== undefined) return { messages: upsert(messages, { ...messageFromFrame(key, value), streaming: false }), changed: true };
    return { messages: [...messages], changed: false };
  }

  const base = existing ?? newStreaming(key);
  const next = applyAssistantEvent(base, assistantEvent);
  return { messages: upsert(messages, next), changed: true };
}

/** Remove the temporary streaming entry once the authoritative page has refreshed. */
export function dropStreaming(messages: readonly TranscriptMessage[]): TranscriptMessage[] {
  return messages.filter((entry) => !String(entry.entryId).startsWith('streaming-'));
}

import { describe, expect, it } from 'vitest';
import { applyStreamFrame, dropStreaming, type StreamApplyResult } from '../src/v6/stream-model';
import type { StreamFrame, TranscriptMessage } from '../src/v6/types';

function pi(event: Record<string, unknown>, inputId = 'input-1'): StreamFrame {
  return { type: 'pi', inputId, event: event as StreamFrame['event'] };
}

function text(value: string): TranscriptMessage {
  return { entryId: value, role: 'assistant', content: [{ type: 'text', text: value }], inputId: 'input-1', timestamp: 1 };
}

describe('v6 stream reducer', () => {
  it('streams text and thinking deltas in place', () => {
    let state: StreamApplyResult = { messages: [], changed: false };
    state = applyStreamFrame(state.messages, pi({ type: 'message_start', message: { role: 'assistant', content: [] } }), 'input-1');
    state = applyStreamFrame(state.messages, pi({ type: 'message_update', assistantMessageEvent: { type: 'text_start', contentIndex: 0 } }), 'input-1');
    state = applyStreamFrame(state.messages, pi({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: '你好' } }), 'input-1');
    state = applyStreamFrame(state.messages, pi({ type: 'message_update', assistantMessageEvent: { type: 'thinking_start', contentIndex: 1 } }), 'input-1');
    state = applyStreamFrame(state.messages, pi({ type: 'message_update', assistantMessageEvent: { type: 'thinking_delta', contentIndex: 1, delta: '分析' } }), 'input-1');
    expect(state.changed).toBe(true);
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0]?.content).toEqual([
      { type: 'text', text: '你好' },
      { type: 'thinking', thinking: '分析' },
    ]);
  });

  it('merges tool call arguments and replaces them with the final tool call', () => {
    let messages: TranscriptMessage[] = [];
    messages = applyStreamFrame(messages, pi({ type: 'message_start', message: { role: 'assistant', content: [] } })).messages;
    messages = applyStreamFrame(messages, pi({ type: 'message_update', assistantMessageEvent: { type: 'toolcall_start', contentIndex: 0 } })).messages;
    messages = applyStreamFrame(messages, pi({ type: 'message_update', assistantMessageEvent: { type: 'toolcall_delta', contentIndex: 0, delta: '{"path"' } })).messages;
    messages = applyStreamFrame(messages, pi({ type: 'message_update', assistantMessageEvent: { type: 'toolcall_delta', contentIndex: 0, delta: ':"a.ts"}' } })).messages;
    messages = applyStreamFrame(messages, pi({ type: 'message_update', assistantMessageEvent: { type: 'toolcall_end', contentIndex: 0, toolCall: { id: 'call-1', name: 'read', arguments: { path: 'a.ts' } } } })).messages;
    expect(messages[0]?.content).toEqual([{ type: 'toolCall', id: 'call-1', name: 'read', arguments: { path: 'a.ts' }, argumentsText: undefined }]);
  });

  it('upserts tool calls and tool results by toolCallId', () => {
    let messages: TranscriptMessage[] = [];
    messages = applyStreamFrame(messages, pi({ type: 'tool_call', toolCallId: 'call-1', toolName: 'read', input: { path: 'a.ts' } })).messages;
    messages = applyStreamFrame(messages, pi({ type: 'tool_call', toolCallId: 'call-1', toolName: 'read', input: { path: 'a.ts' } })).messages;
    expect(messages).toHaveLength(1);
    messages = applyStreamFrame(messages, pi({ type: 'tool_result', toolCallId: 'call-1', toolName: 'read', content: [{ type: 'text', text: 'file body' }], isError: false })).messages;
    expect(messages).toHaveLength(2);
    expect(messages[1]?.role).toBe('toolResult');
    expect(messages[1]?.isError).toBe(false);
  });

  it('replaces streaming state with the authoritative final message', () => {
    let messages: TranscriptMessage[] = [text('earlier')];
    messages = applyStreamFrame(messages, pi({ type: 'message_start', message: { role: 'assistant', content: [] } })).messages;
    messages = applyStreamFrame(messages, pi({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: 'streaming' } })).messages;
    messages = applyStreamFrame(messages, pi({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'text', text: 'final' }] } })).messages;
    expect(messages).toHaveLength(2);
    expect(messages[1]?.content).toEqual([{ type: 'text', text: 'final' }]);
    expect(messages[1]?.streaming).toBe(false);
    expect(dropStreaming(messages)).toHaveLength(1);
  });

  it('ignores business notices and unknown frames without corrupting the transcript', () => {
    const initial = [text('stable')];
    expect(applyStreamFrame(initial, { type: 'invalidate', entity: 'interaction', id: 'i-1' })).toEqual({ messages: initial, changed: false });
    expect(applyStreamFrame(initial, { type: 'context' })).toEqual({ messages: initial, changed: false });
    expect(applyStreamFrame(initial, pi({ type: 'unknown_event' }))).toEqual({ messages: initial, changed: false });
  });

  it('does not treat a normal text frame as a resync command', () => {
    const initial = [text('mentions stream.resync in prose')];
    const result = applyStreamFrame(initial, pi({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: 'more stream.resync' } }));
    expect(result.messages).toHaveLength(2);
  });
});

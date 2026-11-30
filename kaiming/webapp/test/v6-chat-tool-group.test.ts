import { describe, expect, it } from 'vitest';
import { groupToolMessages, isToolGroup } from '../src/v6/chat/tool-group';
import type { TranscriptMessage } from '../src/v6/types';

function toolCall(id: string, name: string): TranscriptMessage {
  return { entryId: `call-${id}`, role: 'toolCall', content: { path: 'a.ts' }, inputId: null, timestamp: 1, toolCallId: id, toolName: name, streaming: true };
}

function toolResult(id: string, text: string): TranscriptMessage {
  return { entryId: `result-${id}`, role: 'toolResult', content: text, inputId: null, timestamp: 2, toolCallId: id, isError: false, streaming: false };
}

describe('v6 tool grouping', () => {
  it('pairs a tool call with its result into one row', () => {
    const items = groupToolMessages([toolCall('t1', 'read'), toolResult('t1', 'ok')]);
    expect(items).toHaveLength(1);
    const group = items[0]!;
    expect(isToolGroup(group)).toBe(true);
    if (isToolGroup(group)) {
      expect(group.call.toolName).toBe('read');
      expect(group.result?.role).toBe('toolResult');
    }
  });

  it('keeps a lone call visible while it is still running', () => {
    const items = groupToolMessages([toolCall('t1', 'read')]);
    expect(items).toHaveLength(1);
    const group = items[0]!;
    expect(isToolGroup(group)).toBe(true);
    if (isToolGroup(group)) expect(group.result).toBeNull();
  });

  it('keeps assistant text between tool calls separate', () => {
    const assistant: TranscriptMessage = { entryId: 'a1', role: 'assistant', content: 'hello', inputId: null, timestamp: 3 };
    const items = groupToolMessages([toolCall('t1', 'read'), toolResult('t1', 'ok'), assistant, toolCall('t2', 'bash')]);
    expect(items).toHaveLength(3);
    expect(isToolGroup(items[0]!)).toBe(true);
    expect(isToolGroup(items[1]!)).toBe(false);
    expect(isToolGroup(items[2]!)).toBe(true);
  });
});

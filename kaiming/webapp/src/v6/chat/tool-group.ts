import type { TranscriptMessage } from '../types';

export interface ToolGroup {
  kind: 'tool-group';
  key: string;
  call: TranscriptMessage;
  result: TranscriptMessage | null;
}

export type TranscriptItem = TranscriptMessage | ToolGroup;

/** Pair a tool call with its result so the transcript shows one row per action. */
export function groupToolMessages(messages: readonly TranscriptMessage[]): TranscriptItem[] {
  const items: TranscriptItem[] = [];
  const groups = new Map<string, ToolGroup>();
  for (const message of messages) {
    if (message.toolCallId === undefined || (message.role !== 'toolCall' && message.role !== 'toolResult')) {
      items.push(message);
      continue;
    }
    const existing = groups.get(message.toolCallId);
    if (existing === undefined) {
      const group: ToolGroup = {
        kind: 'tool-group',
        key: message.toolCallId,
        call: message.role === 'toolCall' ? message : message,
        result: message.role === 'toolResult' ? message : null,
      };
      groups.set(message.toolCallId, group);
      items.push(group);
      continue;
    }
    if (message.role === 'toolCall') existing.call = message;
    else existing.result = message;
  }
  return items;
}

export function isToolGroup(item: TranscriptItem): item is ToolGroup {
  return (item as ToolGroup).kind === 'tool-group';
}

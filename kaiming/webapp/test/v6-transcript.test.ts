import { describe, expect, it } from 'vitest';
import { buildChatRows, formatDuration, lastTaskId } from '../src/v6/chat/transcript';
import { CATALOG, format } from '../src/v6/i18n/catalog';
import type { Translate } from '../src/v6/i18n/I18nProvider';
import type { HistoryMessage } from '../src/v6/data/slot';

const zh: Translate = (key, values) => format(CATALOG['zh-CN'][key], values);
const en: Translate = (key, values) => format(CATALOG.en[key], values);

function text(value: string): HistoryMessage['content'][number] {
  return { type: 'text', text: value };
}

describe('v6 chat transcript rows', () => {
  it('clusters consecutive tool calls and keeps task calls as events', () => {
    const messages: HistoryMessage[] = [
      { entryId: 'u1', role: 'user', content: [text('实施 B-41')] },
      {
        entryId: 'a1',
        role: 'assistant',
        timestamp: '2026-11-30T10:00:00.000Z',
        content: [text('先读文件。'), { type: 'toolCall', id: 'c1', name: 'read', arguments: '{"path":"a.ts"}' }],
      },
      { entryId: 'r1', role: 'toolResult', toolCallId: 'c1', toolName: 'read', timestamp: '2026-11-30T10:00:04.000Z', content: [text('file body')] },
      {
        entryId: 'a2',
        role: 'assistant',
        timestamp: '2026-11-30T10:00:05.000Z',
        content: [{ type: 'toolCall', id: 'c2', name: 'bash', arguments: '{"command":"pnpm test"}' }],
      },
      { entryId: 'r2', role: 'toolResult', toolCallId: 'c2', toolName: 'bash', timestamp: '2026-11-30T10:00:09.000Z', content: [text('ok')] },
      {
        entryId: 'a3',
        role: 'assistant',
        timestamp: '2026-11-30T10:00:10.000Z',
        content: [{ type: 'toolCall', id: 'c3', name: 'task', arguments: '{"op":"dispatch"}' }],
      },
      {
        entryId: 'r3',
        role: 'toolResult',
        toolCallId: 'c3',
        toolName: 'task',
        timestamp: '2026-11-30T10:00:42.000Z',
        content: [
          text('t-1 completed (s-1:completed)\n{"taskId":"t-1","members":[{"roleId":"developer","phase":"develop"}]}'),
        ],
      },
    ];

    const rows = buildChatRows(messages, zh);
    expect(rows.map((row) => row.kind)).toEqual(['message', 'message', 'tool-activity', 'task-event']);
    const activity = rows[2];
    if (activity?.kind !== 'tool-activity') throw new Error('expected a tool activity row');
    expect(activity.callCount).toBe(2);
    expect(activity.summary).toContain('读取 1 个文件');
    expect(activity.summary).toContain('运行 1 条命令');
    expect(activity.duration).toBe('9s');
    const taskEvent = rows[3];
    if (taskEvent?.kind !== 'task-event') throw new Error('expected a task event row');
    expect(taskEvent.title).toBe('派发 开发');
    expect(taskEvent.taskId).toBe('t-1');
    expect(taskEvent.duration).toBe('32s');
    expect(lastTaskId(messages)).toBe('t-1');
    const englishEvent = buildChatRows(messages, en)[3];
    expect(englishEvent?.kind === 'task-event' ? englishEvent.title : '').toBe('Dispatched Developer');
    expect(englishEvent?.kind === 'task-event' ? englishEvent.summary : '').toContain('Develop');
  });

  it('formats durations in the prototype vocabulary', () => {
    expect(formatDuration(820)).toBe('1s');
    expect(formatDuration(9_000)).toBe('9s');
    expect(formatDuration(11 * 60_000 + 42_000)).toBe('11:42');
    expect(formatDuration(3_725_000)).toBe('1:02:05');
  });

  it('does not turn a task query into a business event', () => {
    const messages: HistoryMessage[] = [
      { entryId: 'a1', role: 'assistant', content: [{ type: 'toolCall', id: 'c1', name: 'task', arguments: '{"op":"get"}' }] },
      { entryId: 'r1', role: 'toolResult', toolCallId: 'c1', toolName: 'task', content: [text('{"taskId":"t-1"}')] },
    ];
    const rows = buildChatRows(messages, zh);
    expect(rows.some((row) => row.kind === 'task-event')).toBe(false);
    expect(rows[0]?.kind).toBe('tool-activity');
    expect(lastTaskId(messages)).toBeNull();
  });

  it('renders Task end and control as Task events', () => {
    const messages: HistoryMessage[] = [
      { entryId: 'a1', role: 'assistant', content: [{ type: 'toolCall', id: 'c1', name: 'task', arguments: '{"op":"end"}' }] },
      { entryId: 'r1', role: 'toolResult', toolCallId: 'c1', toolName: 'task', content: [text('{"taskId":"t-9","status":"completed"}')] },
      { entryId: 'a2', role: 'assistant', content: [{ type: 'toolCall', id: 'c2', name: 'task', arguments: '{"op":"control","command":"cancel"}' }] },
      { entryId: 'r2', role: 'toolResult', toolCallId: 'c2', toolName: 'task', content: [text('{"taskId":"t-9"}')] },
    ];
    const events = buildChatRows(messages, zh).filter((row) => row.kind === 'task-event');
    expect(events).toHaveLength(2);
    const end = events[0];
    const control = events[1];
    if (end?.kind !== 'task-event' || control?.kind !== 'task-event') throw new Error('expected two Task event rows');
    expect(end.title).toBe('Task 结束');
    expect(end.summary).toBe('已完成');
    expect(control.title).toBe('Task 控制');
    expect(control.summary).toBe('取消');
    expect(lastTaskId(messages)).toBe('t-9');
  });

  it('renders adopt and recover as Task events', () => {
    const messages: HistoryMessage[] = [
      { entryId: 'a1', role: 'assistant', content: [{ type: 'toolCall', id: 'c1', name: 'task', arguments: '{"op":"adopt"}' }] },
      { entryId: 'r1', role: 'toolResult', toolCallId: 'c1', toolName: 'task', content: [text('{"taskId":"t-9"}')] },
      { entryId: 'a2', role: 'assistant', content: [{ type: 'toolCall', id: 'c2', name: 'task', arguments: '{"op":"recover","resolution":"resolved"}' }] },
      { entryId: 'r2', role: 'toolResult', toolCallId: 'c2', toolName: 'task', content: [text('{"taskId":"t-9"}')] },
    ];
    const events = buildChatRows(messages, zh).filter((row) => row.kind === 'task-event');
    expect(events).toHaveLength(2);
    const adopt = events[0];
    const recover = events[1];
    if (adopt?.kind !== 'task-event' || recover?.kind !== 'task-event') throw new Error('expected two Task event rows');
    expect(adopt.title).toBe('Task 接管');
    expect(recover.title).toBe('Task 恢复');
    expect(recover.summary).toBe('结果：resolved');
  });
});

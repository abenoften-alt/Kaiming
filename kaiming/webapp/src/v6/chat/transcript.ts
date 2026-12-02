import type { ContentBlock, HistoryMessage } from '../data/slot';
import type { Translate } from '../i18n/I18nProvider';
import { phaseLabel, taskStatusLabel } from './labels';
import { roleLabel } from './task-view';

export interface ToolGroup {
  readonly kind: 'tool-group';
  readonly key: string;
  readonly call: HistoryMessage | null;
  readonly result: HistoryMessage | null;
  readonly callBlock: Extract<ContentBlock, { type: 'toolCall' }> | null;
}

export interface ToolActivity {
  readonly kind: 'tool-activity';
  readonly key: string;
  readonly groups: readonly ToolGroup[];
  readonly callCount: number;
  readonly summary: string;
  readonly duration: string | null;
  readonly done: boolean;
  readonly failed: boolean;
  readonly running: boolean;
}

export interface TaskEvent {
  readonly kind: 'task-event';
  readonly key: string;
  /** `task` tool op; stable across locales, unlike the visible `title`. */
  readonly op: string;
  readonly group: ToolGroup;
  readonly title: string;
  readonly summary: string;
  readonly state: 'done' | 'block' | 'run' | 'decide' | 'idle';
  readonly duration: string | null;
  readonly taskId: string | null;
}

export interface MessageRow {
  readonly kind: 'message';
  readonly key: string;
  readonly message: HistoryMessage;
  readonly content: readonly ContentBlock[];
}

export type ChatRow = MessageRow | ToolActivity | TaskEvent;

interface ParsedCall {
  readonly block: Extract<ContentBlock, { type: 'toolCall' }>;
  readonly args: Record<string, unknown> | null;
  readonly text: string;
}

function parsedCall(message: HistoryMessage, block: Extract<ContentBlock, { type: 'toolCall' }>): ParsedCall {
  const raw = block.arguments ?? '';
  let args: Record<string, unknown> | null = null;
  if (typeof raw === 'object' && raw !== null) args = raw as Record<string, unknown>;
  else if (typeof raw === 'string' && raw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (typeof parsed === 'object' && parsed !== null) args = parsed as Record<string, unknown>;
    } catch {
      args = null;
    }
  }
  return { block, args, text: typeof raw === 'string' ? raw : JSON.stringify(raw) };
}

function textOf(message: HistoryMessage): string {
  return message.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
}

function resultJson(message: HistoryMessage | null): Record<string, unknown> | null {
  if (message === null) return null;
  const text = textOf(message);
  const start = text.indexOf('\n{');
  const raw = start >= 0 ? text.slice(start + 1) : text.trim().startsWith('{') ? text : '';
  if (raw === '') return null;
  let depth = 0;
  let end = -1;
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) { end = index; break; }
    }
  }
  if (end < 0) return null;
  try {
    const parsed = JSON.parse(raw.slice(0, end + 1)) as unknown;
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function timestampOf(message: HistoryMessage | null): number | null {
  if (message === null) return null;
  const value = message.timestamp;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value !== '') {
    const parsed = new Date(value).getTime();
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

export function formatDuration(ms: number): string {
  if (ms < 0) return '';
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600);
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function durationBetween(call: HistoryMessage | null, result: HistoryMessage | null): string | null {
  const start = timestampOf(call);
  const end = timestampOf(result);
  if (start === null || end === null || end < start) return null;
  return formatDuration(end - start);
}


function dispatchState(line: string | null, t: Translate): { label: string; waiting: boolean } {
  if (line === null) return { label: '', waiting: false };
  if (line.includes('waiting_user')) return { label: t('common.taskStatus.waiting'), waiting: true };
  if (line.includes('timeout')) return { label: t('task.state.waiting'), waiting: false };
  if (line.includes('completed')) return { label: t('task.event.reportSubmitted'), waiting: false };
  if (line.includes('failed')) return { label: t('common.status.failed'), waiting: false };
  return { label: '', waiting: false };
}

export function buildChatRows(messages: readonly HistoryMessage[], t: Translate): ChatRow[] {
  const resultById = new Map<string, HistoryMessage>();
  for (const message of messages) {
    if (message.role === 'toolResult' && message.toolCallId !== undefined) resultById.set(message.toolCallId, message);
  }
  const consumedResults = new Set<string>();
  const rows: ChatRow[] = [];
  let activity: ToolGroup[] = [];

  const flushActivity = (): void => {
    if (activity.length === 0) return;
    const groups = activity;
    activity = [];
    const start = timestampOf(groups[0]?.call ?? null);
    const last = groups[groups.length - 1];
    const end = timestampOf(last?.result ?? last?.call ?? null);
    rows.push({
      kind: 'tool-activity',
      key: `activity-${groups[0]?.key ?? rows.length}`,
      groups,
      callCount: groups.filter((group) => group.call !== null || group.callBlock !== null).length,
      summary: summarizeActivity(groups, t),
      duration: start === null || end === null || end < start ? null : formatDuration(end - start),
      done: groups.every((group) => group.result !== null),
      failed: groups.some((group) => group.result?.isError === true),
      running: groups.some((group) => group.result === null),
    });
  };

  const addToolGroup = (group: ToolGroup): void => {
    const call = group.callBlock;
    if (call !== null && call.name === 'task' && isTaskEventCall(group)) {
      flushActivity();
      rows.push(taskEventOf(group, t));
      return;
    }
    activity.push(group);
  };

  function isTaskEventCall(group: ToolGroup): boolean {
    const call = group.callBlock;
    if (call === null) return false;
    const parsed = parsedCall(group.call ?? { entryId: group.key, role: 'assistant', content: [] }, call);
    const op = typeof parsed.args?.['op'] === 'string' ? parsed.args['op'] : '';
    return op === 'create' || op === 'dispatch' || op === 'update' || op === 'continue' || op === 'control' || op === 'end' || op === 'adopt' || op === 'recover';
  }

  for (const message of messages) {
    if (message.role === 'toolResult') continue;
    if (message.role === 'assistant' || message.role === 'system') {
      const other: ContentBlock[] = [];
      const calls: Array<Extract<ContentBlock, { type: 'toolCall' }>> = [];
      for (const block of message.content) {
        if (block.type === 'toolCall') calls.push(block);
        else other.push(block);
      }
      // One assistant message may carry prose and several tool calls. Prose is one row; the
      // tool calls join the surrounding activity cluster instead of splitting it.
      if (other.length > 0) {
        flushActivity();
        rows.push({ kind: 'message', key: message.entryId, message, content: other });
      }
      for (const block of calls) {
        const callId = block.id ?? `${message.entryId}:${block.name ?? 'tool'}`;
        const result = resultById.get(callId) ?? null;
        if (callId !== undefined) consumedResults.add(callId);
        addToolGroup({ kind: 'tool-group', key: callId, call: message, result, callBlock: block });
      }
      continue;
    }
    flushActivity();
    rows.push({ kind: 'message', key: message.entryId, message, content: message.content });
  }
  flushActivity();
  // A result whose call was not in the window is still real work: one compact row, not a JSON dump.
  for (const message of messages) {
    if (message.role !== 'toolResult') continue;
    if (message.toolCallId !== undefined && consumedResults.has(message.toolCallId)) continue;
    const group: ToolGroup = { kind: 'tool-group', key: message.entryId, call: null, result: message, callBlock: null };
    activity.push(group);
    flushActivity();
  }
  return rows;
}

function summarizeActivity(groups: readonly ToolGroup[], t: Translate): string {
  const counts = new Map<string, number>();
  for (const group of groups) {
    const name = group.callBlock?.name ?? group.result?.toolName ?? 'tool';
    const key = name === 'read' || name === 'write' || name === 'edit' ? name : name === 'grep' || name === 'search' || name === 'find' ? 'search' : name;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const parts: string[] = [];
  const read = counts.get('read');
  if (read !== undefined) parts.push(t('chat.activity.read', { count: read }));
  const search = counts.get('search');
  if (search !== undefined) parts.push(t('chat.activity.search', { count: search }));
  const bash = counts.get('bash');
  if (bash !== undefined) parts.push(t('chat.activity.bash', { count: bash }));
  const inspect = counts.get('inspect');
  if (inspect !== undefined) parts.push(t('chat.activity.inspect', { count: inspect }));
  const write = counts.get('write');
  if (write !== undefined) parts.push(t('chat.activity.write', { count: write }));
  const edit = counts.get('edit');
  if (edit !== undefined) parts.push(t('chat.activity.edit', { count: edit }));
  for (const [name, count] of counts) {
    if (['read', 'search', 'bash', 'inspect', 'write', 'edit'].includes(name)) continue;
    parts.push(t('chat.activity.named', { name, count }));
    if (parts.length >= 4) break;
  }
  return parts.slice(0, 4).join(' · ') || t('chat.activity.fallback');
}

function taskEventOf(group: ToolGroup, t: Translate): TaskEvent {
  const call = group.callBlock;
  if (call === null) {
    return { kind: 'task-event', key: group.key, op: '', group, title: 'Task', summary: '', state: 'idle', duration: null, taskId: null };
  }
  const parsed = parsedCall(group.call ?? { entryId: group.key, role: 'assistant', content: [] }, call);
  const args = parsed.args ?? {};
  const op = typeof args['op'] === 'string' ? args['op'] : '';
  const resultText = group.result === null ? '' : textOf(group.result);
  const firstLine = resultText.split('\n')[0] ?? '';
  const json = resultJson(group.result);
  const members = Array.isArray(json?.['members']) ? (json?.['members'] as Array<Record<string, unknown>>) : [];
  const roles = members
    .map((member) => (typeof member['roleId'] === 'string' ? roleLabel(member['roleId'], t) : ''))
    .filter((value): value is string => value !== '');
  const phases = members
    .map((member) => (typeof member['phase'] === 'string' ? phaseLabel(member['phase'], t) : ''))
    .filter((value): value is string => value !== '');
  const taskId = typeof json?.['taskId'] === 'string' ? json['taskId'] : firstLine.match(/t-[a-z0-9]+/)?.[0] ?? null;
  const phase = typeof args['phase'] === 'string' ? phaseLabel(args['phase'], t) : phases[0] ?? null;
  const duration = durationBetween(group.call, group.result);
  if (op === 'create') {
    return {
      kind: 'task-event', key: group.key, op, group,
      title: t('task.event.created'),
      summary: [taskId ?? '', phase ?? '', t('task.event.createdNote')].filter(Boolean).join(' · '),
      state: 'done',
      duration,
      taskId,
    };
  }
  if (op === 'dispatch') {
    const state = dispatchState(firstLine, t);
    return {
      kind: 'task-event', key: group.key, op, group,
      title: roles.length > 0
        ? t('task.event.dispatched', { roles: roles.join(t('chat.listSeparator')) })
        : t('task.event.dispatchMembers'),
      summary: [phases[0] ?? phase ?? '', state.label].filter(Boolean).join(' · '),
      state: group.result === null ? 'run' : group.result.isError === true ? 'block' : state.waiting ? 'decide' : 'done',
      duration,
      taskId,
    };
  }
  if (op === 'update') {
    return {
      kind: 'task-event', key: group.key, op, group,
      title: t('task.event.updated'),
      summary: phase === null ? t('task.event.phaseUpdate') : t('task.event.phase', { phase }),
      state: group.result === null ? 'run' : group.result.isError === true ? 'block' : 'done',
      duration,
      taskId,
    };
  }
  const eventState = group.result === null ? 'run' : group.result.isError === true ? 'block' : 'done';
  if (op === 'continue') {
    return {
      kind: 'task-event', key: group.key, op, group,
      title: t('task.event.continued'),
      summary: firstLine !== '' ? firstLine : t('task.event.continueTask'),
      state: eventState,
      duration,
      taskId,
    };
  }
  if (op === 'control') {
    const command = typeof args['command'] === 'string' ? args['command'] : '';
    const label = command === 'pause'
      ? t('chat.control.pause')
      : command === 'resume'
        ? t('chat.control.resume')
        : command === 'cancel'
          ? t('common.cancel')
          : t('task.event.controlFallback');
    return {
      kind: 'task-event', key: group.key, op, group,
      title: t('task.event.control'),
      summary: label,
      state: eventState,
      duration,
      taskId,
    };
  }
  if (op === 'end') {
    const status = typeof json?.['status'] === 'string' ? taskStatusLabel(json['status'], t) : t('task.event.endedStatus');
    return {
      kind: 'task-event', key: group.key, op, group,
      title: t('task.event.ended'),
      summary: status,
      state: eventState,
      duration,
      taskId,
    };
  }
  if (op === 'adopt') {
    return {
      kind: 'task-event', key: group.key, op, group,
      title: t('task.event.adopted'),
      summary: firstLine !== '' ? firstLine : t('task.event.adoptTask'),
      state: eventState,
      duration,
      taskId,
    };
  }
  if (op === 'recover') {
    const resolution = typeof args['resolution'] === 'string' ? args['resolution'] : '';
    return {
      kind: 'task-event', key: group.key, op, group,
      title: t('task.event.recovered'),
      summary: resolution === ''
        ? (firstLine !== '' ? firstLine : t('task.event.recoverTask'))
        : t('task.event.resolution', { resolution }),
      state: eventState,
      duration,
      taskId,
    };
  }

  return {
    kind: 'task-event', key: group.key, op, group,
    title: t('task.event.operation'),
    summary: op !== '' ? op : phases[0] ?? '',
    state: group.result === null ? 'run' : group.result.isError === true ? 'block' : 'done',
    duration,
    taskId,
  };
}

/**
 * The newest Task id a real Task event names. A finished Task is no longer the session's
 * `currentTaskId`, but the ledger and the terminal card still belong in the conversation: this is
 * what a reload reads to restore that record instead of silently dropping it.
 */
export function lastTaskId(messages: readonly HistoryMessage[]): string | null {
  // Only Task ids are read here, never a label: an identity translator keeps this helper
  // independent of the locale while reusing the one row-building path.
  const rows = buildChatRows(messages, (key) => key);
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    if (row?.kind === 'task-event' && row.taskId !== null) return row.taskId;
  }
  return null;
}

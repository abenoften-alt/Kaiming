import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { newRequestId, RpcClient } from '../data/rpc';
import { toast } from '../data/toast';
import { Icon, StateGlyph, type GlyphKind } from '../design/Icon';
import { phaseLabel, taskStatusLabel } from '../chat/labels';
import { Markdown } from '../chat/Markdown';
import { formatDuration } from '../chat/transcript';
import { BacklogDrawer, type BacklogItemView, type BacklogIssueView, type BacklogTaskRefView } from './BacklogDrawer';
import './project-pages.css';
import { useMarkdownFileLinks } from '../files/file-links';

export interface ProjectPageProps {
  readonly rpc: RpcClient;
  readonly projectId: string;
  readonly tab: 'board' | 'tasks' | 'modules';
  readonly selected: string | null;
  readonly onNavigate: (path: string) => void;
}

interface ProjectAggregateRow {
  readonly projectId: string;
  readonly realPath: string;
  readonly revision: number;
  readonly directoryExists: boolean;
  readonly problem?: string;
  readonly taskCount: number;
  readonly updatedAt: string;
  readonly pendingDecisions?: number;
  readonly worktreeCount?: number;
  readonly residualCount?: number;
}

interface BacklogRead {
  readonly items: readonly BacklogItemView[];
  readonly issues: readonly BacklogIssueView[];
  readonly warnings: readonly BacklogIssueView[];
  readonly nextCursor: string | null;
}

interface PendingInteractionView {
  readonly interactionId: string;
  readonly method: string;
  readonly title: string;
  readonly message: string | null;
  readonly options: string[] | null;
  readonly placeholder: string | null;
  readonly inputId: string | null;
  readonly taskId: string | null;
  readonly sourceSessionId: string;
  readonly chiefSessionId?: string;
  readonly revision: number;
  readonly createdAt: string;
}

interface TaskRowView {
  readonly taskId: string;
  readonly type: string;
  readonly workKind?: string;
  readonly phase: string;
  readonly status: string;
  readonly goal: string;
  readonly chiefSessionId: string;
  readonly backlogIds?: readonly string[];
  readonly reworkCount?: number;
  readonly requiresTest?: boolean;
  readonly verificationProfile?: string | null;
  readonly workspaceState?: string;
  readonly branchName?: string | null;
  readonly workspacePath?: string | null;
  readonly scope?: string;
  readonly updatedAt: string;
  readonly createdAt?: string;
}

interface TaskMemberView {
  readonly sessionId: string;
  readonly roleId: string;
  readonly phase: string;
  readonly label: string;
  readonly activity: string;
  readonly executionStartedAt?: string | null;
  readonly executionEndedAt?: string | null;
  readonly lastInputStatus?: string | null;
  readonly reportMissing?: boolean;
}

interface TaskResultView {
  readonly resultId: string;
  readonly kind: string;
  readonly verdict: string | null;
  readonly summary: string | null;
  readonly sessionId: string;
  readonly createdAt: string;
}

interface TaskDetailTaskView extends TaskRowView {
  readonly verificationProfile?: string | null;
  readonly scope: string;
  readonly summary: string | null;
  readonly nextStep: string | null;
  readonly blockReason: string | null;
  readonly completionResultId: string | null;
  readonly worktreeRoot: string | null;
  readonly workspacePath: string | null;
  readonly branchName: string | null;
}

interface ScopeCheck {
  readonly declared: readonly string[] | null;
  readonly outOfScope: readonly string[];
}

interface TaskDetailRead {
  readonly task: TaskDetailTaskView;
  readonly plan: { readonly markdown: string; readonly current: boolean } | null;
  readonly scopeCheck: ScopeCheck | null;
  readonly members: readonly TaskMemberView[];
  readonly results: readonly TaskResultView[];
}

interface TaskReportRead {
  readonly text: string;
  readonly truncated: boolean;
  readonly version: string;
  readonly path: string;
  readonly relativePath: string | null;
  readonly result: TaskResultView;
}

interface ChainStep {
  readonly key: string;
  readonly gate?: boolean;
  readonly state: 'done' | 'current' | 'planned';
}

const OPEN_STATUS: Record<string, true> = {
  active: true,
  waiting: true,
  pausing: true,
  paused: true,
  cancelling: true,
};

const RESULT_KIND: Record<string, string> = {
  plan: '计划',
  design: '设计',
  develop: '开发',
  review: '审核',
  test: '测试',
  settlement: '结算',
  investigate: '调查',
  document: '文档',
};

const WORK_KIND: Record<string, string> = {
  implement: '实施',
  design: '设计',
  document: '文档',
  investigate: '只读',
};


function projectHref(projectId: string, tab: 'board' | 'tasks' | 'modules', selected: string | null = null): string {
  const params = new URLSearchParams();
  if (projectId !== '') params.set('project', projectId);
  if (tab !== 'board') params.set('tab', tab);
  if (selected !== null && selected !== '') params.set('selected', selected);
  const query = params.toString();
  return `/v6/project${query === '' ? '' : `?${query}`}`;
}

function chatHref(projectId: string, sessionId: string | undefined): string {
  const params = new URLSearchParams();
  if (projectId !== '') params.set('project', projectId);
  if (sessionId !== undefined && sessionId !== '') params.set('session', sessionId);
  const query = params.toString();
  return `/v6${query === '' ? '' : `?${query}`}`;
}

function filesHref(projectId: string, path: string, line?: number): string {
  const params = new URLSearchParams();
  if (projectId !== '') params.set('project', projectId);
  params.set('path', path);
  if (line !== undefined && line > 0) params.set('line', String(line));
  return `/v6/files?${params.toString()}`;
}
function inboxHref(projectId: string): string {
  return `/v6/inbox${projectId === '' ? '' : `?project=${encodeURIComponent(projectId)}`}`;
}

function isOpenTask(task: { readonly status: string }): boolean {
  return OPEN_STATUS[task.status] === true;
}

function statusView(status: string): { readonly cls: 'run' | 'dec' | 'ok' | 'bad' | 'unk' | 'idle'; readonly glyph: GlyphKind } {
  if (status === 'active' || status === 'pausing') return { cls: 'run', glyph: 'run' };
  if (status === 'waiting' || status === 'paused' || status === 'cancelling') return { cls: 'dec', glyph: 'decide' };
  if (status === 'completed') return { cls: 'ok', glyph: 'done' };
  if (status === 'failed') return { cls: 'bad', glyph: 'block' };
  if (status === 'cancelled') return { cls: 'idle', glyph: 'idle' };
  return { cls: 'unk', glyph: 'wait' };
}

function workKindOf(workKind: string | undefined, type: string): 'implement' | 'design' | 'document' | 'investigate' {
  if (workKind === 'design' || workKind === 'document' || workKind === 'investigate') return workKind;
  return type === 'read' ? 'investigate' : 'implement';
}

function kindLabel(workKind: string | undefined, type: string): string {
  return WORK_KIND[workKindOf(workKind, type)] ?? '实施';
}

function chainFor(
  workKind: string | undefined,
  taskType: string,
  phase: string,
  requiresTest: boolean | undefined,
  pending: boolean,
  completed: boolean,
): readonly ChainStep[] {
  const kind = workKind ?? (taskType === 'read' ? 'investigate' : 'implement');
  const test = requiresTest ?? true;
  const keys =
    kind === 'design'
      ? ['design', 'review', 'gate', 'settle']
      : kind === 'document'
        ? ['plan', 'design', 'review', 'settle']
        : kind === 'investigate'
          ? ['analyze', 'settle']
          : phase === 'design'
            ? ['design', 'develop', 'review', ...(test ? ['test'] : []), 'settle']
            : ['plan', 'develop', 'review', ...(test ? ['test'] : []), 'settle'];
  const current = keys.indexOf(phase);
  return keys.map((key, index) => {
    if (completed) return { key, ...(key === 'gate' ? { gate: true } : {}), state: 'done' as const };
    if (key === 'gate') {
      return {
        key,
        gate: true,
        state: phase === 'settle' ? 'done' : pending ? 'current' : 'planned',
      };
    }
    return { key, state: index < current ? 'done' : index === current ? 'current' : 'planned' };
  });
}

function activeWork(item: BacklogItemView): BacklogTaskRefView | undefined {
  return (
    item.openTasks[0] ??
    (item.producerTasks ?? []).find(
      (task) => task.workKind === 'design' && OPEN_STATUS[task.status] === true,
    )
  );
}

function awaitingDesign(item: BacklogItemView): boolean {
  return [...item.openTasks, ...(item.producerTasks ?? [])].some(
    (task) => task.workKind === 'design' && OPEN_STATUS[task.status] === true,
  );
}

function chainOfItem(item: BacklogItemView, pending: boolean): readonly ChainStep[] {
  const active = activeWork(item);
  return chainFor(
    active?.workKind ?? (item.ready ? 'implement' : 'design'),
    'write',
    active?.phase ?? (item.ready ? 'plan' : 'design'),
    active?.requiresTest,
    pending,
    false,
  );
}

function workspaceLabel(task: { readonly workspaceState?: string; readonly branchName?: string | null }): string {
  const state = task.workspaceState;
  const branch = task.branchName === null || task.branchName === undefined || task.branchName === '' ? null : `⎇ ${task.branchName}`;
  if (state === 'merged') return '已合入 main';
  if (state === 'branch_kept') return branch === null ? '分支保留' : `分支保留 ${branch}`;
  if (state === 'removed') return branch === null ? '已清理' : `已清理 · ${branch}`;
  if (state === 'provisioning') return '准备中';
  if (state === 'active') return branch ?? '工作区';
  if (branch !== null) return branch;
  if (state === 'legacy' || state === 'in_place') return 'main';
  return state ?? '—';
}

function clockText(value: string | undefined): string {
  if (value === undefined || value === '') return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function dayTimeText(value: string | undefined): string {
  if (value === undefined || value === '') return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const days = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return `${days[date.getDay()] ?? ''} ${clockText(value)}`;
}

function detailDuration(detail: TaskDetailRead, now: number): string | null {
  let total = 0;
  let seen = false;
  for (const member of detail.members) {
    if (member.executionStartedAt === null || member.executionStartedAt === undefined) continue;
    const start = new Date(member.executionStartedAt).getTime();
    const end =
      member.executionEndedAt === null || member.executionEndedAt === undefined
        ? member.activity === 'processing'
          ? now
          : null
        : new Date(member.executionEndedAt).getTime();
    if (end === null || Number.isNaN(start) || Number.isNaN(end) || end < start) continue;
    total += end - start;
    seen = true;
  }
  return seen ? formatDuration(total) : null;
}

/** Task window: creation to terminal state, or to now while it is still moving. */
function taskWindowDuration(task: TaskRowView, now: number): string | null {
  if (task.createdAt === undefined || task.createdAt === '') return null;
  const start = new Date(task.createdAt).getTime();
  const terminal = task.status === 'completed' || task.status === 'cancelled' || task.status === 'paused';
  const end = terminal ? new Date(task.updatedAt).getTime() : now;
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return formatDuration(end - start);
}

function acceptanceProgress(markdown: string | null): { readonly done: number; readonly total: number } | null {
  if (markdown === null) return null;
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => /^#{2,4}\s+.*(验收|acceptance)/i.test(line.trim()));
  if (start < 0) return null;
  const level = (lines[start]?.match(/^#+/)?.[0] ?? '##').length;
  let index = start + 1;
  let total = 0;
  let done = 0;
  while (index < lines.length) {
    const line = lines[index] ?? '';
    const heading = line.match(/^(#{1,6})\s+/);
    if (heading !== null && (heading[1]?.length ?? 0) <= level) break;
    const item = /^\s*[-*]\s+\[([ xX])\]/.exec(line);
    if (item !== null) {
      total += 1;
      if (item[1] !== ' ') done += 1;
    }
    index += 1;
  }
  return total === 0 ? null : { done, total };
}

function moduleTable(markdown: string | null): { readonly headers: readonly string[]; readonly rows: readonly { readonly cells: readonly string[] }[] } | null {
  if (markdown === null) return null;
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => /^#{2,3}\s+(模块|modules)\s*$/i.test(line.trim()));
  if (start < 0) return null;
  const level = (lines[start]?.match(/^#+/)?.[0] ?? '##').length;
  let index = start + 1;
  const body: string[] = [];
  while (index < lines.length) {
    const heading = lines[index]?.match(/^(#{1,6})\s+/);
    if (heading != null && (heading[1]?.length ?? 0) <= level) break;
    body.push(lines[index] ?? '');
    index += 1;
  }
  const tableStart = body.findIndex((line) => line.trim().startsWith('|'));
  if (tableStart < 0) return null;
  const rows: { cells: string[] }[] = [];
  for (const line of body.slice(tableStart)) {
    if (!line.trim().startsWith('|')) {
      if (rows.length > 0) break;
      continue;
    }
    const cells = line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());
    if (cells.every((cell) => /^:?-{2,}:?$/.test(cell))) continue;
    rows.push({ cells });
  }
  const headers = rows[0];
  return headers === undefined ? null : { headers: headers.cells, rows: rows.slice(1) };
}

function cellPath(cell: string): string | undefined {
  const token = cell.trim().replace(/^`|`$/g, '');
  if (token === '' || token.includes('`') || /\s/.test(token)) return undefined;
  if (token.startsWith('/') || token.startsWith('~') || /^[a-z]+:\/\//i.test(token)) return undefined;
  if (!/^[\w.@/-]+$/.test(token)) return undefined;
  if (token.endsWith('/')) return token;
  return /\.(tsx?|jsx?|json|md)$/i.test(token) ? token : undefined;
}

function useVisiblePoll(read: () => Promise<void>, everyMs = 5000): void {
  useEffect(() => {
    void read();
    let timer: number | null = null;
    const start = (): void => {
      if (timer !== null) window.clearInterval(timer);
      timer = window.setInterval(() => {
        if (document.visibilityState === 'visible') void read();
      }, everyMs);
    };
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') void read();
    };
    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (timer !== null) window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [read, everyMs]);
}

/** A read that never settles must become a visible retryable error, not an endless skeleton. */
function readWithTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  const timeout = new Promise<T>((_resolve, reject) => {
    window.setTimeout(() => reject(new Error(`${label}读取超时；服务端可能正忙，请重试。`)), 15_000);
  });
  return Promise.race([promise, timeout]);
}

function useBacklog(rpc: RpcClient, projectId: string, enabled: boolean) {
  const [data, setData] = useState<BacklogRead>({ items: [], issues: [], warnings: [], nextCursor: null });
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<void> => {
    if (!enabled) return;
    if (projectId === '') {
      setData({ items: [], issues: [], warnings: [], nextCursor: null });
      setLoading(false);
      setLoaded(true);
      return;
    }
    try {
      const read = await readWithTimeout(rpc.call<BacklogRead>('backlog.list', { projectId, state: 'all', limit: 200 }), '待办');
      setData({ items: read.items, issues: read.issues, warnings: read.warnings, nextCursor: read.nextCursor });
      setError(null);
      setLoaded(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, [rpc, projectId, enabled]);
  useVisiblePoll(reload);

  const write = useCallback(
    async (method: string, params: Record<string, unknown>): Promise<BacklogItemView> => {
      const result = await rpc.call<{ item: BacklogItemView }>(
        method,
        { projectId, ...params },
        { requestId: newRequestId('backlog') },
      );
      await reload();
      return result.item;
    },
    [rpc, projectId, reload],
  );

  const add = useCallback(
    (title: string) => write('backlog.add', { title }),
    [write],
  );
  const update = useCallback(
    (id: string, expectedDigest: string, patch: { title?: string; body?: string; specRefs?: string[] }) =>
      write('backlog.update', { id, expectedDigest, ...patch }),
    [write],
  );
  const close = useCallback(
    (id: string, expectedDigest: string, state: 'done' | 'dropped', note: string) =>
      write('backlog.close', { id, expectedDigest, state, note }),
    [write],
  );
  const reopen = useCallback(
    (id: string, expectedDigest: string, note: string) =>
      write('backlog.reopen', { id, expectedDigest, note }),
    [write],
  );

  return { data, loading, loaded, error, reload, add, update, close, reopen };
}

function useProjectAggregate(rpc: RpcClient, projectId: string) {
  const [row, setRow] = useState<ProjectAggregateRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<void> => {
    if (projectId === '') {
      setRow(null);
      setError(null);
      return;
    }
    try {
      const read = await readWithTimeout(
        rpc.call<{ projects: readonly ProjectAggregateRow[] }>('project.list', { limit: 200 }),
        '项目',
      );
      setRow(read.projects.find((entry) => entry.projectId === projectId) ?? null);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [rpc, projectId]);
  useVisiblePoll(reload, 10_000);
  return { row, error, reload };
}

function usePendingInteractions(rpc: RpcClient, projectId: string) {
  const [all, setAll] = useState<readonly PendingInteractionView[]>([]);
  const [byTask, setByTask] = useState<ReadonlyMap<string, PendingInteractionView>>(new Map());
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<void> => {
    if (projectId === '') {
      setAll([]);
      setByTask(new Map());
      setError(null);
      return;
    }
    try {
      const read = await readWithTimeout(
        rpc.call<{ interactions: readonly PendingInteractionView[] }>('interaction.list', { projectId }),
        '待回答',
      );
      const next = new Map<string, PendingInteractionView>();
      for (const interaction of read.interactions) {
        if (interaction.taskId !== null && !next.has(interaction.taskId)) {
          next.set(interaction.taskId, interaction);
        }
      }
      setAll(read.interactions);
      setByTask(next);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [rpc, projectId]);
  useVisiblePoll(reload);
  return { all, byTask, error, reload };
}

function useTaskRows(rpc: RpcClient, projectId: string, enabled: boolean) {
  const [tasks, setTasks] = useState<readonly TaskRowView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);

  const page = useCallback(
    async (after?: string): Promise<{ rows: readonly TaskRowView[]; next: string | null }> => {
      const read = await readWithTimeout(
        rpc.call<{ tasks: readonly TaskRowView[]; nextCursor: string | null }>('task.list', {
          projectId,
          limit: 200,
          ...(after === undefined ? {} : { cursor: after }),
        }),
        'Task',
      );
      return { rows: read.tasks, next: read.nextCursor };
    },
    [rpc, projectId],
  );

  const reload = useCallback(async (): Promise<void> => {
    if (!enabled) return;
    if (projectId === '') {
      setTasks([]);
      setCursor(null);
      setLoading(false);
      setLoaded(true);
      setError(null);
      return;
    }
    try {
      const first = await page();
      setTasks(first.rows);
      setCursor(first.next);
      setError(null);
      setLoaded(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, [page, projectId, enabled]);
  useVisiblePoll(reload);

  const loadMore = useCallback(async (): Promise<void> => {
    if (cursor === null) return;
    try {
      const next = await page(cursor);
      setTasks((previous) => [
        ...previous,
        ...next.rows.filter((row) => !previous.some((shown) => shown.taskId === row.taskId)),
      ]);
      setCursor(next.next);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [cursor, page]);

  return { tasks, error, loading, loaded, reload, loadMore, hasMore: cursor !== null };
}

function useProjectFile(rpc: RpcClient, projectId: string) {
  const [text, setText] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<void> => {
    if (projectId === '') {
      setText(null);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    try {
      const read = await readWithTimeout(
        rpc.call<{ text: string | null; binary: boolean }>('project.files.read', {
          projectId,
          path: '.dev/PROJECT.md',
        }),
        '.dev/PROJECT.md',
      );
      setText(read.text);
      setError(read.text === null ? '.dev/PROJECT.md 不是文本文件。' : null);
    } catch (cause) {
      setText(null);
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, [rpc, projectId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { text, loading, error, reload };
}

function useTaskDetail(rpc: RpcClient, projectId: string, taskId: string | null) {
  const [detail, setDetail] = useState<TaskDetailRead | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadedId = useRef<string | null>(null);

  useEffect(() => {
    loadedId.current = null;
    setDetail(null);
    setLoading(false);
    setError(null);
  }, [taskId]);

  const reload = useCallback(async (): Promise<void> => {
    if (taskId === null || projectId === '') {
      setDetail(null);
      setError(null);
      setLoading(false);
      return;
    }
    const isNew = loadedId.current !== taskId;
    if (isNew) {
      setLoading(true);
      setDetail(null);
    }
    try {
      const read = await readWithTimeout(rpc.call<TaskDetailRead>('task.get', { projectId, taskId, includePlan: true }), 'Task 详情');
      setDetail(read);
      loadedId.current = taskId;
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (isNew) setLoading(false);
    }
  }, [rpc, projectId, taskId]);
  useVisiblePoll(reload);

  return { detail, loading, error, reload };
}

interface BoardCardView {
  readonly item: BacklogItemView;
  readonly awaitingDesign: boolean;
  readonly reworkCount: number;
}

function boardOf(items: readonly BacklogItemView[]): {
  readonly ideas: readonly BoardCardView[];
  readonly designing: readonly BoardCardView[];
  readonly ready: readonly BoardCardView[];
  readonly implementing: readonly BoardCardView[];
  readonly completed: readonly BacklogItemView[];
} {
  const ideas: BoardCardView[] = [];
  const designing: BoardCardView[] = [];
  const ready: BoardCardView[] = [];
  const implementing: BoardCardView[] = [];
  const completed: BacklogItemView[] = [];
  for (const item of items) {
    if (item.state !== 'open') {
      completed.push(item);
      continue;
    }
    const active = item.openTasks[0];
    const reworkCount = Math.max(0, ...(item.relatedTasks ?? []).map((task) => task.reworkCount ?? 0));
    const card = { item, awaitingDesign: awaitingDesign(item), reworkCount };
    if (active?.workKind === 'design') designing.push(card);
    else if (active !== undefined) implementing.push(card);
    else if (item.ready) ready.push(card);
    else ideas.push(card);
  }
  return { ideas, designing, ready, implementing, completed };
}

function Chain({ steps, pending }: { readonly steps: readonly ChainStep[]; readonly pending: boolean }): JSX.Element {
  return (
    <span className="v6p-chain" aria-label="阶段链">
      {steps.map((step, index) => {
        const glyph: GlyphKind =
          step.state === 'done'
            ? 'done'
            : step.state === 'planned'
              ? 'plan'
              : step.gate === true && pending
                ? 'decide'
                : 'run';
        return (
          <span key={`${step.key}-${String(index)}`} className="row" style={{ gap: 4 }}>
            {index > 0 && <span className="f3 t11">›</span>}
            <span className={`row t12 ${step.state === 'current' ? 'b6' : step.state === 'planned' ? 'f3' : 'f2'}`} style={{ gap: 3 }}>
              <StateGlyph kind={glyph} size={10} />
              {step.gate === true ? '确认' : phaseLabel(step.key)}
            </span>
          </span>
        );
      })}
    </span>
  );
}

export function ProjectPage({ rpc, projectId, tab, selected, onNavigate }: ProjectPageProps): JSX.Element {
  const backlog = useBacklog(rpc, projectId, tab === 'board');
  const tasksState = useTaskRows(rpc, projectId, tab === 'board' || tab === 'tasks');
  const pending = usePendingInteractions(rpc, projectId);
  const aggregate = useProjectAggregate(rpc, projectId);
  const projectFile = useProjectFile(rpc, projectId);
  const taskIdSelected = tab === 'tasks' ? selected : null;
  const taskDetail = useTaskDetail(rpc, projectId, taskIdSelected);
  const openReportLink = useMarkdownFileLinks(projectId, aggregate.row?.realPath ?? '', taskIdSelected, onNavigate);

  const [addTitle, setAddTitle] = useState('');
  const [addBusy, setAddBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'implement' | 'design' | 'document' | 'read' | 'cancelled'>('all');
  const [report, setReport] = useState<TaskReportRead | null>(null);
  const [reportBusy, setReportBusy] = useState<string | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setReport(null);
    setReportBusy(null);
    setReportError(null);
  }, [taskIdSelected]);

  useEffect(() => {
    if (taskDetail.detail === null || !isOpenTask(taskDetail.detail.task)) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [taskDetail.detail]);

  const board = useMemo(() => boardOf(backlog.data.items), [backlog.data.items]);
  const modules = useMemo(() => moduleTable(projectFile.text), [projectFile.text]);
  const taskById = useMemo(
    () => new Map(tasksState.tasks.map((task) => [task.taskId, task])),
    [tasksState.tasks],
  );
  const direct = useMemo(
    () => tasksState.tasks.filter((task) => (task.backlogIds ?? []).length === 0 && isOpenTask(task)),
    [tasksState.tasks],
  );
  const openTaskCount = useMemo(
    () => tasksState.tasks.filter((task) => isOpenTask(task)).length,
    [tasksState.tasks],
  );
  const item = selected !== null ? backlog.data.items.find((entry) => entry.id === selected) : undefined;

  const filteredTasks = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return tasksState.tasks.filter((task) => {
      if (filter === 'implement' && workKindOf(task.workKind, task.type) !== 'implement') return false;
      if (filter === 'design' && workKindOf(task.workKind, task.type) !== 'design') return false;
      if (filter === 'document' && workKindOf(task.workKind, task.type) !== 'document') return false;
      if (filter === 'read' && workKindOf(task.workKind, task.type) !== 'investigate') return false;
      if (filter === 'cancelled' && task.status !== 'cancelled') return false;
      if (needle === '') return true;
      return (
        task.taskId.toLowerCase().includes(needle) ||
        task.goal.toLowerCase().includes(needle) ||
        (task.backlogIds ?? []).some((id) => id.toLowerCase().includes(needle))
      );
    });
  }, [tasksState.tasks, query, filter]);

  const openRows = filteredTasks.filter((task) => isOpenTask(task));
  const closedRows = filteredTasks.filter((task) => !isOpenTask(task));
  const openBacklogCount = backlog.data.items.filter((entry) => entry.state === 'open').length;
  const doneBacklogCount = backlog.data.items.filter((entry) => entry.state === 'done').length;
  const totalTaskCount = aggregate.row === null ? tasksState.tasks.length : aggregate.row.taskCount;
  const totalResidual = aggregate.row?.residualCount ?? 0;
  const totalWorktrees = aggregate.row?.worktreeCount ?? 0;
  const pendingCount = pending.all.length;

  const workspaceLabelOf = (taskId: string): string | null => {
    const row = taskById.get(taskId);
    return row === undefined ? null : workspaceLabel(row);
  };

  const navigateTab = (next: 'board' | 'tasks' | 'modules'): void => {
    onNavigate(projectHref(projectId, next));
  };

  const selectItem = (id: string | null): void => {
    onNavigate(projectHref(projectId, 'board', id));
  };

  const selectTask = (id: string | null): void => {
    onNavigate(projectHref(projectId, 'tasks', id));
  };

  const openSession = (sessionId: string | undefined): void => {
    onNavigate(chatHref(projectId, sessionId));
  };

  const openFile = (path: string, line?: number): void => {
    onNavigate(filesHref(projectId, path, line));
  };

  const handOff = (text: string, chiefSessionId: string | undefined): void => {
    try {
      sessionStorage.setItem('v6.seed', text);
    } catch {
      // The composer is still reachable; losing the hint must not block navigation.
    }
    openSession(chiefSessionId);
  };

  const add = async (): Promise<void> => {
    const value = addTitle.trim();
    if (value === '' || addBusy) return;
    setAddBusy(true);
    try {
      const created = await backlog.add(value);
      setAddTitle('');
      toast(`已记下 ${created.id}（没有开工）`, 'success');
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : String(cause), 'error');
    } finally {
      setAddBusy(false);
    }
  };

  const loadReport = async (resultId: string): Promise<void> => {
    if (taskIdSelected === null || reportBusy !== null) return;
    setReportBusy(resultId);
    setReport(null);
    setReportError(null);
    try {
      const read = await readWithTimeout(
        rpc.call<TaskReportRead>('task.report.get', {
          projectId,
          taskId: taskIdSelected,
          resultId,
        }),
        '报告',
      );
      setReport(read);
    } catch (cause) {
      setReportError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setReportBusy(null);
    }
  };

  if (projectId === '') {
    return (
      <main className="col sp v6p-page" data-testid="v6-project-page">
        <div className="v6p-empty">没有打开项目。</div>
      </main>
    );
  }

  const issue = backlog.data.issues[0] ?? backlog.data.warnings[0];
  const issueCount = backlog.data.issues.length + backlog.data.warnings.length;

  return (
    <main className="col sp v6p-page" data-testid="v6-project-page">
      <div className="row v6p-page-head">
        <span className="t20 b6">项目</span>
        <span className="sp" />
        {tab === 'board' && issue !== undefined && (
          <button type="button" className="v6p-alert" onClick={() => openFile('.dev/backlog.md', issue.line)}>
            <StateGlyph kind="block" size={12} />
            <span className="ell">
              {issue.line === 0
                ? `${issue.reason}${issueCount > 1 ? ` · 还有 ${String(issueCount - 1)} 处` : ''}`
                : `.dev/backlog.md 第 ${String(issue.line)} 行需要修复${issueCount > 1 ? ` · 还有 ${String(issueCount - 1)} 处` : ''}`}
            </span>
            <span className="t12 f2">打开 ›</span>
          </button>
        )}
      </div>

      <div className="row v6p-tabs" role="tablist" aria-label="项目页签">
        <button type="button" role="tab" aria-selected={tab === 'board'} className={`tab${tab === 'board' ? ' on' : ''}`} onClick={() => navigateTab('board')}>
          待办 <span className="t12 f3">{backlog.loaded ? String(openBacklogCount) : ''}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'tasks'} className={`tab${tab === 'tasks' ? ' on' : ''}`} onClick={() => navigateTab('tasks')}>
          任务 <span className="t12 f3">{tasksState.loaded ? `${String(openTaskCount)}${tasksState.hasMore ? '+' : ''} 进行中 · 共 ${String(totalTaskCount)}` : ''}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'modules'} className={`tab${tab === 'modules' ? ' on' : ''}`} onClick={() => navigateTab('modules')}>
          模块 <span className="t12 f3">{projectFile.loading ? '…' : modules === null ? '' : String(modules.rows.length)}</span>
        </button>
      </div>

      {tab === 'board' && (
        <>
          {(backlog.error !== null || tasksState.error !== null || pending.error !== null || aggregate.error !== null) && (
            <div className="v6p-banner bad" role="alert">
              <StateGlyph kind="block" size={13} />
              <span className="sp">
                {[backlog.error, tasksState.error, pending.error, aggregate.error].filter((entry): entry is string => entry !== null).join('；')}
              </span>
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  void backlog.reload();
                  void tasksState.reload();
                  void pending.reload();
                  void aggregate.reload();
                }}
              >
                重试
              </button>
            </div>
          )}

          <div className="row v6p-flow">
            <span className="row v6p-stat"><b>{backlog.loaded ? String(board.ideas.length) : '…'}</b><span className="t13 f2">想法</span></span>
            <span className="row v6p-stat"><b>{backlog.loaded ? String(board.designing.length) : '…'}</b><span className="t13 f2">设计中</span></span>
            <span className="row v6p-stat"><b>{backlog.loaded ? String(board.ready.length) : '…'}</b><span className="t13 f2">就绪</span></span>
            <span className="row v6p-stat"><b className={backlog.loaded && board.implementing.length > 0 ? 'c-run' : ''}>{backlog.loaded ? String(board.implementing.length) : '…'}</b><span className="t13 f2">实施中</span></span>
            <span className="row v6p-stat"><b>{backlog.loaded ? String(doneBacklogCount) : '…'}</b><span className="t13 f2">已完成</span></span>
            {pendingCount > 0 && (
              <button type="button" className="row v6p-decide" onClick={() => onNavigate(inboxHref(projectId))}>
                <StateGlyph kind="decide" size={12} />
                <span>等你决定 {pendingCount}</span>
              </button>
            )}
            <span className="sp" />
            <label className="fld v6p-add">
              <Icon name="plus" size={14} />
              <input
                value={addTitle}
                placeholder="记一条待办，回车保存（不开工）"
                aria-label="新增待办"
                disabled={addBusy}
                onChange={(event) => setAddTitle(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void add();
                  }
                }}
              />
              {addBusy && <span className="t12 f3">保存中…</span>}
            </label>
          </div>

          {(direct.length > 0 || tasksState.loading) && (
            <div className="col v6p-direct">
              <span className="cap">直接工作 · 没有关联待办</span>
              {tasksState.loading && <span className="t12 f3">正在读取 Task…</span>}
              {direct.map((task) => {
                const pendingQuestion = pending.byTask.get(task.taskId);
                return (
                  <button
                    key={task.taskId}
                    type="button"
                    className="row card v6p-direct-row"
                    onClick={() => openSession(pendingQuestion?.sourceSessionId ?? task.chiefSessionId)}
                  >
                    <StateGlyph kind={statusView(task.status).glyph} size={13} />
                    <span className="mono t11">{task.taskId}</span>
                    <span className="sp ell">{task.goal}</span>
                    {pendingQuestion !== undefined && <span className="tag new">等你回答</span>}
                    <span className="chip">{kindLabel(task.workKind, task.type)}</span>
                    <span className="t12 f2">{taskStatusLabel(task.status)}{task.phase === undefined ? '' : ` · ${phaseLabel(task.phase)}`}</span>
                  </button>
                );
              })}
            </div>
          )}

          {backlog.loading && backlog.data.items.length === 0 && <div className="v6p-empty">正在读取待办…</div>}

          {backlog.loaded && (
            <div className="v6p-lanes">
              {([
                ['ideas', '想法', board.ideas, '无规格引用', '暂无想法'],
                ['designing', '设计中', board.designing, '', '暂无设计中的待办'],
                ['ready', '就绪', board.ready, '可以实施', '暂无就绪待办'],
                ['implementing', '实施中', board.implementing, '', '没有正在实施的待办'],
              ] as const).map(([key, label, cards, hint, empty]) => (
                <section key={key} className="col v6p-lane">
                  <div className="row">
                    <span className="b6 t13">{label}</span>
                    <span className="t12 f3">{cards.length}</span>
                    <span className="sp" />
                    {hint !== '' && <span className="t11 f3">{hint}</span>}
                  </div>
                  {cards.length === 0 && <span className="t12 f3">{empty}</span>}
                  {cards.map((card) => {
                    const work = activeWork(card.item);
                    const pendingQuestion = work === undefined ? undefined : pending.byTask.get(work.taskId);
                    const workspace = work === undefined ? null : workspaceLabelOf(work.taskId);
                    return (
                      <button
                        key={card.item.id}
                        type="button"
                        className="col card v6p-board-card"
                        onClick={() => selectItem(card.item.id)}
                      >
                        <span className="row" style={{ gap: 6 }}>
                          <span className="mono t12 f2">{card.item.id}</span>
                          <span className="sp" />
                          {workspace !== null && <span className="mono t11 f2">{workspace}</span>}
                        </span>
                        <span className="t13 b5" style={{ lineHeight: 1.45 }}>{card.item.title}</span>
                        {card.item.specRefs.length > 0 && <span className="mono t11 f2 ell">{card.item.specRefs[0]}</span>}
                        {card.item.problems.length > 0 && <span className="t11 c-bad">{card.item.problems.length} 处问题</span>}
                        <Chain steps={chainOfItem(card.item, pendingQuestion !== undefined)} pending={pendingQuestion !== undefined} />
                        {(work !== undefined || card.reworkCount > 0 || card.awaitingDesign || pendingQuestion !== undefined || (card.item.splitInto ?? []).length > 0) && (
                          <span className="row t12 f2" style={{ gap: 6, flexWrap: 'wrap' }}>
                            {work !== undefined && <span>{kindLabel(work.workKind, 'write')}</span>}
                            {card.reworkCount > 0 && <span>返工 {String(card.reworkCount)} 次</span>}
                            {(card.item.splitInto ?? []).length > 0 && <span>切片 {(card.item.splitInto ?? []).length}</span>}
                            {card.awaitingDesign && <span className="c-dec">等待设计收口</span>}
                            {pendingQuestion !== undefined && <span className="c-dec">等你回答</span>}
                            {work?.updatedAt !== undefined && <span className="mono t11">{dayTimeText(work.updatedAt)}</span>}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </section>
              ))}
            </div>
          )}

          {board.completed.length > 0 && (
            <details className="card v6p-closed">
              <summary>已结束 {board.completed.length} · 展开看来源、拆分去向和交付 Task</summary>
              <div className="col" style={{ gap: 2 }}>
                {board.completed.map((entry) => (
                  <button key={entry.id} type="button" className="row v6p-closed-row" onClick={() => selectItem(entry.id)}>
                    <StateGlyph kind={entry.state === 'done' ? 'done' : 'idle'} size={12} />
                    <span className="mono t11 f2">{entry.id}</span>
                    <span className="sp ell">{entry.title}</span>
                    {(entry.splitInto ?? []).length > 0 && <span className="tag">拆分 {(entry.splitInto ?? []).length}</span>}
                    {entry.note !== undefined && <span className="t11 f3 ell" style={{ maxWidth: 220 }}>{entry.note}</span>}
                    <span className="t12 f2">{entry.state === 'done' ? '已完成' : '已放弃'}</span>
                  </button>
                ))}
              </div>
            </details>
          )}

          {backlog.loaded && backlog.data.items.length === 0 && direct.length === 0 && (
            <div className="v6p-empty">还没有待办。记一条想法，或在对话里让主管记下来。</div>
          )}

          {backlog.data.nextCursor !== null && (
            <span className="t12 f3">待办超过 200 条，当前只显示最近更新的 200 条。</span>
          )}
          {totalResidual > 0 && (
            <button type="button" className="row card v6p-workspace-link" onClick={() => onNavigate(`/v6/workspace?project=${encodeURIComponent(projectId)}`)}>
              <StateGlyph kind="decide" size={13} />
              <span className="sp">Git 工作区有 {totalResidual} 个残留{totalWorktrees > 0 ? ` · ${String(totalWorktrees)} 个 Worktree` : ''}</span>
              <span className="t12 f2">去处理 ›</span>
            </button>
          )}
        </>
      )}

      {tab === 'tasks' && (
        <>
          {(tasksState.error !== null || taskDetail.error !== null) && (
            <div className="v6p-banner bad" role="alert">
              <StateGlyph kind="block" size={13} />
              <span className="sp">{[tasksState.error, taskDetail.error].filter((entry): entry is string => entry !== null).join('；')}</span>
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  void tasksState.reload();
                  void taskDetail.reload();
                }}
              >
                重试
              </button>
            </div>
          )}

          <div className="row v6p-task-toolbar">
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {([
                ['all', '全部', ''],
                ['implement', '实施', ''],
                ['design', '设计', ''],
                ['document', '文档', ''],
                ['read', '只读', ''],
                ['cancelled', '已取消', ''],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`chip v6p-filter${filter === key ? ' on' : ''}`}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="sp" />
            <label className="fld v6p-search">
              <Icon name="search" size={13} />
              <input
                value={query}
                placeholder="标题、编号、待办"
                aria-label="搜索 Task"
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          </div>

          <div className="row sp v6p-task-body">
            <div className="col sp v6p-task-main">
              <div className="card v6p-table-wrap">
                <table className="v6p-table">
                  <thead>
                    <tr>
                      <th className="th" />
                      <th className="th">编号</th>
                      <th className="th">目标</th>
                      <th className="th">类型</th>
                      <th className="th">阶段</th>
                      <th className="th">工作区</th>
                      <th className="th">耗时</th>
                      <th className="th">时间 / 状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {openRows.map((task) => {
                      const view = statusView(task.status);
                      const pendingQuestion = pending.byTask.get(task.taskId);
                      const selectedRow = taskIdSelected === task.taskId;
                      const duration =
                        taskWindowDuration(task, now) ??
                        (selectedRow && taskDetail.detail !== null && taskDetail.detail.task.taskId === task.taskId
                          ? detailDuration(taskDetail.detail, now)
                          : null);
                      return (
                        <tr
                          key={task.taskId}
                          className={`v6p-task-row${selectedRow ? ' on' : ''}`}
                          tabIndex={0}
                          aria-current={selectedRow ? 'true' : undefined}
                          onClick={() => selectTask(task.taskId)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              selectTask(task.taskId);
                            }
                          }}
                        >
                          <td className="td"><StateGlyph kind={view.glyph} size={13} /></td>
                          <td className="td mono" style={{ whiteSpace: 'nowrap' }}>{task.taskId}</td>
                          <td className="td b5 v6p-task-goal">
                            <span className="ell" style={{ display: 'block' }}>{task.goal}</span>
                            {(task.backlogIds ?? []).length > 0 && <span className="mono t11 f3">{task.backlogIds?.join(' · ')}</span>}
                          </td>
                          <td className="td t12 f2" style={{ whiteSpace: 'nowrap' }}>{kindLabel(task.workKind, task.type)}</td>
                          <td className="td"><Chain steps={chainFor(task.workKind, task.type, task.phase, task.requiresTest, pendingQuestion !== undefined, false)} pending={pendingQuestion !== undefined} /></td>
                          <td className="td mono t12 f2" style={{ whiteSpace: 'nowrap' }}>{workspaceLabel(task)}</td>
                          <td className="td mono t12 f2" style={{ whiteSpace: 'nowrap' }} title={duration === null ? '耗时从成员执行记录读取；选中后显示' : undefined}>
                            {duration ?? '—'}
                          </td>
                          <td className="td t12 f2" style={{ whiteSpace: 'nowrap' }}>
                            {taskStatusLabel(task.status)}
                            {!isOpenTask(task) && task.updatedAt !== undefined && ` · ${dayTimeText(task.updatedAt)}`}
                          </td>
                        </tr>
                      );
                    })}
                    {closedRows.length > 0 && (
                      <tr>
                        <td className="td v6p-group-row" colSpan={8}>已结束 · {closedRows.length}</td>
                      </tr>
                    )}
                    {closedRows.map((task) => {
                      const view = statusView(task.status);
                      const selectedRow = taskIdSelected === task.taskId;
                      const duration =
                        taskWindowDuration(task, now) ??
                        (selectedRow && taskDetail.detail !== null && taskDetail.detail.task.taskId === task.taskId
                          ? detailDuration(taskDetail.detail, now)
                          : null);
                      return (
                        <tr
                          key={task.taskId}
                          className={`v6p-task-row${selectedRow ? ' on' : ''}`}
                          tabIndex={0}
                          onClick={() => selectTask(task.taskId)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              selectTask(task.taskId);
                            }
                          }}
                        >
                          <td className="td"><StateGlyph kind={view.glyph} size={13} /></td>
                          <td className="td mono" style={{ whiteSpace: 'nowrap' }}>{task.taskId}</td>
                          <td className="td b5 v6p-task-goal">
                            <span className="ell" style={{ display: 'block' }}>{task.goal}</span>
                            {(task.backlogIds ?? []).length > 0 && <span className="mono t11 f3">{task.backlogIds?.join(' · ')}</span>}
                          </td>
                          <td className="td t12 f2" style={{ whiteSpace: 'nowrap' }}>{kindLabel(task.workKind, task.type)}</td>
                          <td className="td"><Chain steps={chainFor(task.workKind, task.type, task.phase, task.requiresTest, false, task.status === 'completed')} pending={false} /></td>
                          <td className="td mono t12 f2" style={{ whiteSpace: 'nowrap' }}>{workspaceLabel(task)}</td>
                          <td className="td mono t12 f2" style={{ whiteSpace: 'nowrap' }}>{duration ?? '—'}</td>
                          <td className="td t12 f2" style={{ whiteSpace: 'nowrap' }}>{taskStatusLabel(task.status)} · {dayTimeText(task.updatedAt)}</td>
                        </tr>
                      );
                    })}
                    {filteredTasks.length === 0 && (
                      <tr>
                        <td className="td t13 f3" colSpan={8}>{tasksState.loading ? '正在读取 Task…' : '没有匹配的 Task。'}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                {tasksState.hasMore && (
                  <button type="button" className="btn sm" onClick={() => void tasksState.loadMore()}>加载更早 Task</button>
                )}
                <span className="t12 f3">耗时按 Task 创建到结束；进行中按当前时间。成员耗时在详情里。</span>
              </div>
            </div>

            {taskIdSelected !== null && (
              <aside className="card col v6p-task-detail" data-testid="v6-task-detail">
                {taskDetail.loading && taskDetail.detail === null && <span className="t13 f3">正在读取 Task…</span>}
                {!taskDetail.loading && taskDetail.detail === null && taskDetail.error === null && (
                  <span className="t13 f3">没有读取到 Task {taskIdSelected}。</span>
                )}
                {taskDetail.detail !== null && (() => {
                  const detail = taskDetail.detail;
                  const task = detail.task;
                  const view = statusView(task.status);
                  const plan = detail.plan;
                  const acceptance = acceptanceProgress(plan?.markdown ?? null);
                  const review = [...detail.results].reverse().find((result) => result.kind === 'review');
                  const test = [...detail.results].reverse().find((result) => result.kind === 'test');
                  const settlement = [...detail.results].reverse().find((result) => result.kind === 'settlement');
                  const memberDuration = detailDuration(detail, now);
                  const reviewTone: GlyphKind =
                    review === undefined ? 'plan' : review.verdict === 'passed' ? 'done' : review.verdict === 'failed' || review.verdict === 'blocked' ? 'block' : 'wait';
                  const reviewText =
                    review === undefined ? '未开始' : review.verdict === 'passed' ? '通过' : review.verdict === 'blocked' ? '阻塞' : review.verdict === 'failed' ? '未通过' : '待核实';
                  const testTone: GlyphKind =
                    task.requiresTest === false || test === undefined ? 'plan' : test.verdict === 'passed' ? 'done' : test.verdict === 'failed' || test.verdict === 'blocked' ? 'block' : 'wait';
                  const testText =
                    task.requiresTest === false ? '不适用' : test === undefined ? '未开始' : test.verdict === 'passed' ? '通过' : test.verdict === 'blocked' ? '阻塞' : test.verdict === 'failed' ? '未通过' : '待核实';
                  return (
                    <>
                      <div className="row">
                        <span className="mono b6">{task.taskId}</span>
                        <span className={`st ${view.cls}`}><StateGlyph kind={view.glyph} size={12} />{taskStatusLabel(task.status)}</span>
                        <span className="sp" />
                        <span className="t12 f2">{dayTimeText(task.updatedAt)}</span>
                      </div>
                      <span className="b6" style={{ fontSize: 15 }}>{task.goal}</span>
                      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <span className="chip">{kindLabel(task.workKind, task.type)}</span>
                        {task.verificationProfile !== null && task.verificationProfile !== undefined && (
                          <span className="chip">验证档 <span className="mono t11">{task.verificationProfile}</span></span>
                        )}
                        {(task.backlogIds ?? []).length === 0 && <span className="chip">无关联待办</span>}
                        {(task.backlogIds ?? []).map((id) => <span key={id} className="chip mono">{id}</span>)}
                        {memberDuration !== null && <span className="chip mono">耗时 {memberDuration}</span>}
                      </div>

                      <div className="row t13" style={{ gap: 6 }}>
                        <StateGlyph kind={plan === null ? 'plan' : plan.current ? 'done' : 'block'} size={13} />
                        <span className="sp">
                          {plan === null ? '没有 Plan 文件' : plan.current ? 'Plan 当前' : 'Plan 已变化'}
                          {acceptance !== null ? ` · 验收清单 ${String(acceptance.done)} / ${String(acceptance.total)} 已勾选` : ''}
                        </span>
                      </div>
                      {detail.scopeCheck !== null && (
                        <div className="row t13" style={{ gap: 6 }}>
                          <StateGlyph kind={detail.scopeCheck.outOfScope.length === 0 ? 'done' : 'block'} size={13} />
                          <span className="sp">
                            范围检查：声明 {detail.scopeCheck.declared === null ? 0 : detail.scopeCheck.declared.length} 个路径，越界 {detail.scopeCheck.outOfScope.length}
                          </span>
                        </div>
                      )}
                      <div className="row t13" style={{ gap: 6 }}>
                        <StateGlyph kind={reviewTone} size={13} />
                        <span className="sp">审核 {reviewText}</span>
                      </div>
                      <div className="row t13" style={{ gap: 6 }}>
                        <StateGlyph
                          kind={testTone}
                          size={13}
                        />
                        <span className="sp">测试 {testText}</span>
                      </div>
                      <div className="row t13" style={{ gap: 6 }}>
                        <StateGlyph kind={task.workspaceState === 'merged' ? 'done' : task.workspaceState === 'removed' || task.workspaceState === 'branch_kept' ? 'idle' : 'plan'} size={13} />
                        <span className="sp">合入 · {workspaceLabel(task)}</span>
                      </div>
                      {task.blockReason !== null && (
                        <div className="v6p-banner dec">
                          <StateGlyph kind="block" size={13} />
                          <span className="sp">{task.blockReason}</span>
                        </div>
                      )}

                      <div className="hr" />
                      <div className="row">
                        <span className="cap">报告</span>
                        <span className="sp" />
                        <span className="t12 f3">{detail.results.length} 份</span>
                      </div>
                      {reportError !== null && (
                        <div className="v6p-banner bad">
                          <StateGlyph kind="block" size={12} />
                          <span className="sp">{reportError}</span>
                        </div>
                      )}
                      {detail.results.length === 0 && <span className="t13 f3">还没有报告。</span>}
                      {detail.results.map((result) => (
                        <button
                          key={result.resultId}
                          type="button"
                          className="row v6p-report-row"
                          disabled={reportBusy !== null}
                          onClick={() => void loadReport(result.resultId)}
                        >
                          <StateGlyph kind={result.verdict === 'passed' ? 'done' : result.verdict === 'failed' || result.verdict === 'blocked' ? 'block' : 'idle'} size={12} />
                          <Icon name="file" size={12} />
                          <span className="sp ell t13">{RESULT_KIND[result.kind] ?? result.kind}{result.summary === null ? '' : ` · ${result.summary}`}</span>
                          {reportBusy === result.resultId && <span className="t12 f3">读取中…</span>}
                        </button>
                      ))}
                      {report !== null && (
                        <div className="card col v6p-report" style={{ gap: 6 }}>
                          <div className="row">
                            <span className="mono t11 f2 ell">{report.relativePath ?? report.path}</span>
                            <span className="sp" />
                            <button type="button" className="btn gh ic sm" aria-label="关闭报告" onClick={() => setReport(null)}>
                              <Icon name="close" size={12} />
                            </button>
                          </div>
                          {report.truncated && <span className="t12 c-dec">报告被截断，完整内容请到文件里查看。</span>}
                          <div className="v6p-report-body"><Markdown text={report.text} onLink={openReportLink} /></div>
                          {report.relativePath !== null && (
                            <button type="button" className="btn sm" onClick={() => openFile(report.relativePath as string)}>在文件里看报告</button>
                          )}
                        </div>
                      )}

                      <div className="hr" />
                      <span className="cap">结算回写</span>
                      {settlement === undefined ? (
                        <span className="t13 f3">暂无结算报告。</span>
                      ) : (
                        <span className="t13 f2">{settlement.summary ?? '结算报告已生成，正文在报告里。'}</span>
                      )}
                      {task.summary !== null && <span className="t13 f2">结果：{task.summary}</span>}
                      {task.nextStep !== null && <span className="t13 f2">下一步：{task.nextStep}</span>}
                      {task.completionResultId !== null && <span className="mono t11 f3">完成结果 {task.completionResultId}</span>}

                      <span className="sp" />
                      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                        <button type="button" className="btn sm" onClick={() => openSession(task.chiefSessionId)}>打开会话</button>
                        {report !== null && report.relativePath !== null && (
                          <button type="button" className="btn sm" onClick={() => openFile(report.relativePath as string)}>在文件里看报告</button>
                        )}
                      </div>
                    </>
                  );
                })()}
              </aside>
            )}
          </div>
        </>
      )}

      {tab === 'modules' && (
        <>
          {(projectFile.error !== null) && (
            <div className="v6p-banner bad" role="alert">
              <StateGlyph kind="block" size={13} />
              <span className="sp">{projectFile.error}</span>
              <button type="button" className="btn sm" onClick={() => void projectFile.reload()}>重试</button>
            </div>
          )}
          <div className="row">
            <span className="b6">模块</span>
            <span className="sp" />
            <button type="button" className="v6p-file-link mono t12" onClick={() => openFile('.dev/PROJECT.md')}>.dev/PROJECT.md</button>
          </div>
          {projectFile.loading && <div className="v6p-empty">正在读取 .dev/PROJECT.md…</div>}
          {!projectFile.loading && modules === null && (
            <div className="v6p-empty">
              {projectFile.error !== null ? '模块表读取失败。' : '「模块」章节还没有 Markdown 表格。'}
            </div>
          )}
          {!projectFile.loading && modules !== null && (
            <div className="card v6p-table-wrap">
              <table className="v6p-table v6p-modules-table">
                <thead>
                  <tr>
                    {modules.headers.map((cell, index) => <th key={`h-${String(index)}`} className="th">{cell}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {modules.rows.map((row, index) => (
                    <tr key={`r-${String(index)}`}>
                      {row.cells.map((cell, cellIndex) => {
                        const path = cellPath(cell);
                        return (
                          <td key={`c-${String(cellIndex)}`} className="td">
                            {path === undefined ? cell : (
                              <button type="button" className="v6p-file-link mono t12" onClick={() => openFile(path)}>
                                {cell.replace(/^`|`$/g, '')}
                              </button>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {tab === 'board' && item !== undefined && (
        <BacklogDrawer
          item={item}
          workspaceLabelOf={workspaceLabelOf}
          onClose={() => selectItem(null)}
          onSave={backlog.update}
          onCloseItem={backlog.close}
          onReopen={backlog.reopen}
          onHandOff={handOff}
          onOpenRef={openFile}
          onOpenTask={(sessionId) => openSession(sessionId)}
          onOpenItem={(id) => selectItem(id)}
        />
      )}
    </main>
  );
}

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import type { JSX } from 'react';
import { Api, RpcError, methods } from '../api';
import { writeStored } from '../storage';
import {
  Empty,
  ErrorNote,
  Icon,
  Loading,
  PhaseChip,
  StateChip,
  StateGlyph,
  dateLabel,
  phaseName,
  timeLabel,
  workKindName,
} from '../ui';
import type { StateChipKind, StateGlyphKind } from '../ui';
import type { BacklogView, ProjectRow, ReportDetail, StateKind, TaskDetail, TaskSummary } from '../types';

export type ProjectTab = 'board' | 'tasks' | 'modules';

type BoardColumn = 'idea' | 'designing' | 'ready' | 'doing';
type FilterKey = 'all' | 'implement' | 'design' | 'document' | 'read' | 'cancelled';

const TERMINAL_STATUSES: Record<string, true> = { completed: true, cancelled: true };
const EARLY_PHASES: Record<string, true> = { clarify: true, analyze: true, design: true };
const BOARD_COLUMNS: { key: BoardColumn; title: string; hint: string }[] = [
  { key: 'idea', title: '想法', hint: '无规格引用' },
  { key: 'designing', title: '设计中', hint: '' },
  { key: 'ready', title: '就绪', hint: '可以实施' },
  { key: 'doing', title: '实施中', hint: '' },
];
const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'implement', label: '实施' },
  { key: 'design', label: '设计' },
  { key: 'document', label: '文档' },
  { key: 'read', label: '只读' },
  { key: 'cancelled', label: '已取消' },
];

export function ProjectPage({
  api,
  project,
  tab,
  onChanged,
  navigate,
  refreshKey = 0,
}: {
  api: Api;
  project: ProjectRow;
  tab: ProjectTab;
  onChanged: () => void;
  navigate: (path: string) => void;
  refreshKey?: number;
}): JSX.Element {
  const projectId = project.projectId;
  const [items, setItems] = useState<BacklogView[] | null>(null);
  const [tasks, setTasks] = useState<TaskSummary[] | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<void> => {
    try {
      const [backlog, taskRows] = await Promise.all([loadBacklog(api, projectId), loadAllTasks(api, projectId)]);
      setItems(backlog.items);
      setProblems(backlog.problems);
      setTasks(taskRows);
      setError(null);
    } catch (loadError) {
      setError(errorText(loadError));
    }
  }, [api, projectId]);

  useEffect(() => {
    setItems(null);
    setTasks(null);
    setProblems([]);
    setError(null);
  }, [projectId]);

  useEffect(() => {
    void reload();
  }, [reload, refreshKey]);

  const openTask = useCallback(
    (taskId: string) => navigate(`/v6/project?tab=tasks&taskId=${encodeURIComponent(taskId)}`),
    [navigate],
  );
  const openSession = useCallback(
    (sessionId: string) => {
      writeStored(`v6.session.${projectId}`, sessionId);
      navigate('/v6');
    },
    [navigate, projectId],
  );

  if (items === null || tasks === null) {
    return (
      <div className="page" data-testid="v6-project-page">
        {error !== null ? (
          <div className="col" style={{ gap: 10, alignItems: 'flex-start' }}>
            <ErrorNote>{error}</ErrorNote>
            <button type="button" className="btn" onClick={() => void reload()}>重试</button>
          </div>
        ) : (
          <Loading label="读取项目数据…" />
        )}
      </div>
    );
  }

  const grouped: Record<BoardColumn, BacklogView[]> = { idea: [], designing: [], ready: [], doing: [] };
  let doneCount = 0;
  let droppedCount = 0;
  const done: BacklogView[] = [];
  const dropped: BacklogView[] = [];
  for (const item of items) {
    if (item.state === 'open') grouped[backlogColumn(item)].push(item);
    else if (item.state === 'done') {
      done.push(item);
      doneCount += 1;
    } else {
      dropped.push(item);
      droppedCount += 1;
    }
  }
  const runningCount = tasks.filter((task) => !(task.status in TERMINAL_STATUSES)).length;
  const taskById = new Map(tasks.map((task) => [task.taskId, task]));
  const problemChips = [...problems, ...(project.problem === null || project.problem === undefined ? [] : [project.problem])].slice(0, 2);
  const queryTaskId = new URLSearchParams(window.location.search).get('taskId');

  return (
    <div className="page" data-testid="v6-project-page">
      <div className="row">
        <span className="t20 b6">项目</span>
        <span className="sp" />
        {problemChips.map((text) => (
          <span
            key={text}
            className="row t12"
            style={{ gap: 6, padding: '4px 10px', borderRadius: 6, background: 'var(--badbg)', color: 'var(--bad)' }}
          >
            <StateGlyph kind="block" size={12} />
            <span className="ell">{text}</span>
          </span>
        ))}
      </div>

      <div className="row" style={{ gap: 22, borderBottom: '1px solid var(--ln)' }}>
        <TabButton label="待办" count={String(items.length - doneCount - droppedCount)} on={tab === 'board'} onClick={() => navigate('/v6/project?tab=board')} />
        <TabButton label="任务" count={`${runningCount} 进行中 · ${tasks.length}`} on={tab === 'tasks'} onClick={() => navigate('/v6/project?tab=tasks')} />
        <TabButton label="模块" count="" on={tab === 'modules'} onClick={() => navigate('/v6/project?tab=modules')} />
      </div>

      {error !== null && <ErrorNote>{error}</ErrorNote>}

      {tab === 'board' && (
        <BoardTab
          api={api}
          projectId={projectId}
          grouped={grouped}
          done={done}
          dropped={dropped}
          doneCount={doneCount}
          droppedCount={droppedCount}
          tasks={tasks}
          taskById={taskById}
          onChanged={onChanged}
          reload={reload}
          openTask={openTask}
          openSession={openSession}
        />
      )}
      {tab === 'tasks' && (
        <TasksTab
          api={api}
          projectId={projectId}
          tasks={tasks}
          initialTaskId={queryTaskId}
          refreshKey={refreshKey}
          navigate={navigate}
          openSession={openSession}
        />
      )}
      {tab === 'modules' && (
        <Empty title="模块" detail="模块页签沿用现有模块区内容，这一版还没有独立的模块接口。模块信息以规格文档为准。" />
      )}
    </div>
  );
}

function TabButton({ label, count, on, onClick }: { label: string; count: string; on: boolean; onClick: () => void }): JSX.Element {
  return (
    <button type="button" className={`tab${on ? ' on' : ''}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={onClick}>
      {label}
      {count !== '' && <span className="t12 f3">{count}</span>}
    </button>
  );
}

/* ---------------------------------- 待办看板 ---------------------------------- */

function BoardTab({
  api,
  projectId,
  grouped,
  done,
  dropped,
  doneCount,
  droppedCount,
  tasks,
  taskById,
  onChanged,
  reload,
  openTask,
  openSession,
}: {
  api: Api;
  projectId: string;
  grouped: Record<BoardColumn, BacklogView[]>;
  done: BacklogView[];
  dropped: BacklogView[];
  doneCount: number;
  droppedCount: number;
  tasks: TaskSummary[];
  taskById: Map<string, TaskSummary>;
  onChanged: () => void;
  reload: () => Promise<void>;
  openTask: (taskId: string) => void;
  openSession: (sessionId: string) => void;
}): JSX.Element {
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneOpen, setDoneOpen] = useState(false);
  const [drawerId, setDrawerId] = useState<string | null>(null);

  const direct = useMemo(() => {
    const rows = tasks.filter((task) => task.backlogIds.length === 0);
    rows.sort((left, right) => {
      const leftOpen = left.status in TERMINAL_STATUSES ? 1 : 0;
      const rightOpen = right.status in TERMINAL_STATUSES ? 1 : 0;
      return leftOpen - rightOpen || right.updatedAt.localeCompare(left.updatedAt);
    });
    return rows;
  }, [tasks]);
  const directShown = direct.slice(0, 4);

  const add = async (): Promise<void> => {
    const title = draft.trim();
    if (title === '' || adding) return;
    setAdding(true);
    try {
      await methods.backlogAdd(api, { projectId, title });
      setDraft('');
      setError(null);
      onChanged();
      await reload();
    } catch (addError) {
      setError(errorText(addError));
    } finally {
      setAdding(false);
    }
  };

  return (
    <>
      <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
        <CountStat value={grouped.idea.length} label="想法" />
        <CountStat value={grouped.designing.length} label="设计中" />
        <CountStat value={grouped.ready.length} label="就绪" />
        <CountStat value={grouped.doing.length} label="实施中" tone="run" />
        <CountStat value={doneCount} label="已完成" />
        <span className="sp" />
        <div className="fld" style={{ width: 380, maxWidth: '100%' }}>
          <span className="f3"><Icon name="plus" /></span>
          <input
            data-testid="v6-backlog-add"
            value={draft}
            placeholder="记一条待办，回车保存（不开工）"
            disabled={adding}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void add();
              }
            }}
            style={{ border: 0, flex: 1, minWidth: 0, background: 'transparent' }}
          />
        </div>
      </div>

      <div className="col" style={{ gap: 6 }}>
        <span className="cap">直接工作 · 没有关联待办{direct.length > directShown.length ? ` · 还有 ${direct.length - directShown.length} 条` : ''}</span>
        {directShown.map((task) => (
          <button
            key={task.taskId}
            type="button"
            className="row card t13"
            style={{ padding: '9px 12px', textAlign: 'left', width: '100%' }}
            onClick={() => openTask(task.taskId)}
          >
            <StateGlyph kind={statusKind(task.status)} size={13} />
            <span className="mono t11">{task.taskId}</span>
            <span className="sp ell">{task.goal}</span>
            <span className="chip">{task.type === 'read' ? '只读' : workKindName(task.workKind)}</span>
            <span className="t12 f2 ell" style={{ maxWidth: 180 }}>
              {statusInfo(task.status).label}
              {task.status === 'completed' ? ' · 报告在任务页' : ''}
            </span>
          </button>
        ))}
        {directShown.length === 0 && <span className="t12 f3" style={{ padding: '2px 4px' }}>还没有直接工作的 Task</span>}
      </div>

      <div className="board-row">
        {BOARD_COLUMNS.map((column) => {
          const columnItems = grouped[column.key];
          return (
            <section key={column.key} className="col sp" style={{ gap: 8, minWidth: 0 }}>
              <div className="row">
                <span className="b6 t13">{column.title}</span>
                <span className="t12 f3">{columnItems.length}</span>
                <span className="sp" />
                {column.hint !== '' && <span className="t11 f3">{column.hint}</span>}
              </div>
              {columnItems.slice(0, 5).map((item) => (
                <BacklogCard key={item.id} item={item} taskById={taskById} onOpen={() => setDrawerId(item.id)} />
              ))}
              {columnItems.length > 5 && <span className="t12 f3" style={{ padding: '2px 4px' }}>还有 {columnItems.length - 5} 条</span>}
              {columnItems.length === 0 && <span className="t12 f3" style={{ padding: '2px 4px' }}>—</span>}
            </section>
          );
        })}
      </div>

      <button
        type="button"
        className="row t13 f2"
        style={{ gap: 6, alignSelf: 'flex-start', border: 0, background: 'transparent' }}
        aria-expanded={doneOpen}
        onClick={() => setDoneOpen((value) => !value)}
      >
        <Icon name={doneOpen ? 'chevron' : 'right'} />
        已完成 {doneCount}
        {droppedCount > 0 ? ` · 已放弃 ${droppedCount}` : ''} · {doneOpen ? '收起' : '展开看来源、拆分去向和交付 Task'}
      </button>
      {doneOpen && (
        <div className="col" style={{ gap: 8 }}>
          {[...done, ...dropped].map((item) => (
            <ClosedCard key={item.id} item={item} taskById={taskById} onOpen={() => setDrawerId(item.id)} onOpenItem={setDrawerId} onOpenTask={openTask} />
          ))}
          {done.length + dropped.length === 0 && <span className="t12 f3">没有已完成的待办</span>}
        </div>
      )}

      {error !== null && <ErrorNote>{error}</ErrorNote>}

      {drawerId !== null && (
        <BacklogDrawer
          api={api}
          projectId={projectId}
          id={drawerId}
          tasks={tasks}
          onChanged={onChanged}
          reload={reload}
          onClose={() => setDrawerId(null)}
          onOpenItem={setDrawerId}
          onOpenTask={openTask}
          onOpenSession={openSession}
        />
      )}
    </>
  );
}

function CountStat({ value, label, tone }: { value: number; label: string; tone?: 'run' }): JSX.Element {
  return (
    <span className="row" style={{ gap: 6 }}>
      <span className={`b6 t16${tone === 'run' ? ' c-run' : ''}`}>{value}</span>
      <span className="t13 f2">{label}</span>
    </span>
  );
}

function BacklogCard({
  item,
  taskById,
  onOpen,
}: {
  item: BacklogView;
  taskById: Map<string, TaskSummary>;
  onOpen: () => void;
}): JSX.Element {
  const openTask = item.openTasks[0];
  const full = openTask === undefined ? undefined : taskById.get(openTask.taskId);
  return (
    <button type="button" className="col card" style={{ padding: '10px 12px', gap: 6, textAlign: 'left', width: '100%' }} onClick={onOpen}>
      <div className="row">
        <span className="mono t12 f2">{item.id}</span>
        <span className="sp" />
        {full !== undefined && <span className="mono t11 f2 ell">{workspaceLabel(full)}</span>}
      </div>
      <span className="t13 b5" style={{ lineHeight: 1.45 }}>{item.title}</span>
      {openTask !== undefined ? (
        <>
          <PhaseFlow workKind={openTask.workKind} requiresTest={openTask.requiresTest} phase={openTask.phase} status={openTask.status} />
          {openTask.workKind !== 'design' && (
            <span className="t12 f2 ell">
              {openTask.taskId}
              {openTask.reworkCount > 0 ? ` · 返工 ${openTask.reworkCount} 次` : ''} · {timeLabel(openTask.updatedAt)}
            </span>
          )}
        </>
      ) : item.ready && item.specRefs.length > 0 ? (
        <span className="mono t11 f2 ell">{item.specRefs[0]}</span>
      ) : null}
    </button>
  );
}

function ClosedCard({
  item,
  taskById,
  onOpen,
  onOpenItem,
  onOpenTask,
}: {
  item: BacklogView;
  taskById: Map<string, TaskSummary>;
  onOpen: () => void;
  onOpenItem: (id: string) => void;
  onOpenTask: (taskId: string) => void;
}): JSX.Element {
  return (
    <div className="col card" style={{ padding: '10px 12px', gap: 6 }}>
      <div className="row">
        <span className="mono t12 f2">{item.id}</span>
        <StateChip kind={item.state === 'dropped' ? 'block' : 'done'} label={item.state === 'dropped' ? '已放弃' : '已完成'} small />
        <span className="sp" />
        <span className="t12 f3">{dateLabel(item.closedAt ?? item.updatedAt)}</span>
      </div>
      <button type="button" className="t13 b5" style={{ border: 0, background: 'transparent', padding: 0, textAlign: 'left', alignSelf: 'flex-start' }} onClick={onOpen}>
        {item.title}
      </button>
      {(item.note ?? '') !== '' && <span className="t12 f2">{item.note}</span>}
      <div className="row t12 f3" style={{ gap: 10, flexWrap: 'wrap' }}>
        {item.source !== '' && <span>来源 {item.source}</span>}
        {item.splitInto.map((id) => (
          <button key={id} type="button" className="chip" onClick={() => onOpenItem(id)}>拆分 {id}</button>
        ))}
      </div>
      {item.relatedTasks.length > 0 && (
        <div className="col" style={{ gap: 4 }}>
          {item.relatedTasks.slice(0, 3).map((task) => (
            <TaskLink key={task.taskId} task={task} taskById={taskById} onClick={() => onOpenTask(task.taskId)} />
          ))}
        </div>
      )}
    </div>
  );
}

function TaskLink({ task, taskById, onClick }: { task: TaskSummary; taskById: Map<string, TaskSummary>; onClick: () => void }): JSX.Element {
  const full = taskById.get(task.taskId);
  const branch = full === undefined ? null : workspaceLabel(full);
  return (
    <button type="button" className="row" style={{ gap: 6, border: 0, background: 'transparent', padding: 0, textAlign: 'left', alignSelf: 'flex-start', maxWidth: '100%' }} onClick={onClick}>
      <StateGlyph kind={statusKind(task.status)} size={12} />
      <span className="mono t11">{task.taskId}</span>
      <span className="t12 f2 ell">{workKindName(task.workKind)} · {phaseName(task.phase)}{task.reworkCount > 0 ? ` · 返工 ${task.reworkCount} 次` : ''}</span>
      {branch !== null && <span className="mono t11 f3 ell">{branch}</span>}
    </button>
  );
}

/* ---------------------------------- 待办抽屉 ---------------------------------- */

interface ConflictState {
  digest: string;
  updatedAt: string | null;
}

function BacklogDrawer({
  api,
  projectId,
  id,
  tasks,
  onChanged,
  reload,
  onClose,
  onOpenItem,
  onOpenTask,
  onOpenSession,
}: {
  api: Api;
  projectId: string;
  id: string;
  tasks: TaskSummary[];
  onChanged: () => void;
  reload: () => Promise<void>;
  onClose: () => void;
  onOpenItem: (id: string) => void;
  onOpenTask: (taskId: string) => void;
  onOpenSession: (sessionId: string) => void;
}): JSX.Element {
  const [item, setItem] = useState<BacklogView | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [mode, setMode] = useState<'idle' | 'close-done' | 'close-dropped' | 'reopen'>('idle');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [retry, setRetry] = useState<(() => Promise<void>) | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    try {
      const view = await methods.backlogGet(api, { projectId, id });
      setItem(view);
      setDraft(view.body);
      setConflict(null);
      setRetry(null);
      setError(null);
    } catch (loadError) {
      setError(errorText(loadError));
    }
  }, [api, id, projectId]);

  useEffect(() => {
    setItem(null);
    setDraft(null);
    setMode('idle');
    setNote('');
    setConflict(null);
    setRetry(null);
    setError(null);
    void load();
  }, [load]);

  useEffect(() => {
    const key = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const applySaved = (saved: BacklogView): void => {
    setItem(saved);
    setDraft(saved.body);
    setMode('idle');
    setNote('');
    setConflict(null);
    setRetry(null);
    setError(null);
    onChanged();
    void reload();
  };

  /** The interface file changed under us: keep the draft, surface the fresh digest for a retry. */
  const failWithConflict = (failure: unknown, action: (digest: string) => Promise<void>): boolean => {
    if (!(failure instanceof RpcError) || failure.code !== 'VERSION_CONFLICT') return false;
    const current = (failure.details as { current?: { digest?: unknown; updatedAt?: unknown } } | null)?.current;
    const digest = typeof current?.digest === 'string' ? current.digest : '';
    setConflict({ digest, updatedAt: typeof current?.updatedAt === 'string' ? current.updatedAt : null });
    setRetry(() => () => action(digest));
    return true;
  };

  const save = async (digestOverride?: string): Promise<void> => {
    if (item === null || draft === null || busy) return;
    setBusy(true);
    try {
      const saved = await methods.backlogUpdate(api, { projectId, id, expectedDigest: digestOverride ?? item.digest, body: draft });
      applySaved(saved.item);
    } catch (saveError) {
      if (!failWithConflict(saveError, (digest) => save(digest))) setError(errorText(saveError));
    } finally {
      setBusy(false);
    }
  };

  const submitClose = async (state: 'done' | 'dropped', digestOverride?: string): Promise<void> => {
    if (item === null || busy) return;
    setBusy(true);
    try {
      const closed = await methods.backlogClose(api, { projectId, id, state, note: note.trim(), expectedDigest: digestOverride ?? item.digest });
      applySaved(closed.item);
    } catch (closeError) {
      if (!failWithConflict(closeError, (digest) => submitClose(state, digest))) setError(errorText(closeError));
    } finally {
      setBusy(false);
    }
  };

  const submitReopen = async (digestOverride?: string): Promise<void> => {
    if (item === null || busy) return;
    setBusy(true);
    try {
      const reopened = await methods.backlogReopen(api, { projectId, id, expectedDigest: digestOverride ?? item.digest, note: note.trim() });
      applySaved(reopened.item);
    } catch (reopenError) {
      if (!failWithConflict(reopenError, (digest) => submitReopen(digest))) setError(errorText(reopenError));
    } finally {
      setBusy(false);
    }
  };

  const taskById = useMemo(() => new Map(tasks.map((task) => [task.taskId, task])), [tasks]);
  const chiefSessionId = (item?.openTasks ?? []).map((task) => task.chiefSessionId).find((value) => value !== null) ?? null;
  const workspace = useMemo(() => {
    if (item === null) return null;
    for (const task of item.relatedTasks) {
      const full = taskById.get(task.taskId);
      if (full !== undefined) return workspaceLabel(full);
    }
    return null;
  }, [item, taskById]);

  const chip = item === null ? null : backlogChip(item);
  const confirmTitle = mode === 'close-done' ? '标记为已完成' : mode === 'close-dropped' ? '放弃这条待办' : '重新打开待办';
  const confirmHint = mode === 'close-done' ? '写一句完成说明，会记进待办文件。' : mode === 'close-dropped' ? '写一句放弃原因，会记进待办文件。' : '写一句重开原因，会记进待办文件。';
  const confirmPlaceholder = mode === 'close-dropped' ? '放弃原因（必填）' : mode === 'reopen' ? '重开原因（必填）' : '完成说明（必填）';

  return (
    <>
      <div className="shade" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label="待办详情">
        <header className="hd" style={{ padding: '0 18px' }}>
          <span className="mono b6">{id}</span>
          {chip !== null && <StateChip kind={chip.kind} label={chip.label} small />}
          <span className="sp" />
          <button type="button" className="btn gh ic sm" onClick={onClose} aria-label="关闭"><Icon name="close" /></button>
        </header>
        {item === null || draft === null ? (
          <div className="col" style={{ padding: 20, gap: 10, alignItems: 'flex-start' }}>
            {error !== null ? <ErrorNote>{error}</ErrorNote> : <Loading />}
          </div>
        ) : (
          <div className="col sp" style={{ padding: '18px 20px', gap: 16, overflow: 'auto', minHeight: 0 }}>
            <span className="t20 b6">{item.title}</span>

            {conflict !== null && (
              <div className="col card" style={{ padding: '10px 12px', gap: 8, borderColor: 'var(--dec)' }}>
                <div className="row">
                  <StateGlyph kind="decide" size={13} />
                  <span className="t13 b6 c-dec">待办已被他人修改</span>
                </div>
                <span className="t12 f2">
                  待办文件里的这条在{conflict.updatedAt === null ? '刚才' : dateLabel(conflict.updatedAt)}被改过。你的草稿还保留着：可以覆盖对方版本，或读取最新内容。
                </span>
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="btn sm" disabled={busy || conflict.digest === '' || retry === null} onClick={() => void retry?.()}>
                    以我的草稿为准
                  </button>
                  <button type="button" className="btn gh sm" disabled={busy} onClick={() => void load()}>读取最新版本</button>
                </div>
              </div>
            )}

            <div className="col" style={{ gap: 6 }}>
              <label className="cap" htmlFor={`backlog-body-${id}`}>正文 · 可直接编辑</label>
              <textarea
                id={`backlog-body-${id}`}
                className="fld"
                style={{ background: 'var(--bg)', minHeight: 140 }}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
              <span className="t12 f3">写回 .dev/backlog.md；文件被别人改过时保留你的草稿并显示冲突。</span>
            </div>

            <div className="row t13" style={{ alignItems: 'flex-start', gap: 12 }}>
              <span className="f2" style={{ width: 72, flex: 'none' }}>规格</span>
              <span className="sp col" style={{ gap: 2 }}>
                {item.specRefs.length === 0 && <span className="f3">没有规格引用</span>}
                {item.specRefs.map((ref) => (
                  <span key={ref} className="mono t12">{ref}</span>
                ))}
              </span>
            </div>

            <div className="row t13" style={{ alignItems: 'flex-start', gap: 12 }}>
              <span className="f2" style={{ width: 72, flex: 'none' }}>来源</span>
              <span className="sp">{item.source === '' ? '—' : item.source}{item.createdBy !== null && item.createdBy !== undefined && item.createdBy !== '' ? ` · ${item.createdBy}` : ''} · {dateLabel(item.createdAt)}</span>
            </div>

            <div className="row t13" style={{ alignItems: 'flex-start', gap: 12 }}>
              <span className="f2" style={{ width: 72, flex: 'none' }}>交付 Task</span>
              <span className="sp col" style={{ gap: 4 }}>
                {item.relatedTasks.length === 0 && <span className="f3">还没有 Task</span>}
                {item.relatedTasks.slice(0, 5).map((task) => (
                  <TaskLink key={task.taskId} task={task} taskById={taskById} onClick={() => onOpenTask(task.taskId)} />
                ))}
              </span>
            </div>

            <div className="row t13" style={{ alignItems: 'flex-start', gap: 12 }}>
              <span className="f2" style={{ width: 72, flex: 'none' }}>工作区</span>
              <span className="sp mono t12">{workspace ?? '—'}</span>
            </div>

            <div className="hr" />
            <span className="cap">操作</span>

            {item.state === 'open' ? (
              <>
                {mode === 'idle' ? (
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="btn pri" disabled={busy || draft === item.body} onClick={() => void save()}>保存修改</button>
                    <button type="button" className="btn" disabled={busy} onClick={() => { setMode('close-done'); setNote(''); }}>完成…</button>
                    <button type="button" className="btn gh" disabled={busy} onClick={() => { setMode('close-dropped'); setNote(''); }}>放弃…</button>
                    {chiefSessionId !== null && <button type="button" className="btn gh" onClick={() => onOpenSession(chiefSessionId)}>去主管会话</button>}
                  </div>
                ) : (
                  <div className="col card" style={{ padding: '10px 12px', gap: 8 }}>
                    <span className="t13 b6">{confirmTitle}</span>
                    <span className="t12 f2">{confirmHint}</span>
                    <textarea
                      className="fld"
                      style={{ background: 'var(--bg)', minHeight: 60 }}
                      value={note}
                      placeholder={confirmPlaceholder}
                      onChange={(event) => setNote(event.target.value)}
                    />
                    <div className="row" style={{ gap: 8 }}>
                      <button
                        type="button"
                        className="btn sm"
                        disabled={busy || note.trim() === ''}
                        onClick={() => void (mode === 'close-done' ? submitClose('done') : mode === 'close-dropped' ? submitClose('dropped') : submitReopen())}
                      >
                        确认{mode === 'close-done' ? '完成' : mode === 'close-dropped' ? '放弃' : '重开'}
                      </button>
                      <button type="button" className="btn gh sm" disabled={busy} onClick={() => setMode('idle')}>取消</button>
                    </div>
                  </div>
                )}
                <span className="t12 f2">实施与讨论在主管会话里发起；这里保存的是待办本身，不会替你开工。</span>
              </>
            ) : mode === 'idle' ? (
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn" disabled={busy} onClick={() => { setMode('reopen'); setNote(''); }}>重新打开…</button>
              </div>
            ) : (
              <div className="col card" style={{ padding: '10px 12px', gap: 8 }}>
                <span className="t13 b6">{confirmTitle}</span>
                <span className="t12 f2">{confirmHint}</span>
                <textarea
                  className="fld"
                  style={{ background: 'var(--bg)', minHeight: 60 }}
                  value={note}
                  placeholder={confirmPlaceholder}
                  onChange={(event) => setNote(event.target.value)}
                />
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="btn sm" disabled={busy || note.trim() === ''} onClick={() => void submitReopen()}>确认重开</button>
                  <button type="button" className="btn gh sm" disabled={busy} onClick={() => setMode('idle')}>取消</button>
                </div>
              </div>
            )}

            {error !== null && <ErrorNote>{error}</ErrorNote>}
          </div>
        )}
      </aside>
    </>
  );
}

/* ---------------------------------- 任务页签 ---------------------------------- */

function TasksTab({
  api,
  projectId,
  tasks,
  initialTaskId,
  refreshKey,
  navigate,
  openSession,
}: {
  api: Api;
  projectId: string;
  tasks: TaskSummary[];
  initialTaskId: string | null;
  refreshKey: number;
  navigate: (path: string) => void;
  openSession: (sessionId: string) => void;
}): JSX.Element {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(initialTaskId);
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [report, setReport] = useState<{ taskId: string; detail: ReportDetail } | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (initialTaskId !== null) setSelectedId(initialTaskId);
  }, [initialTaskId]);

  const filtered = useMemo(
    () => tasks.filter((task) => matchesFilter(task, filter) && matchesQuery(task, query)),
    [tasks, filter, query],
  );

  useEffect(() => {
    if (selectedId !== null && filtered.some((task) => task.taskId === selectedId)) return;
    setSelectedId(filtered.find((task) => !(task.status in TERMINAL_STATUSES))?.taskId ?? filtered[0]?.taskId ?? null);
  }, [filtered, selectedId]);

  useEffect(() => {
    if (selectedId === null) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    let alive = true;
    setDetailError(null);
    methods
      .taskGet(api, { projectId, taskId: selectedId, includePlan: false })
      .then((loaded) => {
        if (alive) setDetail(loaded);
      })
      .catch((loadError) => {
        if (alive) {
          setDetail(null);
          setDetailError(errorText(loadError));
        }
      });
    return () => {
      alive = false;
    };
  }, [api, projectId, selectedId, refreshKey]);

  const openReport = async (taskId: string, resultId: string): Promise<void> => {
    try {
      const loaded = await methods.taskReport(api, { projectId, taskId, resultId });
      setReportError(null);
      setReport({ taskId, detail: loaded });
    } catch (reportLoadError) {
      setReportError(errorText(reportLoadError));
    }
  };

  const runningRows = filtered.filter((task) => !(task.status in TERMINAL_STATUSES));
  const closedRows = filtered.filter((task) => task.status in TERMINAL_STATUSES);

  const renderRow = (task: TaskSummary): JSX.Element => (
    <tr
      key={task.taskId}
      data-testid="v6-task-row"
      style={{ cursor: 'pointer', ...(selectedId === task.taskId ? { background: 'var(--sel)' } : {}) }}
      onClick={() => setSelectedId(task.taskId)}
    >
      <td className="td"><StateGlyph kind={statusKind(task.status)} size={13} /></td>
      <td className="td mono" style={{ whiteSpace: 'nowrap' }}>{task.taskId}</td>
      <td className="td b5">{task.goal}</td>
      <td className="td t12 f2" style={{ whiteSpace: 'nowrap' }}>{task.type === 'read' ? '只读' : workKindName(task.workKind)}</td>
      <td className="td"><PhaseFlow workKind={task.workKind} requiresTest={task.requiresTest} phase={task.phase} status={task.status} /></td>
      <td className="td mono t12 f2" style={{ whiteSpace: 'nowrap' }}>{workspaceLabel(task)}</td>
      <td className="td mono t12 f2" style={{ whiteSpace: 'nowrap' }}>{durationLabel(task.createdAt, task.status in TERMINAL_STATUSES ? task.updatedAt : null, now)}</td>
      <td className="td t12 f2" style={{ whiteSpace: 'nowrap' }}>{task.status in TERMINAL_STATUSES ? dateLabel(task.updatedAt) : statusInfo(task.status).label}</td>
    </tr>
  );

  return (
    <div className="row" style={{ gap: 18, alignItems: 'stretch', flex: 1, minHeight: 0 }}>
      <div className="col sp" style={{ gap: 10, minWidth: 0, overflow: 'auto' }}>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {FILTERS.map((entry) => (
            <button
              key={entry.key}
              type="button"
              className="chip"
              style={filter === entry.key ? { background: 'var(--ink)', color: 'var(--inkfg)', borderColor: 'var(--ink)' } : undefined}
              onClick={() => setFilter(entry.key)}
            >
              {entry.label}
            </button>
          ))}
          <span className="sp" />
          <div className="fld" style={{ width: 220 }}>
            <span className="f3"><Icon name="search" /></span>
            <input
              value={query}
              placeholder="标题、编号、待办"
              onChange={(event) => setQuery(event.target.value)}
              style={{ border: 0, flex: 1, minWidth: 0, background: 'transparent' }}
            />
          </div>
        </div>

        <div className="card" style={{ overflow: 'hidden' }}>
          <table>
            <thead>
              <tr>
                <th className="th" />
                <th className="th">编号</th>
                <th className="th">目标</th>
                <th className="th">类型</th>
                <th className="th">阶段</th>
                <th className="th">工作区</th>
                <th className="th">耗时</th>
                <th className="th">时间</th>
              </tr>
            </thead>
            <tbody>
              {runningRows.map(renderRow)}
              {closedRows.length > 0 && (
                <tr>
                  <td className="td" colSpan={8} style={{ paddingTop: 16 }}>
                    <span className="cap">已结束 · {closedRows.length}</span>
                  </td>
                </tr>
              )}
              {closedRows.map(renderRow)}
              {filtered.length === 0 && (
                <tr>
                  <td className="td" colSpan={8}><span className="empty-note">没有符合条件的 Task</span></td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <aside className="col card" style={{ width: 300, flex: 'none', padding: 16, gap: 10, overflow: 'auto' }}>
        {reportError !== null && <ErrorNote>{reportError}</ErrorNote>}
        {detailError !== null ? (
          <ErrorNote>{detailError}</ErrorNote>
        ) : detail === null ? (
          selectedId === null ? <span className="empty-note">选择一个 Task 查看详情</span> : <Loading label="读取 Task…" />
        ) : (
          <TaskDetailPanel
            detail={detail}
            now={now}
            onOpenReport={(resultId) => void openReport(detail.task.taskId, resultId)}
            onOpenSession={openSession}
          />
        )}
      </aside>

      {report !== null && (
        <ReportModal
          taskId={report.taskId}
          detail={report.detail}
          onClose={() => setReport(null)}
          onOpenFile={report.detail.relativePath === null ? null : (path) => {
            setReport(null);
            navigate(`/v6/files?taskId=${encodeURIComponent(report.taskId)}&path=${encodeURIComponent(path)}`);
          }}
        />
      )}
    </div>
  );
}

function TaskDetailPanel({
  detail,
  now,
  onOpenReport,
  onOpenSession,
}: {
  detail: TaskDetail;
  now: number;
  onOpenReport: (resultId: string) => void;
  onOpenSession: (sessionId: string) => void;
}): JSX.Element {
  const info = detail.task;
  const status = statusInfo(info.status);
  const latest = (kind: string): (typeof detail.results)[number] | null =>
    [...detail.results].reverse().find((result) => result.kind === kind) ?? null;
  const review = latest('review');
  const test = latest('test');
  const settlement = latest('settlement');
  const chief = info.chiefSessionId;
  const verdictInfo = (verdict: string): { kind: StateChipKind; label: string } =>
    verdict === 'passed' ? { kind: 'done', label: '通过' } : verdict === 'failed' ? { kind: 'block', label: '未通过' } : { kind: 'unknown', label: '被阻塞' };

  return (
    <>
      <div className="row">
        <span className="mono b6">{info.taskId}</span>
        <StateChip kind={status.kind} label={status.label} small />
        <span className="sp" />
        <span className="mono t12 f3">{timeLabel(info.updatedAt)}</span>
      </div>
      <div className="b6" style={{ fontSize: 15 }}>{info.goal}</div>
      <div className="row t12 f2" style={{ gap: 6, flexWrap: 'wrap' }}>
        <span className="chip">{info.type === 'read' ? '只读' : workKindName(info.workKind)}</span>
        {info.verificationProfile !== null && <span className="chip">验证档 <span className="mono t11">{info.verificationProfile}</span></span>}
        <span className="chip">{info.backlogIds.length === 0 ? '无关联待办' : `关联 ${info.backlogIds.length} 条待办`}</span>
        {info.reworkCount > 0 && <span className="chip">返工 {info.reworkCount} 次</span>}
      </div>
      <PhaseFlow workKind={info.workKind} requiresTest={info.requiresTest} phase={info.phase} status={info.status} />

      <div className="col" style={{ gap: 6 }}>
        {review !== null && (
          <VerdictRow
            glyph={review.verdict === 'passed' ? 'done' : review.verdict === 'failed' ? 'block' : 'unknown'}
            label={`审核${review.verdict === null ? '待核实' : verdictInfo(review.verdict).label}`}
          />
        )}
        {test !== null && (
          <VerdictRow
            glyph={test.verdict === 'passed' ? 'done' : test.verdict === 'failed' ? 'block' : 'unknown'}
            label={`测试${test.verdict === null ? '待核实' : verdictInfo(test.verdict).label}`}
          />
        )}
        <VerdictRow
          glyph={info.workspaceState === 'merged' ? 'done' : info.status in TERMINAL_STATUSES ? 'plan' : 'run'}
          label={workspaceSentence(info)}
        />
      </div>

      <div className="hr" />
      <span className="cap">报告 · {detail.results.length}</span>
      <div className="col" style={{ gap: 6 }}>
        {detail.results.map((result) => (
          <button key={result.resultId} type="button" className="col card" style={{ padding: '8px 10px', gap: 4, textAlign: 'left' }} onClick={() => onOpenReport(result.resultId)}>
            <span className="row">
              <StateGlyph kind={(result.verdict === 'passed' ? 'done' : result.verdict === 'failed' ? 'block' : 'unknown') as StateKind} size={12} />
              <span className="mono t12 b5">{resultKindLabel(result.kind)}</span>
              <span className="sp" />
              <span className="mono t11 f3">{timeLabel(result.createdAt)}</span>
            </span>
            <span className="t12 f2 ell">{result.summary}</span>
          </button>
        ))}
        {detail.results.length === 0 && <span className="empty-note">还没有报告</span>}
      </div>

      {settlement !== null && (
        <>
          <div className="hr" />
          <span className="cap">结算回写</span>
          <span className="t13 f2">{settlement.summary}</span>
        </>
      )}

      <div className="sp" />
      {chief !== null && <button type="button" className="btn sm" onClick={() => onOpenSession(chief)}>打开会话</button>}
      <span className="t12 f3">耗时 {durationLabel(info.createdAt, info.status in TERMINAL_STATUSES ? info.updatedAt : null, now)}</span>
    </>
  );
}

/** ui.StateGlyph's prop type omits 'unknown', but its implementation renders the unknown glyph; assert through. */
function VerdictRow({ glyph, label }: { glyph: StateGlyphKind; label: string }): JSX.Element {
  return (
    <div className="row t13">
      <StateGlyph kind={glyph as StateKind} size={13} />
      <span className="sp">{label}</span>
    </div>
  );
}

function ReportModal({
  taskId,
  detail,
  onClose,
  onOpenFile,
}: {
  taskId: string;
  detail: ReportDetail;
  onClose: () => void;
  onOpenFile: ((path: string) => void) | null;
}): JSX.Element {
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-label="Task 报告">
        <div className="row" style={{ padding: '16px 22px', borderBottom: '1px solid var(--ln)', gap: 10 }}>
          <span className="mono b6">{taskId}</span>
          <span className="b6 sp ell">{detail.result.summary || resultKindLabel(detail.result.kind)}</span>
          {detail.truncated && <span className="chip">内容过长，已截断</span>}
          <button type="button" className="btn gh ic sm" onClick={onClose} aria-label="关闭"><Icon name="close" /></button>
        </div>
        <pre className="pre" style={{ margin: 16, maxHeight: '62vh' }}>{detail.text}</pre>
        {onOpenFile !== null && detail.relativePath !== null && (
          <div className="row" style={{ padding: '0 22px 16px', gap: 8 }}>
            <button type="button" className="btn sm" onClick={() => onOpenFile(detail.relativePath ?? '')}>在文件里看报告</button>
            <span className="mono t12 f3 ell">{detail.relativePath}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------- 派生与格式化 ---------------------------------- */

function backlogColumn(item: BacklogView): BoardColumn {
  if (item.openTasks.length > 0) {
    return item.openTasks.every((task) => task.phase in EARLY_PHASES) ? 'designing' : 'doing';
  }
  return item.ready ? 'ready' : 'idea';
}

function backlogChip(item: BacklogView): { kind: StateChipKind; label: string } {
  if (item.state === 'done') return { kind: 'done', label: '已完成' };
  if (item.state === 'dropped') return { kind: 'block', label: '已放弃' };
  const column = backlogColumn(item);
  if (column === 'doing') return { kind: 'run', label: '实施中' };
  if (column === 'designing') return { kind: 'run', label: '设计中' };
  return { kind: 'idle', label: column === 'ready' ? '就绪' : '想法' };
}

function statusKind(status: string): StateKind {
  switch (status) {
    case 'completed': return 'done';
    case 'cancelled': return 'block';
    case 'paused': case 'pausing': return 'paused';
    case 'waiting': return 'decide';
    case 'cancelling': return 'wait';
    default: return 'run';
  }
}

function statusInfo(status: string): { kind: StateChipKind; label: string } {
  switch (status) {
    case 'completed': return { kind: 'done', label: '已完成' };
    case 'cancelled': return { kind: 'block', label: '已取消' };
    case 'paused': case 'pausing': return { kind: 'idle', label: '已暂停' };
    case 'waiting': return { kind: 'decide', label: '等你回答' };
    case 'cancelling': return { kind: 'idle', label: '停止中' };
    default: return { kind: 'run', label: '进行中' };
  }
}

/** Canonical phase order per work kind, mirroring the server contract (store.workKindPhases). */
function phaseChain(workKind: string | null | undefined, requiresTest: boolean): string[] {
  switch (workKind) {
    case 'design': return ['clarify', 'analyze', 'design', 'review', 'settle'];
    case 'document': return ['plan', 'design', 'review', 'settle'];
    case 'investigate': return ['clarify', 'analyze', 'design', 'plan', 'settle'];
    default: return requiresTest
      ? ['plan', 'design', 'develop', 'review', 'test', 'settle']
      : ['plan', 'design', 'develop', 'review', 'settle'];
  }
}

function PhaseFlow({
  workKind,
  requiresTest,
  phase,
  status,
}: {
  workKind: string | null | undefined;
  requiresTest: boolean;
  phase: string;
  status: string;
}): JSX.Element {
  const chain = phaseChain(workKind, requiresTest);
  const index = chain.indexOf(phase);
  if (index < 0) return <PhaseChip phase={phase} status={status} />;
  return (
    <span className="task-flow">
      {chain.map((step, position) => {
        const kind: StateKind = position < index ? 'done' : position === index ? statusKind(status) : 'plan';
        return (
          <Fragment key={step}>
            {position > 0 && <span className="t11 f3">›</span>}
            <span className="row" style={{ gap: 3, flex: 'none' }}>
              <StateGlyph kind={kind} size={10} />
              <span className={`t12${position === index ? ' b6' : position < index ? ' f2' : ' f3'}`}>{phaseName(step)}</span>
            </span>
          </Fragment>
        );
      })}
    </span>
  );
}

function workspaceLabel(task: TaskSummary): string {
  switch (task.workspaceState) {
    case 'merged': return 'merged';
    case 'branch_kept': return '分支保留';
    case 'removed': return '—';
    case 'provisioning': return '准备中';
    default: return task.branchName !== null && task.branchName !== '' ? `⎇ ${task.branchName}` : 'main';
  }
}

function workspaceSentence(task: TaskSummary): string {
  switch (task.workspaceState) {
    case 'merged': return '已合入 main';
    case 'branch_kept': return '分支已保留';
    case 'removed': return '工作区已清理';
    case 'legacy': case 'in_place': return '在 main 上工作';
    case 'provisioning': return '工作区准备中';
    default: return task.branchName !== null && task.branchName !== '' ? `工作分支 ${task.branchName}` : '在 main 上工作';
  }
}

function resultKindLabel(kind: string): string {
  switch (kind) {
    case 'design': return '设计';
    case 'implementation': return '开发';
    case 'review': return '审核';
    case 'test': return '测试';
    case 'settlement': return '结算';
    case 'investigation': return '调查';
    case 'recovery': return '恢复';
    default: return kind || '报告';
  }
}

function durationLabel(startedAt: string, endedAt: string | null, now: number): string {
  const start = Date.parse(startedAt);
  if (Number.isNaN(start)) return '—';
  const parsedEnd = endedAt === null ? now : Date.parse(endedAt);
  const end = Number.isNaN(parsedEnd) ? now : parsedEnd;
  const seconds = Math.max(0, Math.floor((end - start) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}` : `${minutes}:${pad(seconds % 60)}`;
}

function matchesFilter(task: TaskSummary, filter: FilterKey): boolean {
  switch (filter) {
    case 'all': return true;
    case 'read': return task.type === 'read';
    case 'cancelled': return task.status === 'cancelled';
    default: return task.workKind === filter;
  }
}

function matchesQuery(task: TaskSummary, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === '') return true;
  return (
    task.goal.toLowerCase().includes(needle) ||
    task.taskId.toLowerCase().includes(needle) ||
    task.backlogIds.some((id) => id.toLowerCase().includes(needle))
  );
}

function isBacklogIssue(value: unknown): value is { line: number; reason: string } {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as { line?: unknown; reason?: unknown };
  return typeof record.line === 'number' && typeof record.reason === 'string';
}

async function loadBacklog(api: Api, projectId: string): Promise<{ items: BacklogView[]; problems: string[] }> {
  const items: BacklogView[] = [];
  const problems: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10; page += 1) {
    const result = await methods.backlogList(api, {
      projectId,
      state: 'all',
      limit: 200,
      ...(cursor === undefined ? {} : { cursor }),
    });
    items.push(...result.items);
    for (const issue of result.issues) {
      if (isBacklogIssue(issue)) problems.push(issue.line > 0 ? `${issue.reason}（backlog.md 第 ${issue.line} 行）` : `${issue.reason}（backlog.md）`);
    }
    if (result.nextCursor === null) break;
    cursor = result.nextCursor;
  }
  return { items, problems };
}

async function loadAllTasks(api: Api, projectId: string): Promise<TaskSummary[]> {
  const tasks: TaskSummary[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10; page += 1) {
    const result = cursor === undefined
      ? await methods.taskList(api, projectId, { limit: 200 })
      : await methods.taskList(api, projectId, { limit: 200, cursor });
    tasks.push(...result.tasks);
    if (result.nextCursor === null) break;
    cursor = result.nextCursor;
  }
  return tasks;
}

function errorText(error: unknown): string {
  if (error instanceof RpcError) return `${error.code}: ${error.message}`;
  if (error instanceof Error) return error.message;
  return String(error);
}

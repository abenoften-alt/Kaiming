import { useEffect, useRef, useState, type JSX } from 'react';
import { RpcError } from '../data/rpc';
import { toast } from '../data/toast';
import { Icon, StateGlyph } from '../design/Icon';

/** One Task reference the backlog entry carries; the server's compact projection. */
export interface BacklogTaskRefView {
  readonly taskId: string;
  readonly status: string;
  readonly workKind?: string;
  readonly phase?: string;
  readonly reworkCount?: number;
  readonly requiresTest?: boolean;
  readonly goal?: string;
  readonly chiefSessionId?: string;
  readonly updatedAt?: string;
}

export interface BacklogIssueView {
  readonly line: number;
  readonly reason: string;
  readonly excerpt: string;
  readonly id?: string;
}

/** A `.dev/backlog.md` entry with the Tasks that claim or produced it. */
export interface BacklogItemView {
  readonly id: string;
  readonly title: string;
  readonly state: 'open' | 'done' | 'dropped';
  readonly ready: boolean;
  readonly specRefs: readonly string[];
  readonly taskIds?: readonly string[];
  readonly source?: string;
  readonly createdBy?: string;
  readonly closedBy?: string;
  readonly createdAt?: string;
  readonly updatedAt?: string;
  readonly closedAt?: string;
  readonly note?: string;
  readonly external?: string;
  readonly body: string;
  readonly line: number;
  readonly digest: string;
  readonly openTasks: readonly BacklogTaskRefView[];
  readonly producerTasks?: readonly BacklogTaskRefView[];
  readonly relatedTasks?: readonly BacklogTaskRefView[];
  readonly splitInto?: readonly string[];
  readonly lastClosedTask?: BacklogTaskRefView;
  readonly problems: readonly BacklogIssueView[];
  readonly warnings: readonly BacklogIssueView[];
}

export interface BacklogDrawerProps {
  readonly item: BacklogItemView;
  readonly workspaceLabelOf: (taskId: string) => string | null;
  readonly onClose: () => void;
  readonly onSave: (
    id: string,
    expectedDigest: string,
    patch: { title?: string; body?: string; specRefs?: string[] },
  ) => Promise<BacklogItemView>;
  readonly onCloseItem: (
    id: string,
    expectedDigest: string,
    state: 'done' | 'dropped',
    note: string,
  ) => Promise<BacklogItemView>;
  readonly onReopen: (id: string, expectedDigest: string, note: string) => Promise<BacklogItemView>;
  /** Hands a request to the chief composer: the drawer never starts work by itself. */
  readonly onHandOff: (text: string, chiefSessionId: string | undefined) => void;
  readonly onOpenRef: (path: string) => void;
  readonly onOpenTask: (chiefSessionId: string) => void;
  readonly onOpenItem: (id: string) => void;
}

const OPEN_TASK: Record<string, true> = {
  active: true,
  waiting: true,
  pausing: true,
  paused: true,
  cancelling: true,
};

function awaitingDesign(item: BacklogItemView): boolean {
  return [...item.openTasks, ...(item.producerTasks ?? [])].some(
    (task) => task.workKind === 'design' && OPEN_TASK[task.status] === true,
  );
}

function activeWork(item: BacklogItemView): BacklogTaskRefView | undefined {
  return (
    item.openTasks[0] ??
    (item.producerTasks ?? []).find(
      (task) => task.workKind === 'design' && OPEN_TASK[task.status] === true,
    )
  );
}

function stateChip(item: BacklogItemView): { label: string; kind: 'run' | 'dec' | 'ok' | 'idle' } | null {
  if (item.state === 'done') return { label: '已完成', kind: 'ok' };
  if (item.state === 'dropped') return { label: '已放弃', kind: 'idle' };
  const active = activeWork(item);
  if (active !== undefined) {
    if (active.status === 'waiting') return { label: '等你回答', kind: 'dec' };
    if (active.status === 'paused' || active.status === 'pausing') return { label: '已暂停', kind: 'dec' };
    return { label: active.workKind === 'design' ? '设计中' : '实施中', kind: 'run' };
  }
  return item.ready ? { label: '就绪', kind: 'idle' } : { label: '想法', kind: 'idle' };
}

function kindLabel(task: BacklogTaskRefView): string {
  if (task.workKind === 'design') return '设计';
  if (task.workKind === 'document') return '文档';
  if (task.workKind === 'investigate') return '只读';
  return '实施';
}

function conflictDetails(error: unknown): { title?: string; digest?: string; message: string } | null {
  if (!(error instanceof RpcError) || error.code !== 'VERSION_CONFLICT') return null;
  const details = error.details as { current?: { title?: string; digest?: string } } | undefined;
  return { message: error.message, ...details?.current };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function dateText(value: string | undefined): string {
  if (value === undefined) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * Backlog detail with the ordinary editing operations. Saving keeps the typed draft when the file
 * changed underneath: the conflict is a fact to merge, never a reason to discard typing.
 */
export function BacklogDrawer({
  item,
  workspaceLabelOf,
  onClose,
  onSave,
  onCloseItem,
  onReopen,
  onHandOff,
  onOpenRef,
  onOpenTask,
  onOpenItem,
}: BacklogDrawerProps): JSX.Element {
  const [title, setTitle] = useState(item.title);
  const [body, setBody] = useState(item.body);
  const [specText, setSpecText] = useState(item.specRefs.join('\n'));
  const [base, setBase] = useState({
    title: item.title,
    body: item.body,
    specs: item.specRefs.join('\n'),
    digest: item.digest,
  });
  const [note, setNote] = useState('');
  const [mode, setMode] = useState<'done' | 'dropped' | 'reopen' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);

  // A different entry starts from its own facts. The same entry polled again must not overwrite
  // a draft the user is typing.
  useEffect(() => {
    setTitle(item.title);
    setBody(item.body);
    setSpecText(item.specRefs.join('\n'));
    setBase({
      title: item.title,
      body: item.body,
      specs: item.specRefs.join('\n'),
      digest: item.digest,
    });
    setNote('');
    setMode(null);
    setError(null);
    setConflict(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target !== null && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const open = item.state === 'open';
  const waitingDesign = awaitingDesign(item);
  const active = activeWork(item);
  const lastFull =
    item.lastClosedTask === undefined
      ? undefined
      : (item.relatedTasks ?? []).find((task) => task.taskId === item.lastClosedTask?.taskId) ?? item.lastClosedTask;
  const delivered = active ?? lastFull;
  const workspace = delivered === undefined ? null : workspaceLabelOf(delivered.taskId);
  const dirty =
    open &&
    (title !== base.title || body !== base.body || specText !== base.specs);
  const chip = stateChip(item);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  // Another tab's write is a fact, not a draft conflict: only a clean editor adopts it. A dirty
  // editor keeps every keystroke and shows the conflict banner the next time it saves.
  useEffect(() => {
    if (dirtyRef.current || busyRef.current) return;
    setTitle(item.title);
    setBody(item.body);
    setSpecText(item.specRefs.join('\n'));
    setBase({
      title: item.title,
      body: item.body,
      specs: item.specRefs.join('\n'),
      digest: item.digest,
    });
  }, [item.title, item.body, item.digest, item.specRefs]);

  const applyConflict = (error: unknown): boolean => {
    const detail = conflictDetails(error);
    if (detail === null) return false;
    setConflict(
      detail.title === undefined || detail.title === ''
        ? `${detail.message}。你的草稿仍在；确认最新内容后可再次保存。`
        : `${detail.message}；现在文件里是「${detail.title}」。你的草稿仍在。`,
    );
    if (detail.digest !== undefined && detail.digest !== '') {
      setBase((previous) => ({ ...previous, digest: detail.digest as string }));
    }
    return true;
  };

  const save = async (): Promise<void> => {
    if (!dirty || busy || title.trim() === '') return;
    setBusy(true);
    setError(null);
    setConflict(null);
    try {
      const saved = await onSave(item.id, base.digest, {
        title: title.trim(),
        body,
        specRefs: specText
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => line !== ''),
      });
      const savedTitle = typeof saved.title === 'string' ? saved.title : title.trim();
      const savedBody = typeof saved.body === 'string' ? saved.body : body;
      const savedSpecs = Array.isArray(saved.specRefs) ? saved.specRefs.join('\n') : specText;
      const savedDigest = typeof saved.digest === 'string' ? saved.digest : base.digest;
      setTitle(savedTitle);
      setBody(savedBody);
      setSpecText(savedSpecs);
      setBase({ title: savedTitle, body: savedBody, specs: savedSpecs, digest: savedDigest });
      toast(`已保存 ${item.id}`, 'success');
    } catch (cause) {
      if (!applyConflict(cause)) setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const closeItem = async (): Promise<void> => {
    if (mode === null || mode === 'reopen' || note.trim() === '' || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onCloseItem(item.id, base.digest, mode, note.trim());
      toast(`已${mode === 'done' ? '完成' : '放弃'} ${item.id}`, 'success');
      onClose();
    } catch (cause) {
      if (!applyConflict(cause)) setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const reopen = async (): Promise<void> => {
    if (mode !== 'reopen' || note.trim() === '' || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onReopen(item.id, base.digest, note.trim());
      toast(`已重新打开 ${item.id}`, 'success');
      onClose();
    } catch (cause) {
      if (!applyConflict(cause)) setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const handOff = (text: string): void => {
    onHandOff(text, active?.chiefSessionId ?? delivered?.chiefSessionId);
  };

  const sourceLine = [item.source, dateText(item.createdAt)].filter((part) => part !== undefined && part !== '').join(' · ');

  return (
    <div
      className="v6p-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside className="v6p-drawer" role="dialog" aria-modal="true" aria-label={`${item.id} 待办详情`}>
        <header className="hd" style={{ padding: '0 18px' }}>
          <span className="mono b6">{item.id}</span>
          {chip !== null && (
            <span className={`st ${chip.kind}`}>
              <StateGlyph kind={chip.kind === 'run' ? 'run' : chip.kind === 'dec' ? 'decide' : chip.kind === 'ok' ? 'done' : 'idle'} size={12} />
              {chip.label}
            </span>
          )}
          <span className="sp" />
          <button type="button" className="btn gh ic sm" aria-label="关闭待办详情" onClick={onClose}>
            <Icon name="close" size={14} />
          </button>
        </header>

        <div className="col sp v6p-drawer-body">
          {conflict !== null && (
            <div className="v6p-banner bad" role="alert">
              <StateGlyph kind="block" size={13} />
              <span className="sp">{conflict}</span>
            </div>
          )}
          {error !== null && (
            <div className="v6p-banner bad" role="alert">
              <StateGlyph kind="block" size={13} />
              <span className="sp">{error}</span>
              <button type="button" className="btn sm" onClick={() => setError(null)}>关闭</button>
            </div>
          )}

          {item.problems.length > 0 && (
            <div className="v6p-banner dec">
              <StateGlyph kind="decide" size={13} />
              <span className="sp">
                {item.problems.map((problem) => `${problem.line === 0 ? '文件' : `第 ${String(problem.line)} 行`}：${problem.reason}`).join('；')}
              </span>
            </div>
          )}
          {item.warnings.length > 0 && (
            <div className="v6p-banner dec">
              <StateGlyph kind="decide" size={13} />
              <span className="sp">
                {item.warnings.map((warning) => `${warning.line === 0 ? '文件' : `第 ${String(warning.line)} 行`}：${warning.reason}`).join('；')}
              </span>
            </div>
          )}

          <label className="col" style={{ gap: 6 }}>
            <span className="cap">标题</span>
            <input
              className="v6p-drawer-title"
              value={title}
              disabled={!open}
              aria-label="待办标题"
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>

          <div className="col" style={{ gap: 6 }}>
            <span className="cap">正文 · 可直接编辑</span>
            <textarea
              className="v6p-drawer-body-input"
              rows={7}
              value={body}
              disabled={!open}
              placeholder="待办正文"
              onChange={(event) => setBody(event.target.value)}
            />
            <span className="t12 f3">写回 .dev/backlog.md；文件被别人改过时保留你的草稿并显示冲突。</span>
          </div>

          <div className="col" style={{ gap: 6 }}>
            <span className="cap">规格</span>
            {item.specRefs.length === 0 && <span className="t13 f3">未引用规格。</span>}
            {item.specRefs.map((ref) => (
              <button
                key={ref}
                type="button"
                className="v6p-file-link mono"
                onClick={() => onOpenRef(ref.split('#')[0] ?? ref)}
              >
                {ref}
              </button>
            ))}
            {open && (
              <details className="v6p-fold">
                <summary className="t12 f3">编辑规格引用（一行一个）</summary>
                <textarea
                  className="v6p-drawer-body-input"
                  rows={3}
                  value={specText}
                  placeholder="technicalnew/ui-design.md#U2"
                  onChange={(event) => setSpecText(event.target.value)}
                />
              </details>
            )}
          </div>

          {sourceLine !== '' && (
            <div className="v6p-detail-row">
              <span className="f2">来源</span>
              <span className="sp">{sourceLine}</span>
            </div>
          )}
          {item.createdBy !== undefined && item.createdBy !== '' && (
            <div className="v6p-detail-row">
              <span className="f2">记录人</span>
              <span className="sp">{item.createdBy}</span>
            </div>
          )}

          <div className="v6p-detail-row">
            <span className="f2">交付 Task</span>
            <span className="sp col" style={{ gap: 4 }}>
              {delivered === undefined && <span className="f3">还没有关联 Task。</span>}
              {(item.openTasks.length > 0 ? item.openTasks : delivered === undefined ? [] : [delivered]).map((task) => (
                <button
                  key={task.taskId}
                  type="button"
                  className="v6p-task-link"
                  disabled={task.chiefSessionId === undefined}
                  onClick={() => {
                    if (task.chiefSessionId !== undefined) onOpenTask(task.chiefSessionId);
                  }}
                >
                  <StateGlyph kind={OPEN_TASK[task.status] === true ? 'run' : 'done'} size={12} />
                  <span className="mono t11">{task.taskId}</span>
                  <span className="ell">
                    {kindLabel(task)}
                    {task.phase === undefined ? '' : ` · ${task.phase}`}
                    {task.status === 'cancelled' ? ' · 已取消' : ''}
                    {(task.reworkCount ?? 0) > 0 ? ` · 返工 ${String(task.reworkCount)} 次` : ''}
                  </span>
                </button>
              ))}
            </span>
          </div>

          {(item.splitInto ?? []).length > 0 && (
            <div className="v6p-detail-row">
              <span className="f2">拆分去向</span>
              <span className="sp row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {(item.splitInto ?? []).map((id) => (
                  <button key={id} type="button" className="v6p-file-link mono" onClick={() => onOpenItem(id)}>{id}</button>
                ))}
              </span>
            </div>
          )}

          {delivered !== undefined && (
            <div className="v6p-detail-row">
              <span className="f2">工作区</span>
              <span className="sp mono t12 f2">{workspace ?? '未记录'}</span>
            </div>
          )}

          {(item.relatedTasks ?? []).length > 0 && (
            <div className="col" style={{ gap: 6 }}>
              <span className="cap">关联 Task</span>
              {(item.relatedTasks ?? []).map((task) => (
                <button
                  key={task.taskId}
                  type="button"
                  className="v6p-task-link"
                  disabled={task.chiefSessionId === undefined}
                  onClick={() => {
                    if (task.chiefSessionId !== undefined) onOpenTask(task.chiefSessionId);
                  }}
                >
                  <span className="mono t11">{task.taskId}</span>
                  <span className="ell">{kindLabel(task)} · {task.status}{task.phase === undefined ? '' : ` · ${task.phase}`}</span>
                </button>
              ))}
            </div>
          )}

          {(item.note !== undefined || item.closedBy !== undefined || item.closedAt !== undefined) && (
            <div className="v6p-detail-row">
              <span className="f2">收口记录</span>
              <span className="sp">
                {[item.note, item.closedBy, dateText(item.closedAt)].filter((part) => part !== undefined && part !== '').join(' · ')}
              </span>
            </div>
          )}

          {open && (
            <div className="row" style={{ gap: 8 }}>
              <button
                type="button"
                className="btn pri"
                disabled={!dirty || busy || title.trim() === ''}
                onClick={() => void save()}
              >
                {busy ? '保存中…' : '保存'}
              </button>
              {!dirty && <span className="t12 f3">没有未保存的修改。</span>}
              {dirty && <span className="t12 f3">草稿尚未写回。</span>}
            </div>
          )}

          <div className="hr" />

          <span className="cap">操作</span>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="btn"
              disabled={!open || busy || active !== undefined || waitingDesign}
              title={
                active !== undefined
                  ? `${active.taskId} 正在交付它，所以“实施”不可用。`
                  : waitingDesign
                    ? '设计 Task 还没收口，所以“实施”不可用。'
                    : undefined
              }
              onClick={() => handOff(`实施 ${item.id}`)}
            >
              实施
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => handOff(`讨论 ${item.id}：`)}>
              讨论
            </button>
            {open ? (
              <>
                <button type="button" className="btn" disabled={busy} onClick={() => { setMode('done'); setNote(''); setError(null); setConflict(null); }}>
                  完成…
                </button>
                <button type="button" className="btn gh" disabled={busy} onClick={() => { setMode('dropped'); setNote(''); setError(null); setConflict(null); }}>
                  放弃…
                </button>
              </>
            ) : (
              <button type="button" className="btn" disabled={busy} onClick={() => { setMode('reopen'); setNote(''); setError(null); setConflict(null); }}>
                重新打开…
              </button>
            )}
          </div>
          <span className="t12 f2">
            {active !== undefined
              ? `${active.taskId} 正在交付它，所以“实施”不可用。`
              : '“实施”“讨论”只会把一句话交给主管输入框，不替你发送。'}
          </span>

          {mode !== null && (
            <div className="v6p-action-panel col" style={{ gap: 8 }}>
              <span className="b6">
                {mode === 'done' ? `完成 ${item.id}` : mode === 'dropped' ? `放弃 ${item.id}` : `重新打开 ${item.id}`}
              </span>
              <textarea
                className="v6p-drawer-body-input"
                rows={3}
                value={note}
                placeholder="收口说明（必填）"
                onChange={(event) => setNote(event.target.value)}
              />
              <span className="t12 f3">
                {mode === 'done'
                  ? '完成会写回 .dev/backlog.md，并记录这一句说明。'
                  : mode === 'dropped'
                    ? '放弃会保留记录，并写上原因。'
                    : '重新打开会回到待办看板，并记录这一句说明。'}
              </span>
              <div className="row" style={{ gap: 8 }}>
                {mode === 'reopen' ? (
                  <button type="button" className="btn pri" disabled={busy || note.trim() === ''} onClick={() => void reopen()}>
                    {busy ? '打开中…' : '确认重新打开'}
                  </button>
                ) : (
                  <button type="button" className="btn pri" disabled={busy || note.trim() === ''} onClick={() => void closeItem()}>
                    {busy ? '写回中…' : mode === 'done' ? '确认完成' : '确认放弃'}
                  </button>
                )}
                <button type="button" className="btn gh" disabled={busy} onClick={() => setMode(null)}>取消</button>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

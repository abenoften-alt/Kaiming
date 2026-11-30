import type { JSX } from 'react';
import { useCallback, useState } from 'react';
import { Api, methods, RpcError } from '../api';
import { Icon, StateChip, StateGlyph, phaseName } from '../ui';
import type { ProjectRow, SessionRow } from '../types';
import type { MenuKind } from '../App';

export function ProjectRail({
  api,
  project,
  sessions,
  currentSessionId,
  menu,
  onMenu,
  onSession,
  onSessionRemoved,
  onSessionCreated,
  onChanged,
  onNewSession,
}: {
  api: Api;
  project: ProjectRow;
  sessions: SessionRow[];
  currentSessionId: string | null;
  menu: MenuKind;
  onMenu: (kind: MenuKind) => void;
  onSession: (sessionId: string) => void;
  onSessionRemoved: (sessionId: string) => void;
  onSessionCreated: (sessionId: string) => void;
  onChanged: () => void;
  onNewSession: () => void;
}): JSX.Element {
  const active = sessions.filter((row) => row.archivedAt === null);
  const running = active.filter((row) => row.activity === 'processing' || row.activity === 'queued' || row.activity === 'stopping' || row.task !== null);
  const others = active.filter((row) => !running.includes(row));
  const archived = sessions.filter((row) => row.archivedAt !== null);
  const pending = project.pendingDecisions ?? 0;
  const residual = project.residualCount ?? 0;
  const [cleanup, setCleanup] = useState<SessionRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const fail = useCallback((error: unknown): void => {
    setActionError(error instanceof RpcError ? `${error.code}: ${error.message}` : error instanceof Error ? error.message : String(error));
  }, []);

  const rename = useCallback(async (row: SessionRow): Promise<void> => {
    const next = window.prompt('会话名称', row.title ?? '');
    if (next === null || next.trim() === '') return;
    try {
      await methods.sessionRename(api, { projectId: project.projectId, sessionId: row.sessionId, expectedRevision: row.revision, title: next.trim() });
      setActionError(null);
      onChanged();
    } catch (error) {
      fail(error);
    }
  }, [api, fail, onChanged, project.projectId]);

  const fork = useCallback(async (row: SessionRow): Promise<void> => {
    try {
      const created = await methods.sessionFork(api, { projectId: project.projectId, sessionId: row.sessionId });
      setActionError(null);
      onChanged();
      onSessionCreated(created.sessionId);
    } catch (error) {
      fail(error);
    }
  }, [api, fail, onChanged, onSessionCreated, project.projectId]);

  const archive = useCallback(async (row: SessionRow): Promise<void> => {
    const archivedNext = row.archivedAt === null;
    try {
      await methods.sessionArchive(api, { projectId: project.projectId, sessionId: row.sessionId, expectedRevision: row.revision, archived: archivedNext });
      setActionError(null);
      if (archivedNext && row.sessionId === currentSessionId) onSessionRemoved(row.sessionId);
      onChanged();
    } catch (error) {
      fail(error);
    }
  }, [api, currentSessionId, fail, onChanged, onSessionRemoved, project.projectId]);

  const removeSession = useCallback(async (row: SessionRow): Promise<void> => {
    setBusy(true);
    setActionError(null);
    try {
      await methods.sessionCleanup(api, { projectId: project.projectId, sessionId: row.sessionId, expectedRevision: row.revision });
      setCleanup(null);
      if (row.sessionId === currentSessionId) onSessionRemoved(row.sessionId);
      onChanged();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  }, [api, currentSessionId, fail, onChanged, onSessionRemoved, project.projectId]);

  return (
    <nav className="rail" aria-label="项目导航" data-testid="v6-rail">
      <div className="col rail-brand" style={{ padding: '2px 10px 14px', gap: 3 }}>
        <div className="b6 ell" style={{ fontSize: 15, lineHeight: 1.4 }}>{projectNameOf(project)}</div>
        <div className="mono t11 f2 ell">{project.realPath.replace(/^\/Users\/[^/]+/, '~')}</div>
      </div>
      <RailMenu count={pending} icon="decide" kind="inbox" label="等你决定" on={menu === 'inbox'} onMenu={onMenu} />
      <RailMenu icon="chat" kind="chat" label="对话" on={menu === 'chat'} onMenu={onMenu} />
      <RailMenu icon="board" kind="project" label="项目" on={menu === 'project'} onMenu={onMenu} />
      <RailMenu icon="folder" kind="files" label="文件" on={menu === 'files'} onMenu={onMenu} />
      <div className="hr" style={{ margin: '12px 8px 10px' }} />
      <div className="rail-scroll sp">
        {actionError !== null && <div className="error-note" style={{ padding: '2px 10px 8px' }}>{actionError}</div>}
        <Group
          title="运行中"
          count={running.length}
          action={<button type="button" className="btn gh ic sm" onClick={onNewSession} aria-label="新建会话"><Icon name="plus" /></button>}
        >
          {running.map((row) => (
            <SessionLine key={row.sessionId} row={row} on={row.sessionId === currentSessionId} onSession={onSession} onRename={rename} onFork={fork} onArchive={archive} onCleanup={setCleanup} />
          ))}
          {running.length === 0 && <div className="t12 f3" style={{ padding: '2px 10px 8px' }}>没有运行中的会话</div>}
        </Group>
        <Group title="其他会话" count={others.length}>
          {others.map((row) => (
            <SessionLine key={row.sessionId} row={row} on={row.sessionId === currentSessionId} onSession={onSession} onRename={rename} onFork={fork} onArchive={archive} onCleanup={setCleanup} />
          ))}
        </Group>
        {archived.length > 0 && (
          <Group title="已归档" count={archived.length}>
            {archived.map((row) => (
              <SessionLine key={row.sessionId} row={row} on={row.sessionId === currentSessionId} onSession={onSession} muted onArchive={archive} onCleanup={setCleanup} />
            ))}
          </Group>
        )}
      </div>
      <button
        type="button"
        className="card row"
        data-testid="v6-workspace-summary"
        onClick={() => onMenu('workspace')}
      >
        <Icon name="branch" />
        <span className="col sp" style={{ gap: 2, alignItems: 'flex-start' }}>
          <span className="t13 b5">Git 工作区</span>
          <span className="mono t11 f2">{worktreeSummary(project)}</span>
        </span>
        {residual > 0 && <StateChip kind="decide" label={`残留 ${residual}`} small />}
        <Icon name="right" className="f3" />
      </button>
      {cleanup !== null && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="清理会话" onClick={() => { if (!busy) setCleanup(null); }}>
          <div className="modal" style={{ width: 520 }} onClick={(event) => event.stopPropagation()}>
            <div className="row" style={{ padding: '16px 22px', borderBottom: '1px solid var(--ln)' }}>
              <div className="b6 t16 sp">清理会话 {cleanup.sessionId}？</div>
              <button type="button" className="btn gh ic sm" disabled={busy} onClick={() => setCleanup(null)} aria-label="关闭"><Icon name="close" /></button>
            </div>
            <div className="col" style={{ padding: '18px 22px', gap: 12 }}>
              <div className="t13">“{cleanup.title ?? '未命名会话'}”会被删除。这个操作不可恢复。</div>
              <div className="t12 f2">只清理空闲且没有未结束 Task 的会话；如果服务端发现仍被引用，会返回原因。</div>
              {actionError !== null && <div className="error-note">{actionError}</div>}
              <div className="row">
                <span className="sp" />
                <button type="button" className="btn" disabled={busy} onClick={() => setCleanup(null)}>取消</button>
                <button type="button" className="btn danger" disabled={busy} onClick={() => void removeSession(cleanup)}>{busy ? '清理中…' : '确认清理'}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </nav>
  );
}

function Group({ title, count, action, children }: { title: string; count: number; action?: React.ReactNode; children: React.ReactNode }): JSX.Element {
  return (
    <section style={{ marginBottom: 12 }}>
      <div className="row cap" style={{ padding: '0 10px 6px' }}>
        {title} · {count}
        <div className="sp" />
        {action}
      </div>
      {children}
    </section>
  );
}

function RailMenu({ icon, kind, label, on, onMenu, count }: { icon: 'decide' | 'chat' | 'board' | 'folder'; kind: MenuKind; label: string; on: boolean; onMenu: (kind: MenuKind) => void; count?: number }): JSX.Element {
  return (
    <button type="button" className={`ri${on ? ' on' : ''}`} onClick={() => onMenu(kind)}>
      {icon === 'decide' ? <StateGlyph kind="decide" size={13} /> : <Icon name={icon} className={on ? '' : 'f2'} />}
      {label}
      {count !== undefined && count > 0 && <StateChip kind="decide" label={String(count)} small />}
    </button>
  );
}

function SessionLine({
  row,
  on,
  onSession,
  onRename,
  onFork,
  onArchive,
  onCleanup,
  muted = false,
}: {
  row: SessionRow;
  on: boolean;
  onSession: (sessionId: string) => void;
  onRename?: (row: SessionRow) => Promise<void>;
  onFork?: (row: SessionRow) => Promise<void>;
  onArchive?: (row: SessionRow) => Promise<void>;
  onCleanup?: (row: SessionRow) => void;
  muted?: boolean;
}): JSX.Element {
  const kind = row.activity === 'processing' || row.activity === 'stopping' ? 'run' : row.activity === 'queued' ? 'wait' : row.task !== null ? 'run' : 'idle';
  const open = (): void => onSession(row.sessionId);
  return (
    <div
      className={`ss${on ? ' on' : ''}`}
      role="button"
      tabIndex={0}
      style={muted ? { opacity: 0.72 } : undefined}
      onClick={open}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          const target = event.target as HTMLElement | null;
          if (target !== null && target.closest('button, a') !== null) return;
          event.preventDefault();
          open();
        }
      }}
    >
      <StateGlyph kind={kind} size={13} />
      <span className="col sp" style={{ gap: 2, alignItems: 'stretch' }}>
        <span className="t13 ell" style={{ fontWeight: on ? 600 : 500 }}>{row.title ?? '未命名会话'}</span>
        <span className="row t12 f3" style={{ gap: 6 }}>
          {row.task !== null && (
            <>
              <span className="mono">{row.task.taskId}</span>
              <span className="ell">{phaseName(row.task.phase)} · {row.task.goal}</span>
            </>
          )}
          {row.task === null && <span className="ell">讨论</span>}
        </span>
      </span>
      <span className="mono t11 f3 ss-meta" style={{ flex: 'none' }}>{row.task?.branchName === null || row.task === null ? 'main' : `⎇ ${row.task.branchName}`}</span>
      <span className="ss-actions row">
        {onRename !== undefined && <button type="button" className="btn gh ic sm" onClick={(event) => { event.stopPropagation(); void onRename(row); }} aria-label="改名"><Icon name="pencil" /></button>}
        {onFork !== undefined && <button type="button" className="btn gh ic sm" onClick={(event) => { event.stopPropagation(); void onFork(row); }} aria-label="分支"><Icon name="branch" /></button>}
        {onArchive !== undefined && (
          <button type="button" className="btn gh ic sm" onClick={(event) => { event.stopPropagation(); void onArchive(row); }} aria-label={row.archivedAt === null ? '归档' : '恢复'}>
            {row.archivedAt === null ? '⌄' : '↑'}
          </button>
        )}
        {onCleanup !== undefined && <button type="button" className="btn gh ic sm" onClick={(event) => { event.stopPropagation(); onCleanup(row); }} aria-label="清理">✕</button>}
      </span>
    </div>
  );
}

export function worktreeSummary(project: ProjectRow): string {
  const residual = (project.residualCount ?? 0) > 0 ? ` · 残留 ${project.residualCount}` : '';
  return `main + ${project.worktreeCount ?? 0} 个 Worktree${residual}`;
}

export function projectNameOf(project: ProjectRow): string {
  const value = project.realPath.split('/').filter(Boolean).pop();
  return value === undefined ? project.projectId : value;
}

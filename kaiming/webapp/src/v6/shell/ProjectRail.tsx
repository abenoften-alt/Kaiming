import { useState, type JSX } from 'react';
import type { RpcClient } from '../data/rpc';
import type { SessionRow, WorkspaceApi } from '../data/useWorkspace';
import { toast } from '../data/toast';
import { StateGlyph, Icon } from '../design/Icon';
import { sessionStatusLine } from '../chat/labels';
import { useI18n, type Translate } from '../i18n/I18nProvider';

export interface ProjectRailProps {
  readonly rpc: RpcClient;
  readonly workspace: WorkspaceApi;
  readonly active: 'chat' | 'inbox' | 'project' | 'files' | 'workspace' | 'settings' | 'welcome';
  readonly onNavigate: (path: string) => void;
  readonly onOpenProjectSwitcher: () => void;
  /** Touch mode always shows per-session actions; hover does not exist on a phone. */
  readonly touch?: boolean;
}

const OPEN_TASK = new Set(['active', 'waiting', 'pausing', 'paused', 'cancelling']);

export function ProjectRail({ rpc, workspace, active, onNavigate, onOpenProjectSwitcher, touch = false }: ProjectRailProps): JSX.Element {
  const { t } = useI18n();
  const [renaming, setRenaming] = useState<{ sessionId: string; revision: number; draft: string } | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const currentProject = workspace.projects.find((project) => project.projectId === workspace.projectId) ?? null;
  const pending = currentProject?.pendingDecisions ?? 0;
  const live = workspace.sessions.filter((row) => row.archivedAt === null && isRunning(row));
  const others = workspace.sessions.filter((row) => row.archivedAt === null && !isRunning(row));
  const archived = workspace.sessions.filter((row) => row.archivedAt !== null);

  const run = async (action: () => Promise<void>): Promise<void> => {
    try {
      await action();
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const commitRename = async (): Promise<void> => {
    const target = renaming;
    if (target === null) return;
    setRenaming(null);
    await run(async () => {
      const result = await rpc.call<{ sessionId: string; title: string | null; revision: number }>('session.rename', {
        projectId: workspace.projectId,
        sessionId: target.sessionId,
        expectedRevision: target.revision,
        title: target.draft,
      });
      workspace.applySessionRename(result.sessionId, result.title, result.revision);
    });
  };

  const openSession = (sessionId: string): void => {
    workspace.selectSession(sessionId);
    onNavigate(`/v6?project=${encodeURIComponent(workspace.projectId)}`);
  };

  if (workspace.project === null) {
    return (
      <nav className={`rail${touch ? ' touch' : ''}`} data-testid="v6-rail">
        <div className="col" style={{ padding: '6px 10px 14px', gap: 2 }}>
          <span className="b6">{t('brand.name')}</span>
          <span className="t12 f3">{t('rail.noProject')}</span>
        </div>
        <button type="button" className="ri" onClick={onOpenProjectSwitcher}>
          <Icon name="plus" size={16} />
          <span className="sp">{t('rail.addProject')}</span>
        </button>
      </nav>
    );
  }

  return (
    <nav className={`rail${touch ? ' touch' : ''}`} data-testid="v6-rail">
      <div className="col" style={{ padding: '2px 10px 10px', gap: 1 }}>
        <span className="b6">{baseName(workspace.project.realPath)}</span>
        <span className="t12 f3 ell" title={workspace.project.realPath}>{workspace.project.realPath}</span>
        {workspace.project.problem !== undefined && <span className="t11 c-bad">{workspace.project.problem}</span>}
      </div>
      <a className={`ri${active === 'inbox' ? ' on' : ''}`} href={`/v6/inbox?project=${encodeURIComponent(workspace.projectId)}`} onClick={(event) => { event.preventDefault(); onNavigate(`/v6/inbox?project=${encodeURIComponent(workspace.projectId)}`); }} aria-current={active === 'inbox' ? 'page' : undefined}>
        <Icon name="inbox" size={16} />
        <span className="sp">{t('rail.inbox')}</span>
        {pending > 0 && <span className="st dec">{pending}</span>}
      </a>
      <a className={`ri${active === 'chat' ? ' on' : ''}`} href={`/v6?project=${encodeURIComponent(workspace.projectId)}`} onClick={(event) => { event.preventDefault(); onNavigate(`/v6?project=${encodeURIComponent(workspace.projectId)}`); }} aria-current={active === 'chat' ? 'page' : undefined}>
        <Icon name="chat" size={16} />
        <span className="sp">{t('rail.chat')}</span>
      </a>
      <a className={`ri${active === 'project' ? ' on' : ''}`} href={`/v6/project?project=${encodeURIComponent(workspace.projectId)}`} onClick={(event) => { event.preventDefault(); onNavigate(`/v6/project?project=${encodeURIComponent(workspace.projectId)}`); }} aria-current={active === 'project' ? 'page' : undefined}>
        <Icon name="project" size={16} />
        <span className="sp">{t('rail.project')}</span>
      </a>
      <a className={`ri${active === 'files' ? ' on' : ''}`} href={`/v6/files?project=${encodeURIComponent(workspace.projectId)}`} onClick={(event) => { event.preventDefault(); onNavigate(`/v6/files?project=${encodeURIComponent(workspace.projectId)}`); }} aria-current={active === 'files' ? 'page' : undefined}>
        <Icon name="files" size={16} />
        <span className="sp">{t('rail.files')}</span>
      </a>

      <div className="row" style={{ padding: '12px 10px 4px' }}>
        <span className="cap sp">{t('rail.running', { count: live.length })}</span>
        <button type="button" className="btn gh ic sm" aria-label={t('rail.newSession')} title={t('rail.newSession')} onClick={() => void run(async () => { const id = await workspace.createSession(); if (id !== null) openSession(id); })} data-testid="v6-new-session">
          <Icon name="plus" size={14} />
        </button>
      </div>
      {live.map((row) => renderRow(row, workspace, t, renaming, setRenaming, armed, setArmed, commitRename, run, rpc, openSession))}
      {live.length === 0 && <div className="t12 f3" style={{ padding: '4px 10px 8px' }}>{t('rail.noRunningSessions')}</div>}

      {others.length > 0 && <div className="row" style={{ padding: '12px 10px 4px' }}><span className="cap sp">{t('rail.otherSessions', { count: others.length })}</span></div>}
      {others.map((row) => renderRow(row, workspace, t, renaming, setRenaming, armed, setArmed, commitRename, run, rpc, openSession))}

      {archived.length > 0 && (
        <button type="button" className="ri f3" style={{ marginTop: 4 }} onClick={() => setArchivedOpen((open) => !open)}>
          <span className="sp">{t('rail.archived', { count: archived.length })}</span>
          <Icon name={archivedOpen ? 'chevronDown' : 'chevron'} size={12} />
        </button>
      )}
      {archivedOpen && archived.map((row) => (
        <div key={row.sessionId} className="ss-wrap">
          <button type="button" className={`ss${row.sessionId === workspace.sessionId ? ' on' : ''}`} onClick={() => openSession(row.sessionId)} aria-current={row.sessionId === workspace.sessionId ? 'true' : undefined}>
            <StateGlyph kind="idle" />
            <span className="col sp">
              <span className="t13 ell">{row.title ?? t('rail.unnamedSession')}</span>
              <span className="row t12 f3"><span className="ell">{t('rail.archivedLabel')}</span><span className="sp" /></span>
            </span>
          </button>
          <span className="ss-actions">
            <button type="button" className="sx" aria-label={t('rail.restore')} title={t('rail.restore')} onClick={() => void run(async () => { await rpc.call('session.archive', { projectId: workspace.projectId, sessionId: row.sessionId, expectedRevision: row.revision, archived: false }); await workspace.refreshSessions(); })}><Icon name="restore" size={12} /></button>
          </span>
        </div>
      ))}

      {workspace.hasMoreSessions && <button type="button" className="ri f3" onClick={() => void workspace.loadMoreSessions()}>{t('rail.loadMore')}</button>}
      <div className="sp" />
      {currentProject !== null && (
        <div className="rail-footer">
          <a className={`row${active === 'workspace' ? ' on' : ''}`} href={`/v6/workspace?project=${encodeURIComponent(workspace.projectId)}`} onClick={(event) => { event.preventDefault(); onNavigate(`/v6/workspace?project=${encodeURIComponent(workspace.projectId)}`); }} aria-current={active === 'workspace' ? 'page' : undefined}>
            <span className="mono" style={{ fontSize: 12, color: 'var(--fg)' }}>⎇</span>
            <span className="col sp" style={{ gap: 0 }}>
              <span className="t13 b5">{t('rail.gitWorkspace')}</span>
              <span className="t12 f2 ell" title={t('rail.worktreesTitle', { active: currentProject.worktreeCount ?? 0, residual: currentProject.residualCount ?? 0 })}>{t('rail.worktrees', { count: currentProject.worktreeCount ?? 0 })}</span>
            </span>
            {(currentProject.residualCount ?? 0) > 0 && <span className="st dec">{t('rail.residual', { count: currentProject.residualCount ?? 0 })}</span>}
            <Icon name="chevron" size={12} />
          </a>
        </div>
      )}
    </nav>
  );
}

function isRunning(row: SessionRow): boolean {
  return row.activity === 'processing' || row.activity === 'stopping' || row.activity === 'queued' || (row.task != null && OPEN_TASK.has(row.task.status));
}

function glyphFor(row: SessionRow): 'run' | 'decide' | 'paused' | 'wait' | 'idle' | 'done' {
  if (row.task?.status === 'waiting') return 'decide';
  if (row.activity === 'processing' || (row.task != null && row.task.status === 'active')) return 'run';
  if (row.activity === 'stopping' || row.task?.status === 'paused' || row.task?.status === 'pausing') return 'paused';
  if (row.activity === 'queued') return 'wait';
  if (row.task?.status === 'completed') return 'done';
  return 'idle';
}

function renderRow(
  row: SessionRow,
  workspace: WorkspaceApi,
  t: Translate,
  renaming: { sessionId: string; revision: number; draft: string } | null,
  setRenaming: (value: { sessionId: string; revision: number; draft: string } | null) => void,
  armed: string | null,
  setArmed: (value: string | null) => void,
  commitRename: () => Promise<void>,
  run: (action: () => Promise<void>) => Promise<void>,
  rpc: RpcClient,
  openSession: (sessionId: string) => void,
): JSX.Element {
  const task = row.task ?? null;
  const status = sessionStatusLine(task, row.channel, t);
  const state = row.worktree?.workspaceState ?? task?.workspaceState ?? null;
  const branch = row.worktree?.branchName ?? task?.branchName ?? null;
  const independent = state === 'active' || state === 'landing' || state === 'branch_kept' || state === 'merged';
  const preparing = state === 'provisioning';
  const worktreeState = state === 'branch_kept'
    ? t('rail.worktreeKept')
    : state === 'merged'
      ? t('rail.worktreeMerged')
      : null;
  if (renaming !== null && renaming.sessionId === row.sessionId) {
    return (
      <div key={row.sessionId} className="ss-wrap">
        <input
          className="inp srn"
          autoFocus
          value={renaming.draft}
          maxLength={60}
          aria-label={t('rail.sessionName')}
          onChange={(event) => setRenaming({ ...renaming, draft: event.target.value })}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter') { event.preventDefault(); void commitRename(); }
            if (event.key === 'Escape') { event.preventDefault(); setRenaming(null); }
          }}
          onBlur={() => setRenaming(null)}
        />
      </div>
    );
  }
  return (
    <div key={row.sessionId} className="ss-wrap">
      <button type="button" className={`ss${row.sessionId === workspace.sessionId ? ' on' : ''}`} onClick={() => openSession(row.sessionId)} data-testid="session-row" aria-current={row.sessionId === workspace.sessionId ? 'true' : undefined}>
        <StateGlyph kind={glyphFor(row)} />
        <span className="col sp" style={{ gap: 1 }}>
          <span className={`t13${row.sessionId === workspace.sessionId ? ' b6' : ''} ell`}>{row.title ?? t('rail.unnamedSession')}</span>
          <span className="row t12 f3" style={{ gap: 4, minWidth: 0, flexWrap: 'nowrap' }}>
            {task !== null && <span className="mono ell" style={{ flex: '0 0 auto', maxWidth: 72 }} title={task.taskId}>{task.taskId}</span>}
            <span className="ell">{status.replace(`${task?.taskId ?? ''} `, '')}</span>
          </span>
          {(independent && branch !== null) || preparing ? (
            <span className="ss-worktree" data-testid="session-worktree" title={branch ?? t('rail.worktreePreparing')}>
              <Icon name="branch" size={10} />
              <span className="mono ell">{branch ?? t('rail.worktreePreparing')}</span>
              {worktreeState !== null && <span className="ss-worktree-state">{worktreeState}</span>}
            </span>
          ) : null}
        </span>
      </button>
      <span className="ss-actions">
        <button type="button" className="sx" aria-label={t('rail.rename')} title={t('rail.rename')} data-testid="session-rename" onClick={() => setRenaming({ sessionId: row.sessionId, revision: row.revision, draft: row.title ?? '' })}><Icon name="edit" size={12} /></button>
        <button type="button" className="sx" aria-label={t('rail.fork')} title={t('rail.fork')} data-testid="session-fork" onClick={() => void run(async () => { const forked = await rpc.call<{ sessionId: string }>('session.fork', { projectId: workspace.projectId, sessionId: row.sessionId }); await workspace.refreshSessions(); openSession(forked.sessionId); })}><Icon name="branch" size={12} /></button>
        <button type="button" className="sx" aria-label={row.archivedAt === null ? t('rail.archive') : t('rail.unarchive')} title={row.archivedAt === null ? t('rail.archive') : t('rail.unarchive')} data-testid="session-archive" onClick={() => void run(async () => { await rpc.call('session.archive', { projectId: workspace.projectId, sessionId: row.sessionId, expectedRevision: row.revision, archived: row.archivedAt === null }); await workspace.refreshSessions(); })}><Icon name={row.archivedAt === null ? 'archive' : 'restore'} size={12} /></button>
        {row.sessionId !== workspace.sessionId && (
          <button
            type="button"
            className="sx"
            aria-label={armed === row.sessionId ? t('rail.cleanupConfirm') : t('rail.cleanup')}
            title={armed === row.sessionId ? t('rail.cleanupConfirm') : t('rail.cleanup')}
            data-testid="session-cleanup"
            onClick={() => {
              if (armed !== row.sessionId) { setArmed(row.sessionId); return; }
              setArmed(null);
              void run(async () => {
                await rpc.call('session.cleanup', { projectId: workspace.projectId, sessionId: row.sessionId, expectedRevision: row.revision });
                await workspace.refreshSessions();
              });
            }}
          >
            <Icon name={armed === row.sessionId ? 'check' : 'trash'} size={12} />
          </button>
        )}
      </span>
    </div>
  );
}

function baseName(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  const index = trimmed.lastIndexOf('/');
  return index >= 0 ? trimmed.slice(index + 1) : trimmed;
}

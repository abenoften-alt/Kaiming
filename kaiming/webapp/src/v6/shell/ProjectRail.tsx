import type { JSX } from 'react';
import { Icon, StateChip, StateGlyph, phaseName } from '../ui';
import type { ProjectRow, SessionRow } from '../types';
import type { MenuKind } from '../App';

export function ProjectRail({
  project,
  sessions,
  currentSessionId,
  menu,
  onMenu,
  onSession,
  onNewSession,
}: {
  project: ProjectRow;
  sessions: SessionRow[];
  currentSessionId: string | null;
  menu: MenuKind;
  onMenu: (kind: MenuKind) => void;
  onSession: (sessionId: string) => void;
  onNewSession: () => void;
}): JSX.Element {
  const active = sessions.filter((row) => row.archivedAt === null);
  const running = active.filter((row) => row.activity === 'processing' || row.activity === 'queued' || row.activity === 'stopping' || row.task !== null);
  const others = active.filter((row) => !running.includes(row));
  const archived = sessions.filter((row) => row.archivedAt !== null);
  const pending = project.pendingDecisions ?? 0;
  const residual = project.residualCount ?? 0;

  return (
    <nav className="rail" aria-label="项目导航" data-testid="v6-rail">
      <div className="col" style={{ padding: '4px 10px 12px', gap: 2 }}>
        <div className="b6 ell" style={{ fontSize: 15 }}>{projectNameOf(project)}</div>
        <div className="mono t11 f2 ell">{project.realPath.replace(/^\/Users\/[^/]+/, '~')}</div>
      </div>
      <RailMenu count={pending} icon="decide" kind="inbox" label="等你决定" on={menu === 'inbox'} onMenu={onMenu} />
      <RailMenu icon="none" kind="chat" label="对话" on={menu === 'chat'} onMenu={onMenu} />
      <RailMenu icon="none" kind="project" label="项目" on={menu === 'project'} onMenu={onMenu} />
      <RailMenu icon="none" kind="files" label="文件" on={menu === 'files'} onMenu={onMenu} />
      <div className="hr" style={{ margin: '10px 4px' }} />
      <div className="rail-scroll sp">
        <Group
          title="运行中"
          count={running.length}
          action={<button type="button" className="btn gh ic sm" onClick={onNewSession} aria-label="新建会话"><Icon name="plus" /></button>}
        >
          {running.map((row) => (
            <SessionLine key={row.sessionId} row={row} on={row.sessionId === currentSessionId} onSession={onSession} />
          ))}
          {running.length === 0 && <div className="t12 f3" style={{ padding: '2px 10px 8px' }}>没有运行中的会话</div>}
        </Group>
        <Group title="其他会话" count={others.length}>
          {others.map((row) => (
            <SessionLine key={row.sessionId} row={row} on={row.sessionId === currentSessionId} onSession={onSession} />
          ))}
        </Group>
        {archived.length > 0 && (
          <Group title="已归档" count={archived.length}>
            {archived.map((row) => (
              <SessionLine key={row.sessionId} row={row} on={row.sessionId === currentSessionId} onSession={onSession} muted />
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
    </nav>
  );
}

function Group({ title, count, action, children }: { title: string; count: number; action?: React.ReactNode; children: React.ReactNode }): JSX.Element {
  return (
    <section style={{ marginBottom: 10 }}>
      <div className="row cap" style={{ padding: '2px 10px' }}>
        {title} · {count}
        <div className="sp" />
        {action}
      </div>
      {children}
    </section>
  );
}

function RailMenu({ icon, kind, label, on, onMenu, count }: { icon: 'decide' | 'none'; kind: MenuKind; label: string; on: boolean; onMenu: (kind: MenuKind) => void; count?: number }): JSX.Element {
  return (
    <button type="button" className={`ri${on ? ' on' : ''}`} onClick={() => onMenu(kind)}>
      {icon === 'decide' && <StateGlyph kind="decide" size={13} />}
      {label}
      {count !== undefined && count > 0 && <StateChip kind="decide" label={String(count)} small />}
    </button>
  );
}

function SessionLine({ row, on, onSession, muted = false }: { row: SessionRow; on: boolean; onSession: (sessionId: string) => void; muted?: boolean }): JSX.Element {
  const kind = row.activity === 'processing' || row.activity === 'stopping' ? 'run' : row.activity === 'queued' ? 'wait' : row.task !== null ? 'run' : 'idle';
  return (
    <button type="button" className={`ss${on ? ' on' : ''}`} onClick={() => onSession(row.sessionId)} style={muted ? { opacity: 0.68 } : undefined}>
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
      <span className="mono t11 f3" style={{ flex: 'none' }}>{row.task?.branchName === null || row.task === null ? 'main' : `⎇ ${row.task.branchName}`}</span>
    </button>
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

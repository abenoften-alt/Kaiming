import { useMemo, useState, type ReactElement } from 'react';
import type { ProjectRow, SessionRow } from '../../state/useWorkspace';
import type { V6Route } from '../routes';
import { useI18n } from '../../i18n/I18nProvider';

interface V6Interaction {
  readonly interactionId: string;
  readonly sourceSessionId: string;
  readonly chiefSessionId?: string;
  readonly resolved?: boolean;
}

export interface V6ProjectRailProps {
  readonly project: ProjectRow | null;
  readonly sessions: readonly SessionRow[];
  readonly currentSessionId: string;
  readonly route: V6Route;
  readonly questionCount: number;
  readonly questions: readonly V6Interaction[];
  readonly onSelectSession: (sessionId: string) => void;
  readonly onNewSession: () => void;
  readonly onOpenInbox: () => void;
  readonly onOpenChat: () => void;
  readonly onOpenProject: () => void;
  readonly onOpenFiles: () => void;
  readonly onOpenWorkspace: () => void;
  readonly onCleanup: (sessionId: string, revision: number) => Promise<boolean>;
  readonly onArchive: (sessionId: string, revision: number, archived: boolean) => Promise<boolean>;
  readonly onRename: (sessionId: string, title: string, revision: number) => Promise<boolean>;
  readonly onFork: (sessionId: string) => void;
  readonly open: boolean;
  readonly hasMore: boolean;
  readonly onLoadMore: () => void;
}

const OPEN_TASK = new Set(['active', 'waiting', 'pausing', 'paused', 'cancelling']);

function nameOf(project: ProjectRow | null): string {
  return project === null ? '未打开项目' : project.realPath.split('/').filter(Boolean).pop() ?? project.realPath;
}

function sessionState(row: SessionRow): 'run' | 'dec' | 'ok' | 'bad' | 'idle' {
  if (row.activity === 'processing' || row.activity === 'queued' || row.activity === 'stopping') return 'run';
  if (row.task !== null && row.task !== undefined && OPEN_TASK.has(row.task.status)) return 'run';
  return row.task === null || row.task === undefined ? 'idle' : 'ok';
}

function isActive(row: SessionRow): boolean {
  return sessionState(row) === 'run' || row.activity !== 'idle';
}

function phaseLabel(phase: string, t: (key: 'task.clarify') => string): string {
  const map: Record<string, string> = {
    clarify: '澄清', analyze: '分析', design: '设计', plan: '计划', develop: '开发', review: '审核', test: '测试', settle: '结算',
  };
  return map[phase] ?? phase;
}

export function V6ProjectRail({
  project,
  sessions,
  currentSessionId,
  route,
  questionCount,
  questions,
  onSelectSession,
  onNewSession,
  onOpenInbox,
  onOpenChat,
  onOpenProject,
  onOpenFiles,
  onOpenWorkspace,
  onCleanup,
  onArchive,
  onRename,
  onFork,
  open,
  hasMore,
  onLoadMore,
}: V6ProjectRailProps) {
  const { t } = useI18n();
  const [showArchived, setShowArchived] = useState(false);
  const [renaming, setRenaming] = useState<{ sessionId: string; revision: number } | null>(null);
  const [name, setName] = useState('');
  const [armed, setArmed] = useState<string | null>(null);

  const active = useMemo(() => sessions.filter((row) => row.archivedAt === null && isActive(row)), [sessions]);
  const other = useMemo(() => sessions.filter((row) => row.archivedAt === null && !isActive(row)), [sessions]);
  const archived = useMemo(() => sessions.filter((row) => row.archivedAt !== null), [sessions]);
  const questionsOf = (row: SessionRow): number =>
    questions.filter((entry) => entry.sourceSessionId === row.sessionId || entry.chiefSessionId === row.sessionId).length;

  const row = (entry: SessionRow): ReactElement => {
    const state = sessionState(entry);
    const q = questionsOf(entry);
    const task = entry.task;
    const title = entry.title === null || entry.title === '' ? '新会话' : entry.title;
    return (
      <div key={entry.sessionId} className={`v6-ss-wrap${entry.sessionId === currentSessionId ? ' on' : ''}`}>
        {renaming !== null && renaming.sessionId === entry.sessionId ? (
          <input
            className="v6-rename"
            autoFocus
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                const target = renaming;
                setRenaming(null);
                void onRename(target.sessionId, name, target.revision);
              }
              if (event.key === 'Escape') setRenaming(null);
            }}
            onBlur={() => setRenaming(null)}
          />
        ) : (
          <button type="button" className={`v6-ss${entry.sessionId === currentSessionId ? ' on' : ''}`} onClick={() => onSelectSession(entry.sessionId)} data-testid="v6-session-row">
            <span className={`v6-ss-glyph ${q > 0 ? 'dec' : state}`} aria-hidden="true">{q > 0 ? '◆' : state === 'run' ? '◉' : state === 'ok' ? '●' : state === 'bad' ? '■' : '○'}</span>
            <span className="col sp">
              <span className="title">{title}</span>
              <span className="sub">
                {task !== null && task !== undefined ? <span className="id">{task.taskId}</span> : <span>{entry.channel ?? '讨论'}</span>}
                {task !== null && task !== undefined && <span className="ell">{phaseLabel(task.phase, t)} · {task.status === 'completed' ? '已完成' : '进行中'}</span>}
                {q > 0 && <span className="c-dec">等你 {q}</span>}
                <span className="sp" />
                {task?.branchName !== null && task?.branchName !== undefined && <span className="br">⎇ {task.branchName}</span>}
              </span>
            </span>
          </button>
        )}
        <span className="v6-sx">
          <button type="button" title="改名" aria-label="改名" onClick={() => { setArmed(null); setName(entry.title ?? ''); setRenaming({ sessionId: entry.sessionId, revision: entry.revision }); }}>✎</button>
          <button type="button" title="分支" aria-label="分支" onClick={() => onFork(entry.sessionId)}>⎇</button>
          {entry.sessionId !== currentSessionId && (
            entry.archivedAt === null
              ? <button type="button" title="归档" aria-label="归档" onClick={() => void onArchive(entry.sessionId, entry.revision, true)}>▣</button>
              : <button type="button" title="恢复" aria-label="恢复" onClick={() => void onArchive(entry.sessionId, entry.revision, false)}>↩</button>
          )}
          {armed === entry.sessionId ? (
            <button type="button" className="c-bad" title="确认清理" aria-label="确认清理" onClick={() => { setArmed(null); void onCleanup(entry.sessionId, entry.revision); }}>✓</button>
          ) : (
            <button type="button" title="清理" aria-label="清理" onClick={() => setArmed(entry.sessionId)}>×</button>
          )}
        </span>
      </div>
    );
  };

  const menu = [
    { key: 'inbox', label: '等你决定', glyph: '◆', on: route.view === 'inbox', count: questionCount, action: onOpenInbox },
    { key: 'chat', label: '对话', glyph: '❯', on: route.view === 'chat', count: 0, action: onOpenChat },
    { key: 'project', label: '项目', glyph: '▤', on: route.view === 'project', count: 0, action: onOpenProject },
    { key: 'files', label: '文件', glyph: '▦', on: route.view === 'files', count: 0, action: onOpenFiles },
  ] as const;

  return (
    <nav className={`v6-rail${open ? ' sheet' : ''}`} aria-label="项目导航">
      <div className="v6-rail-head">
        <span className="nm ell">{nameOf(project)}</span>
        <span className="path" title={project?.realPath ?? ''}>{project?.realPath ?? ''}</span>
      </div>
      {menu.map((entry) => (
        <button type="button" key={entry.key} className={`v6-ri${entry.on ? ' on' : ''}`} onClick={entry.action} data-testid={`v6-nav-${entry.key}`}>
          <span className="sp">{entry.label}</span>
          {entry.count > 0 && <span className="tag decide">{entry.count}</span>}
        </button>
      ))}
      <div className="v6-rail-sec">
        <span className="cap">运行中 · {active.length}</span>
        <button type="button" className="btn gh ic sm" title="新建会话" aria-label="新建会话" onClick={onNewSession}>＋</button>
      </div>
      {active.length === 0 && <div className="v6-rail-empty">没有正在运行的会话</div>}
      {active.map(row)}
      <div className="v6-rail-sec">
        <span className="cap">其他会话 · {other.length}</span>
      </div>
      {other.length === 0 && <div className="v6-rail-empty">没有其他会话</div>}
      {other.map(row)}
      {archived.length > 0 && (
        <>
          <button type="button" className="v6-ri f3" onClick={() => setShowArchived((value) => !value)}>
            <span className="sp">已归档 · {archived.length}</span>
            <span aria-hidden="true">{showArchived ? '▾' : '▸'}</span>
          </button>
          {showArchived && archived.map(row)}
        </>
      )}
      {hasMore && (
        <button type="button" className="v6-ri f3" onClick={onLoadMore}>
          <span className="sp">加载更多会话</span>
        </button>
      )}
      <div className="v6-rail-foot">
        <button type="button" className="sum" onClick={onOpenWorkspace} data-testid="v6-workspace-summary">
          <span aria-hidden="true">⎇</span>
          <span>main + {project?.worktreeCount ?? 0} 个 Worktree</span>
          {(project?.residualCount ?? 0) > 0 && <span className="res">残留 {project?.residualCount}</span>}
        </button>
      </div>
    </nav>
  );
}

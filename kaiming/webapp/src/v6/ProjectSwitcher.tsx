import { useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectRow, ProjectSummary } from '../state/useWorkspace';
import { DirField, type Browse } from '../app/DirField';
import { useI18n } from '../i18n/I18nProvider';

export interface V6ProjectSwitcherProps {
  readonly projects: readonly ProjectRow[];
  readonly current: ProjectSummary | null;
  readonly onOpen: (path: string) => Promise<void>;
  readonly onRebind: (projectId: string, path: string) => Promise<void>;
  readonly browse: Browse;
  readonly onClose: () => void;
  readonly onNotice: (message: string, kind?: 'info' | 'success' | 'error') => void;
}

function nameOf(row: ProjectRow): string {
  return row.realPath.split('/').filter(Boolean).pop() ?? row.realPath;
}

export function V6ProjectSwitcher({ projects, current, onOpen, onRebind, browse, onClose, onNotice }: V6ProjectSwitcherProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [path, setPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rebindFor, setRebindFor] = useState<string | null>(null);
  const [rebindPath, setRebindPath] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return projects.filter((project) => needle === '' || project.realPath.toLowerCase().includes(needle));
  }, [projects, query]);
  const running = shown.filter((project) => (project.runningSessions ?? 0) > 0 || (project.pendingDecisions ?? 0) > 0);
  const other = shown.filter((project) => !running.some((row) => row.projectId === project.projectId));

  const open = async (target: string): Promise<void> => {
    if (target.trim() === '' || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onOpen(target.trim());
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const rebind = async (): Promise<void> => {
    if (rebindFor === null || rebindPath.trim() === '' || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onRebind(rebindFor, rebindPath.trim());
      setRebindFor(null);
      setRebindPath('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const renderRow = (project: ProjectRow) => {
    const active = current?.projectId === project.projectId;
    return (
      <div key={project.projectId} className={`v6-switch-row${active ? ' on' : ''}`}>
        <button
          type="button"
          className="row"
          style={{ width: '100%' }}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey) {
              window.open(`/v6?project=${encodeURIComponent(project.projectId)}`, '_blank', 'noopener,noreferrer');
              return;
            }
            void open(project.realPath);
          }}
          disabled={!project.directoryExists}
        >
          <span className={`v6-status-dot ${(project.pendingDecisions ?? 0) > 0 ? 'dec' : (project.runningSessions ?? 0) > 0 ? 'run' : 'idle'}`} />
          <span className="col sp">
            <span className="nm">{nameOf(project)}</span>
            <span className="path ell">{project.realPath}</span>
          </span>
          <span className="meta">
            {!project.directoryExists ? '目录缺失' : (project.pendingDecisions ?? 0) > 0 ? `${project.pendingDecisions} 件等你` : (project.runningSessions ?? 0) > 0 ? `${project.runningSessions} 在跑` : project.sessionCount > 0 ? `${project.sessionCount} 个会话` : ''}
          </span>
        </button>
        {!project.directoryExists && rebindFor !== project.projectId && (
          <button type="button" className="btn gh sm" onClick={() => { setRebindFor(project.projectId); setRebindPath(''); }}>重绑定</button>
        )}
        {rebindFor === project.projectId && (
          <div className="row" style={{ width: '100%' }}>
            <input className="fld" style={{ flex: 1 }} value={rebindPath} onChange={(event) => setRebindPath(event.target.value)} placeholder="新的项目目录" />
            <button type="button" className="btn pri sm" onClick={() => void rebind()} disabled={busy}>确认</button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="v6-modal-scrim" role="presentation" onClick={onClose}>
      <div className="v6-modal v6-switch" role="dialog" aria-modal="true" aria-label={t('project.title')} onClick={(event) => event.stopPropagation()}>
        <div className="row">
          <h2>切换项目</h2>
          <span className="sp" />
          <button type="button" className="btn gh ic sm" onClick={onClose} aria-label="关闭">×</button>
        </div>
        <div className="fld search">
          <span className="f3" aria-hidden="true">⌕</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索项目名或路径" autoFocus />
        </div>
        <div className="cap">运行中 · {running.length}</div>
        <div className="v6-switch-list">
          {running.map((project) => renderRow(project))}
          {running.length === 0 && <div className="f3 t13" style={{ padding: 10 }}>没有正在运行的项目。</div>}
        </div>
        <div className="cap">其他项目 · {other.length}</div>
        <div className="v6-switch-list">
          {other.map((project) => renderRow(project))}
          {other.length === 0 && <div className="f3 t13" style={{ padding: 10 }}>没有其他项目。</div>}
        </div>
        <div className="hr" />
        <div className="cap">添加项目</div>
        <div className="row" style={{ alignItems: 'stretch' }}>
          <div style={{ flex: 1 }}>
            <DirField
              inputRef={inputRef}
              value={path}
              onChange={setPath}
              onEnter={() => void open(path)}
              placeholder="项目目录，例如 /Users/you/work/project"
              busy={busy}
              testId="v6-project-path"
              browse={browse}
            />
          </div>
          <button type="button" className="btn pri" disabled={busy || path.trim() === ''} onClick={() => void open(path)}>添加项目</button>
        </div>
        {error !== null && <div className="v6-alert" style={{ margin: 0 }}>{error}</div>}
        <div className="t12 f3">目录在运行 Server 的这台机器上；只记录路径，不复制项目，添加时不改任何文件。</div>
      </div>
    </div>
  );
}

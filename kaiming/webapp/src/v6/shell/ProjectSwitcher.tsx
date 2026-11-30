import { useState, type JSX } from 'react';
import type { ProjectRow } from '../data/useWorkspace';
import { StateGlyph, Icon } from '../design/Icon';

export interface ProjectSwitcherProps {
  readonly projects: readonly ProjectRow[];
  readonly activeProjectId: string | null;
  readonly onAdd: (path: string) => Promise<void>;
  readonly onClose: () => void;
}

export function ProjectSwitcher({ projects, activeProjectId, onAdd, onClose }: ProjectSwitcherProps): JSX.Element {
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [path, setPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = query.trim().toLowerCase();
  const visible = projects.filter((project) => q === '' || project.realPath.toLowerCase().includes(q));
  const running = visible.filter((project) => (project.runningSessions ?? 0) > 0 || (project.pendingDecisions ?? 0) > 0);
  const others = visible.filter((project) => !running.some((entry) => entry.projectId === project.projectId));

  const row = (project: ProjectRow): JSX.Element => {
    const waiting = project.pendingDecisions ?? 0;
    const live = project.runningSessions ?? 0;
    return (
      <button
        key={project.projectId}
        type="button"
        className={`switcher-row${project.projectId === activeProjectId ? ' on' : ''}`}
        onClick={() => {
          window.open(`/v6?project=${encodeURIComponent(project.projectId)}`, '_blank');
          onClose();
        }}
      >
        <StateGlyph kind={project.directoryExists ? waiting > 0 ? 'decide' : live > 0 ? 'run' : 'idle' : 'block'} size={13} />
        <span className="col sp" style={{ gap: 1, textAlign: 'left' }}>
          <span className="row" style={{ gap: 6 }}>
            <span className="t13 b5 ell">{baseName(project.realPath)}</span>
            {!project.directoryExists && <span className="t11 c-bad">目录不存在</span>}
          </span>
          <span className="t12 f3 ell">{displayPath(project.realPath)}</span>
        </span>
        {project.directoryExists && (waiting > 0 ? <span className="t12 f2">{waiting} 件等你</span> : live > 0 ? <span className="t12 f2">{live} 在跑</span> : null)}
        <span className="t12 f3" style={{ minWidth: 64, textAlign: 'right' }}>{relativeTime(project.lastActivityAt ?? project.updatedAt)}</span>
        <Icon name="chevron" size={12} />
      </button>
    );
  };

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog switcher" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="切换项目">
        <div className="row" style={{ padding: '12px 14px', borderBottom: '1px solid var(--ln)' }}>
          <span className="b6">切换项目</span>
          <span className="sp" />
          <button type="button" className="btn gh ic sm" aria-label="关闭" onClick={onClose}><Icon name="close" size={13} /></button>
        </div>
        <div className="col" style={{ padding: 12, gap: 8, minHeight: 0, overflow: 'auto' }}>
          <input className="inp" autoFocus placeholder="搜索项目名或路径" value={query} onChange={(event) => setQuery(event.target.value)} />
          {running.length > 0 && (
            <div className="col" style={{ gap: 2 }}>
              <span className="cap" style={{ padding: '6px 2px 2px' }}>运行中 · {running.length}</span>
              {running.map(row)}
            </div>
          )}
          {others.length > 0 && (
            <div className="col" style={{ gap: 2 }}>
              <span className="cap" style={{ padding: '6px 2px 2px' }}>其他项目 · {others.length}</span>
              {others.map(row)}
            </div>
          )}
          {visible.length === 0 && <span className="t12 f3">没有匹配的项目。</span>}
        </div>
        <div className="col" style={{ borderTop: '1px solid var(--ln)', padding: 12, gap: 8 }}>
          {adding ? (
            <div className="col" style={{ gap: 6 }}>
              <div className="row" style={{ gap: 8 }}>
                <input className="inp sp" placeholder="/path/to/project" value={path} onChange={(event) => setPath(event.target.value)} />
                <button
                  type="button"
                  className="btn pri sm"
                  disabled={busy || path.trim() === ''}
                  onClick={() => {
                    setBusy(true);
                    setError(null);
                    void onAdd(path.trim())
                      .then(() => { setPath(''); setAdding(false); onClose(); })
                      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
                      .finally(() => setBusy(false));
                  }}
                >
                  {busy ? '添加中…' : '添加'}
                </button>
                <button type="button" className="btn gh sm" onClick={() => setAdding(false)}>取消</button>
              </div>
              {error !== null && <span className="err t12">{error}</span>}
            </div>
          ) : (
            <div className="row">
              <span className="t12 f3 sp">点击在新标签页打开。</span>
              <button type="button" className="btn sm" onClick={() => setAdding(true)}>
                <Icon name="plus" size={13} />添加项目
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function baseName(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  const index = trimmed.lastIndexOf('/');
  return index >= 0 ? trimmed.slice(index + 1) : trimmed;
}

function displayPath(path: string): string {
  return path.replace(/^\/Users\/[^/]+/, '~').replace(/^\/home\/[^/]+/, '~');
}

function relativeTime(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso === '') return '';
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return '';
  const delta = Date.now() - time;
  if (delta < 60_000) return '现在';
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)} 分钟前`;
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)} 小时前`;
  if (delta < 172_800_000) return '昨天';
  if (delta < 7 * 86_400_000) return `${Math.floor(delta / 86_400_000)} 天前`;
  if (delta < 30 * 86_400_000) return '上周';
  return `${Math.max(1, Math.floor(delta / (30 * 86_400_000)))} 个月前`;
}

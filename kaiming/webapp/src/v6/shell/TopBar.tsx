import type { JSX } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, StateGlyph } from '../ui';
import type { ProjectRow, RuntimeStatus } from '../types';
import type { Api } from '../api';

export function TopBar({
  api,
  projects,
  current,
  runtime,
  onSelect,
  onAdd,
  onOpenSettings,
}: {
  api: Api;
  projects: ProjectRow[];
  current: ProjectRow | null;
  runtime: RuntimeStatus | null;
  onSelect: (projectId: string, metaKey: boolean) => void;
  onAdd: () => void;
  onOpenSettings: () => void;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const close = (event: MouseEvent): void => {
      if (ref.current !== null && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    if (open) document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const running = projects.filter((row) => (row.runningSessions ?? 0) > 0 || (row.pendingDecisions ?? 0) > 0);
  const others = projects.filter((row) => !running.includes(row));
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle === '') return [...running, ...others];
    return [...running, ...others].filter((row) => row.realPath.toLowerCase().includes(needle) || row.projectId.toLowerCase().includes(needle));
  }, [others, query, running]);

  const max = runtime?.specialists.max ?? 0;
  const used = runtime?.specialists.used ?? 0;

  return (
    <header className="topbar" data-testid="v6-top">
      <span className="row brand" style={{ gap: 8, paddingRight: 14 }}>
        <span style={{ width: 24, height: 24, borderRadius: 6, background: 'var(--ink)', color: 'var(--inkfg)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 12 }}>开</span>
        <span className="b6">开明</span>
      </span>
      <span className="t12 f3" style={{ paddingRight: 6, flex: 'none' }}>运行中</span>
      {running.map((project) => (
        <button
          key={project.projectId}
          type="button"
          className={`project-tab${project.projectId === current?.projectId ? ' on' : ''}`}
          onClick={(event) => onSelect(project.projectId, event.metaKey || event.ctrlKey)}
          title={project.realPath}
        >
          <StateGlyph kind={(project.pendingDecisions ?? 0) > 0 ? 'decide' : 'run'} size={12} />
          <span className="t13 b5 ell">{projectName(project)}</span>
          <span className="t12 ell" style={{ opacity: 0.7 }}>
            {(project.pendingDecisions ?? 0) > 0 ? '等你' : `${project.runningSessions ?? 0} 在跑`}
          </span>
        </button>
      ))}
      <button type="button" className="btn gh" style={{ height: 32 }} onClick={() => setOpen((value) => !value)}>
        其他 {others.length} 个项目
        <Icon name="chevron" />
      </button>
      <div className="sp" />
      <div className="row t12 f2" style={{ gap: 5, flex: 'none' }} title="专业名额">
        {Array.from({ length: Math.max(max, used) }, (_, index) => (
          <span key={index} style={{ width: 7, height: 12, borderRadius: 2, background: index < used ? 'var(--run)' : 'var(--ln2)' }} />
        ))}
        <span className="mono">{used}/{max}</span>
      </div>
      <span className="row t12 f2" style={{ gap: 5, flex: 'none' }}>
        <StateGlyph kind={runtime?.sandbox === null || runtime === null ? 'unknown' : runtime.sandbox?.active === true ? 'done' : 'idle'} size={12} />
        沙箱 {runtime?.sandbox?.mode ?? '—'}
      </span>
      <button type="button" className="btn gh ic sm" onClick={onOpenSettings} aria-label="设置">
        <Icon name="gear" />
      </button>
      {open && (
        <div
          ref={ref}
          role="dialog"
          aria-label="切换项目"
          className="card"
          style={{ position: 'fixed', top: 52, left: 'clamp(12px, calc(100vw - 536px), 470px)', width: 'min(520px, calc(100vw - 32px))', padding: 12, zIndex: 120, boxShadow: '0 12px 36px rgba(0,0,0,.14)' }}
        >
          <div className="fld" style={{ marginBottom: 10 }}>
            <Icon name="search" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索项目名或路径" style={{ border: 0, flex: 1, minWidth: 0 }} />
          </div>
          <div style={{ maxHeight: 'min(62vh, 560px)', overflow: 'auto' }}>
            <ProjectGroup label="运行中" rows={filtered.filter((row) => running.includes(row))} currentId={current?.projectId ?? null} onSelect={(id, meta) => { onSelect(id, meta); setOpen(false); }} />
            <ProjectGroup label="其他项目" rows={filtered.filter((row) => !running.includes(row))} currentId={current?.projectId ?? null} onSelect={(id, meta) => { onSelect(id, meta); setOpen(false); }} />
          </div>
          <div className="row t12 f3" style={{ paddingTop: 10, borderTop: '1px solid var(--ln)' }}>
            ⌘ 点击在新标签页打开
            <div className="sp" />
            <button type="button" className="btn" onClick={() => { onAdd(); setOpen(false); }}>
              <Icon name="plus" />
              添加项目
            </button>
          </div>
        </div>
      )}
    </header>
  );
}

function ProjectGroup({ label, rows, currentId, onSelect }: { label: string; rows: ProjectRow[]; currentId: string | null; onSelect: (projectId: string, metaKey: boolean) => void }): JSX.Element | null {
  if (rows.length === 0) return null;
  return (
    <div style={{ marginBottom: 10 }}>
      <div className="cap" style={{ padding: '4px 0' }}>{label} · {rows.length}</div>
      {rows.map((row) => (
        <button
          key={row.projectId}
          type="button"
          className={`row${row.projectId === currentId ? ' opt on' : ''}`}
          style={{ padding: '9px 12px', marginBottom: 4, border: '1px solid transparent', background: row.projectId === currentId ? 'var(--sel)' : 'transparent' }}
          onClick={(event) => onSelect(row.projectId, event.metaKey || event.ctrlKey)}
        >
          <StateGlyph kind={(row.pendingDecisions ?? 0) > 0 ? 'decide' : (row.runningSessions ?? 0) > 0 ? 'run' : row.directoryExists ? 'idle' : 'block'} size={13} />
          <span className="col sp" style={{ gap: 2, alignItems: 'flex-start' }}>
            <span className="row" style={{ gap: 8 }}>
              <span className="t13 b5 ell">{projectName(row)}</span>
              <span className="t12 f2 ell">{(row.pendingDecisions ?? 0) > 0 ? `${row.pendingDecisions} 件等你` : (row.runningSessions ?? 0) > 0 ? `${row.runningSessions} 在跑` : '空闲'}</span>
            </span>
            <span className="mono t11 f3 ell" style={{ maxWidth: 380 }}>{row.realPath}</span>
          </span>
          <span className="t12 f3">{relativeTime(row.updatedAt ?? row.lastActivityAt ?? null)}</span>
        </button>
      ))}
    </div>
  );
}

export function projectName(row: ProjectRow): string {
  const value = row.realPath.split('/').filter(Boolean).pop();
  return value === undefined ? row.projectId : value;
}

export function relativeTime(value: string | null | undefined): string {
  if (value === null || value === undefined) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const diff = Date.now() - date.getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return '现在';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} 天前`;
  if (days < 14) return '上周';
  return '更早';
}

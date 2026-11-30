import type { JSX, ReactNode } from 'react';
import type { StateKind } from './types';

export function Icon({ name, className = '' }: { name: IconName; className?: string }): JSX.Element {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const paths: Record<IconName, JSX.Element> = {
    chevron: <path d="M3.5 6L8 10.5 12.5 6" {...common} />,
    right: <path d="M6 3.5L10.5 8 6 12.5" {...common} />,
    plus: <path d="M8 3v10M3 8h10" {...common} />,
    close: <path d="M4 4l8 8M12 4l-8 8" {...common} />,
    search: <><circle cx="7.4" cy="7.4" r="4.2" {...common} /><path d="M10.7 10.7L13 13" {...common} /></>,
    gear: <><circle cx="8" cy="8" r="2.2" {...common} /><path d="M8 1.6v1.8M8 12.6v1.8M1.6 8h1.8M12.6 8h1.8M3.5 3.5l1.3 1.3M11.2 11.2l1.3 1.3M12.5 3.5l-1.3 1.3M4.8 11.2l-1.3 1.3" {...common} /></>,
    pencil: <path d="M3 11.2l7.2-7.2 1.8 1.8L4.8 13H3v-1.8zM9.4 4.8l1.8 1.8" {...common} />,
    branch: <path d="M5 3v10M5 6a3 3 0 003 3h3M11 4.5a1.6 1.6 0 100 3.2 1.6 1.6 0 000-3.2zM11 9.8a1.6 1.6 0 100 3.2 1.6 1.6 0 000-3.2z" {...common} />,
    download: <path d="M8 2.5v7.2M5 7l3 3 3-3M3 13h10" {...common} />,
    paperclip: <path d="M10.8 4.4l-5 5a2.2 2.2 0 003.1 3.1l5-5a3.6 3.6 0 10-5.1-5.1L3.3 7.9a5 5 0 007.1 7.1l3.2-3.2" {...common} />,
    back: <path d="M10.5 3.5L6 8l4.5 4.5" {...common} />,
    pause: <path d="M6 4v8M10 4v8" {...common} />,
    check: <path d="M3.8 8.3l2.4 2.4 5.9-6.2" {...common} />,
    external: <path d="M6 3.5h6.5V10M12.5 3.5L3.8 12.2" {...common} />,
    chat: <path d="M3 4.5A1.5 1.5 0 014.5 3h7A1.5 1.5 0 0113 4.5v4A1.5 1.5 0 0111.5 10H7l-3 3v-3H4.5A1.5 1.5 0 013 8.5v-4z" {...common} />,
    board: <><rect x="3" y="3" width="4" height="10" rx="1" {...common} /><rect x="9" y="3" width="4" height="6" rx="1" {...common} /></>,
    folder: <path d="M3 5A1.5 1.5 0 014.5 3.5h2.2l1.3 1.6h3.5A1.5 1.5 0 0113 6.6v4.9A1.5 1.5 0 0111.5 13h-7A1.5 1.5 0 013 11.5V5z" {...common} />,
  };
  return (
    <svg className={`g ${className}`} width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

export type IconName =
  | 'chevron'
  | 'right'
  | 'plus'
  | 'close'
  | 'search'
  | 'gear'
  | 'pencil'
  | 'branch'
  | 'download'
  | 'paperclip'
  | 'back'
  | 'pause'
  | 'check'
  | 'external'
  | 'chat'
  | 'board'
  | 'folder';

/** Fixed state glyphs. A status word never travels without its symbol. */
export function StateGlyph({ kind, size = 13 }: { kind: StateKind | 'unknown'; size?: number }): JSX.Element {
  if (kind === 'run') {
    return (
      <svg className="g" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6" fill="none" stroke="var(--run)" strokeWidth="2" />
        <circle cx="8" cy="8" r="2.6" fill="var(--run)" />
      </svg>
    );
  }
  if (kind === 'decide') {
    return (
      <svg className="g" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        <path d="M8 1l7 7-7 7-7-7z" fill="var(--dec)" />
        <path d="M8 4.6v4.2" stroke="var(--sf)" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="8" cy="11.2" r="1" fill="var(--sf)" />
      </svg>
    );
  }
  if (kind === 'done') {
    return (
      <svg className="g" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="7" fill="var(--ok)" />
        <path d="M4.8 8.3l2.2 2.1 4.2-4.6" stroke="var(--sf)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </svg>
    );
  }
  if (kind === 'block') {
    return (
      <svg className="g" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        <rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="var(--bad)" />
        <path d="M5.3 5.3l5.4 5.4M10.7 5.3l-5.4 5.4" stroke="var(--sf)" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'unknown') {
    return (
      <svg className="g" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6.2" fill="none" stroke="var(--unk)" strokeWidth="1.6" />
        <path d="M6.2 6.3c.1-1.1.9-1.8 1.9-1.8s1.8.7 1.8 1.6c0 1.4-1.8 1.5-1.8 2.9" stroke="var(--unk)" strokeWidth="1.5" strokeLinecap="round" fill="none" />
        <circle cx="8.1" cy="11.3" r="0.9" fill="var(--unk)" />
      </svg>
    );
  }
  if (kind === 'plan') {
    return (
      <svg className="g" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6" fill="none" stroke="var(--f3)" strokeWidth="1.5" strokeDasharray="2.6 2.6" />
      </svg>
    );
  }
  if (kind === 'wait') {
    return (
      <svg className="g" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6" fill="none" stroke="var(--f2)" strokeWidth="1.5" />
        <path d="M8 4.7V8l2 1.4" stroke="var(--f2)" strokeWidth="1.5" strokeLinecap="round" fill="none" />
      </svg>
    );
  }
  return (
    <svg className="g" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="3" fill="var(--f3)" />
    </svg>
  );
}

export type StateGlyphKind = StateKind | 'unknown';

export function StateChip({ kind, label, small = false }: { kind: StateChipKind; label: string; small?: boolean }): JSX.Element {
  return (
    <span className={`st ${chipClass(kind)}${small ? ' sm' : ''}`}>
      <StateGlyph kind={kind === 'unknown' ? 'unknown' : kind} size={small ? 12 : 13} />
      {label}
    </span>
  );
}

export type StateChipKind = StateKind | 'unknown';

function chipClass(kind: StateChipKind): string {
  switch (kind) {
    case 'run': return 'run';
    case 'decide': return 'dec';
    case 'wait': return 'idle';
    case 'paused': return 'idle';
    case 'block': return 'bad';
    case 'done': return 'ok';
    case 'unknown': return 'unk';
    case 'plan': return 'idle';
    case 'idle': return 'idle';
  }
}

export function PhaseChip({ phase, status }: { phase: string; status?: string }): JSX.Element {
  const kind = phaseState(phase, status);
  return <StateChip kind={kind} label={phaseName(phase)} small />;
}

export function phaseName(phase: string): string {
  switch (phase) {
    case 'clarify': return '澄清';
    case 'analyze': return '分析';
    case 'design': return '设计';
    case 'plan': return '计划';
    case 'develop': return '开发';
    case 'review': return '审核';
    case 'test': return '测试';
    case 'settle': return '结算';
    default: return phase || '—';
  }
}

export function workKindName(kind: string | null | undefined): string {
  switch (kind) {
    case 'design': return '设计';
    case 'implement': return '实施';
    case 'document': return '文档';
    case 'investigation': return '调查';
    default: return '工作';
  }
}

export function phaseState(phase: string, status?: string): StateChipKind {
  if (status === 'cancelled') return 'block';
  if (status === 'paused' || status === 'pausing') return 'paused';
  if (status === 'completed') return 'done';
  if (phase === 'review') return 'run';
  if (phase === 'develop' || phase === 'design' || phase === 'plan') return 'run';
  if (phase === 'settle') return 'run';
  return 'idle';
}

export function timeLabel(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

export function dateLabel(value: string | null | undefined): string {
  if (value === undefined || value === null) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function numberLabel(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return value.toLocaleString('zh-CN');
}

export function tokenLabel(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 10_000) return `${Math.round(value / 1000)}k`;
  return value.toLocaleString('zh-CN');
}

export function Section({ title, action, children, className = '' }: { title: string; action?: ReactNode; children: ReactNode; className?: string }): JSX.Element {
  return (
    <section className={`col ${className}`} style={{ gap: 10 }}>
      <div className="row" style={{ gap: 10 }}>
        <div className="cap sp">{title}</div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function ErrorNote({ children }: { children: ReactNode }): JSX.Element {
  return <div className="error-note">{children}</div>;
}

export function Loading({ label = '读取中…' }: { label?: string }): JSX.Element {
  return <div className="loading">{label}</div>;
}

export function Empty({ title, detail }: { title: string; detail?: string }): JSX.Element {
  return (
    <div className="col card" style={{ padding: 16, gap: 6 }}>
      <div className="b6">{title}</div>
      {detail !== undefined && <div className="t13 f2">{detail}</div>}
    </div>
  );
}

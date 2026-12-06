import type { JSX } from 'react';

export type IconName =
  | 'inbox'
  | 'chat'
  | 'project'
  | 'files'
  | 'gear'
  | 'plus'
  | 'edit'
  | 'ledger'
  | 'chevron'
  | 'chevronDown'
  | 'stop'
  | 'attach'
  | 'search'
  | 'close'
  | 'branch'
  | 'archive'
  | 'restore'
  | 'trash'
  | 'pause'
  | 'play'
  | 'refresh'
  | 'external'
  | 'folder'
  | 'file'
  | 'check'
  | 'minus'
  | 'menu'
  | 'question';

/**
 * Prototype icons. The SVG paths come from workbench-v6/01-chat.html and the other page HTML;
 * sizes are chosen by the call site because the prototype uses 12–16px for different contexts.
 */
export function Icon({ name, size = 14 }: { name: IconName; size?: number }): JSX.Element {
  const common = {
    className: 'g',
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    'aria-hidden': 'true' as const,
    style: {
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.4,
      strokeLinecap: 'round' as const,
      strokeLinejoin: 'round' as const,
    },
  };
  switch (name) {
    case 'inbox':
      return <svg {...common}><path d="M2.5 9.5l1.6-5.2A1 1 0 015 3.5h6a1 1 0 01.9.8l1.6 5.2v2A1.5 1.5 0 0112 13H4a1.5 1.5 0 01-1.5-1.5z" /><path d="M2.5 9.5h3l.8 1.5h3.4l.8-1.5h3" /></svg>;
    case 'chat':
      return <svg {...common}><path d="M3 4.5A1.5 1.5 0 014.5 3h7A1.5 1.5 0 0113 4.5v5A1.5 1.5 0 0111.5 11H8l-3 2.5V11h-.5A1.5 1.5 0 013 9.5z" /></svg>;
    case 'project':
      return <svg {...common}><rect x="2.5" y="3" width="3" height="10" rx="1" /><rect x="6.5" y="3" width="3" height="7" rx="1" /><rect x="10.5" y="3" width="3" height="4.5" rx="1" /></svg>;
    case 'files':
      return <svg {...common}><path d="M2.5 5A1.5 1.5 0 014 3.5h2.3l1.4 1.5H12A1.5 1.5 0 0113.5 6.5v4.5A1.5 1.5 0 0112 12.5H4A1.5 1.5 0 012.5 11z" /></svg>;
    case 'gear':
      return <svg {...common}><path d="M12.9 6.9 14.5 7.1v1.8l-1.6.2-.7 1.5 1.1 1.4-1.3 1.3-1.4-1.1-1.5.7-.2 1.6h-1.8l-.2-1.6-1.5-.7-1.4 1.1-1.3-1.3 1.1-1.4-.7-1.5-1.6-.2V7.1l1.6-.2.7-1.5-1.1-1.4 1.3-1.3 1.4 1.1 1.5-.7.2-1.6h1.8l.2 1.6 1.5.7 1.4-1.1 1.3 1.3-1.1 1.4.7 1.5z" /><circle cx="8" cy="8" r="2.2" /></svg>;
    case 'plus':
      return <svg {...common}><path d="M8 3.5v9M3.5 8h9" /></svg>;
    case 'edit':
      return <svg {...common}><path d="M3 13l.6-2.6 6.9-6.9 2 2-6.9 6.9z" /></svg>;
    case 'ledger':
      return <svg {...common}><rect x="2.5" y="3" width="11" height="10" rx="1.5" /><path d="M9.5 3v10" /></svg>;
    case 'chevron':
      return <svg {...common}><path d="M6 3.5L10.5 8 6 12.5" /></svg>;
    case 'chevronDown':
      return <svg {...common}><path d="M3.5 6L8 10.5 12.5 6" /></svg>;
    case 'stop':
      return <svg {...common}><rect x="4" y="4" width="8" height="8" rx="1.5" /></svg>;
    case 'attach':
      return <svg {...common}><path d="M11.5 7.5l-4 4a2.1 2.1 0 01-3-3l4.6-4.6a1.4 1.4 0 012 2L6.6 10.4" /></svg>;
    case 'search':
      return <svg {...common}><circle cx="7" cy="7" r="4" /><path d="M10 10l3 3" /></svg>;
    case 'close':
      return <svg {...common}><path d="M4 4l8 8M12 4l-8 8" /></svg>;
    case 'branch':
      return <svg {...common}><circle cx="4.5" cy="4" r="1.5" /><circle cx="4.5" cy="12" r="1.5" /><circle cx="11.5" cy="7" r="1.5" /><path d="M4.5 5.5v5M6 4.5h2.2A3.3 3.3 0 0111.5 7v0" /></svg>;
    case 'archive':
      return <svg {...common}><rect x="2.5" y="3" width="11" height="3" rx="1" /><path d="M3.5 6v6a1 1 0 001 1h7a1 1 0 001-1V6M6.5 9h3" /></svg>;
    case 'restore':
      return <svg {...common}><path d="M4 6.5h6.5a2.5 2.5 0 010 5H7" /><path d="M6.5 4L4 6.5 6.5 9" /></svg>;
    case 'trash':
      return <svg {...common}><path d="M3 4.5h10M6 3h4M4.5 4.5l.6 8h5.8l.6-8M6.5 6.5v4M9.5 6.5v4" /></svg>;
    case 'pause':
      return <svg {...common}><path d="M5.5 3.5v9M10.5 3.5v9" /></svg>;
    case 'play':
      return <svg {...common}><path d="M5 3.5l7 4.5-7 4.5z" /></svg>;
    case 'refresh':
      return <svg {...common}><path d="M13 8a5 5 0 01-8.6 3.5M3 8a5 5 0 018.6-3.5" /><path d="M11.6 2.5v3h-3M4.4 13.5v-3h3" /></svg>;
    case 'external':
      return <svg {...common}><path d="M6 3.5H3.5v9h9V10M9 3.5h3.5V7M12.5 3.5L7.5 8.5" /></svg>;
    case 'folder':
      return <svg {...common}><path d="M2.5 5A1.5 1.5 0 014 3.5h2.3l1.4 1.5H12A1.5 1.5 0 0113.5 6.5v4.5A1.5 1.5 0 0112 12.5H4A1.5 1.5 0 012.5 11z" /></svg>;
    case 'file':
      return <svg {...common}><path d="M4 2.5h5l3 3v8H4zM9 2.5v3h3" /></svg>;
    case 'check':
      return <svg {...common}><path d="M3.5 8.5l3 3 6-7" /></svg>;
    case 'minus':
      return <svg {...common}><path d="M3.5 8h9" /></svg>;
    case 'question':
      return <svg {...common}><circle cx="8" cy="8" r="6" /><path d="M6.4 6.2a1.7 1.7 0 113.1 1c-.5.7-1.5.9-1.5 2" /><circle cx="8" cy="11.6" r=".7" style={{ fill: 'currentColor', stroke: 'none' }} /></svg>;
    case 'menu':
      return <svg {...common}><path d="M3 4.5h10M3 8h10M3 11.5h10" /></svg>;
    default:
      return <svg {...common} />;
  }
}

export type GlyphKind = 'run' | 'decide' | 'block' | 'idle' | 'done' | 'plan' | 'paused' | 'wait';

/** State glyphs are the prototype's fixed vocabulary: shape + color, never color alone. */
export function StateGlyph({ kind, size = 13 }: { kind: GlyphKind; size?: number }): JSX.Element {
  if (kind === 'run') {
    return (
      <svg className="g" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6" style={{ fill: 'none', stroke: 'var(--run)', strokeWidth: 2 }} />
        <circle cx="8" cy="8" r="2.6" style={{ fill: 'var(--run)' }} />
      </svg>
    );
  }
  if (kind === 'decide') {
    return (
      <svg className="g" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        <path d="M8 1l7 7-7 7-7-7z" style={{ fill: 'var(--dec)' }} />
        <path d="M8 4.6v4.2" style={{ stroke: 'var(--sf)', strokeWidth: 1.8, strokeLinecap: 'round' }} />
        <circle cx="8" cy="11.2" r="1" style={{ fill: 'var(--sf)' }} />
      </svg>
    );
  }
  if (kind === 'block') {
    return (
      <svg className="g" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        <rect x="1.5" y="1.5" width="13" height="13" rx="3" style={{ fill: 'var(--bad)' }} />
        <path d="M5.3 5.3l5.4 5.4M10.7 5.3l-5.4 5.4" style={{ stroke: 'var(--sf)', strokeWidth: 1.8, strokeLinecap: 'round' }} />
      </svg>
    );
  }
  if (kind === 'done') {
    return (
      <svg className="g" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="7" style={{ fill: 'var(--ok)' }} />
        <path d="M4.8 8.3l2.2 2.1 4.2-4.6" style={{ fill: 'none', stroke: 'var(--sf)', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
      </svg>
    );
  }
  if (kind === 'plan' || kind === 'wait' || kind === 'paused') {
    return (
      <svg className="g" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6" style={{ fill: 'none', stroke: kind === 'paused' ? 'var(--dec)' : 'var(--f3)', strokeWidth: 1.5, strokeDasharray: '2.6 2.6' }} />
        {kind === 'paused' && <path d="M6.5 6v4M9.5 6v4" style={{ stroke: 'var(--dec)', strokeWidth: 1.3, strokeLinecap: 'round' }} />}
      </svg>
    );
  }
  return (
    <svg className="g" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="3" style={{ fill: 'var(--f3)' }} />
    </svg>
  );
}

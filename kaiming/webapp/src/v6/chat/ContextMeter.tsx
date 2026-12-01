import { useEffect, useRef, useState, type JSX } from 'react';
import type { ChiefSessionApi, CompactionResult } from '../data/useSession';
import type { SessionActivity } from '../data/stream';
import { compactOutcome, tokenShort } from './compact';

/**
 * Context occupancy plus the manual-compaction entry.
 *
 * This mirrors the classic status-bar meter: the reading itself is the button, opening a small
 * panel with the absolute figures, automatic-compaction state and "立即压缩". The panel opens even
 * while the session is running or has no live instance; only the action is disabled and the panel
 * says why. Placing the action behind the reading avoids a second, ambiguous button in the header.
 */
export function ContextMeter({
  model,
  context,
  activity,
  compacting,
  onCompact,
}: {
  readonly model: string;
  readonly context: ChiefSessionApi['slot']['context'];
  readonly activity: SessionActivity;
  readonly compacting: boolean;
  readonly onCompact: () => Promise<CompactionResult>;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CompactionResult | null>(null);
  const rootRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const outside = (event: MouseEvent): void => {
      const target = event.target as Node | null;
      if (target === null) return;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const escape = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  if (context === null) {
    return <span className="chip" title="占用未知"><span className="mono t11">{model}</span><span className="mono t11">占用未知</span></span>;
  }

  const known = context.tokens !== null && context.percent !== null;
  const windowSize = tokenShort(context.contextWindow);
  const used = known ? tokenShort(context.tokens ?? 0) : context.live ? '?' : '—';
  const percent = known ? `${(context.percent ?? 0).toFixed(1)}%` : null;
  const barPercent = context.percent === null ? 0 : Math.min(100, Math.max(0, Math.round(context.percent)));
  const color = context.percent === null ? 'var(--f3)' : context.percent >= 90 ? 'var(--bad)' : context.percent >= 70 ? 'var(--dec)' : 'var(--run)';
  const running = activity === 'processing' || activity === 'stopping';
  const pending = busy || compacting;
  const disabled = !context.live || running || compacting || busy;
  const reason = !context.live
    ? '本进程没有这个会话实例，不能压缩'
    : running
      ? '会话正在运行，停止后才能压缩'
      : compacting
        ? '正在压缩'
        : null;
  const auto = context.autoCompaction === null ? '?' : context.autoCompaction ? '开' : '关';
  const note = result === null ? null : compactOutcome(result);

  const run = async (): Promise<void> => {
    setBusy(true);
    setResult(null);
    try {
      setResult(await onCompact());
    } catch (error) {
      setResult({ status: 'failed', detail: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        ref={rootRef}
        type="button"
        className="chip ctx-btn"
        data-testid="v6-context-meter"
        aria-expanded={open}
        aria-label="上下文占用与手动压缩"
        title={context.live ? '占用是对下一次请求的估算' : '本进程没有该会话实例'}
        onClick={() => { setOpen((value) => !value); setResult(null); }}
      >
        <span className="mono t11">{model}</span>
        {context.percent !== null && (
          <span style={{ width: 36, height: 4, borderRadius: 2, background: 'var(--in)', overflow: 'hidden', display: 'inline-block' }}>
            <span style={{ display: 'block', width: `${String(barPercent)}%`, height: '100%', background: color }} />
          </span>
        )}
        <span className="mono t11">{used} / {windowSize}{percent === null ? '' : ` · ${percent}`}</span>
        <span className="ctx-caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div ref={panelRef} className="v6-ctx-pop" role="group" aria-label="上下文" data-testid="v6-context-panel">
          <div className="v6-ctx-pop-h">上下文</div>
          <div className="v6-ctx-pop-rows">
            <span>已用</span><span className="mono">{used}</span>
            <span>窗口</span><span className="mono">{windowSize}</span>
            <span>占比</span><span className="mono">{percent ?? '?'}</span>
            <span>自动压缩</span><span>{auto}</span>
          </div>
          <span className="t12 f3">占用是 Pi 对下一次请求的估算，不是服务商账单。</span>
          <button
            type="button"
            className="btn pri sm"
            disabled={disabled}
            aria-busy={pending}
            data-testid="v6-compact"
            onClick={() => void run()}
          >
            {pending ? '压缩中…' : '立即压缩'}
          </button>
          {reason !== null && <span className="t12 f3" data-testid="v6-compact-reason">{reason}</span>}
          {note !== null && <span className="t12 f3" data-testid="v6-compact-result">{note}</span>}
        </div>
      )}
    </>
  );
}

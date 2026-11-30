import { useEffect, useRef, useState, type JSX } from 'react';
import type { PendingInteraction } from '../data/stream';
import { responseFor, rowsFor } from './interaction-model';
import { StateGlyph } from '../design/Icon';

export interface InteractionCardProps {
  readonly interaction: PendingInteraction;
  readonly sourceLabel: string;
  readonly busy: boolean;
  readonly doneEcho: string | null;
  readonly onAnswer: (interaction: PendingInteraction, response: unknown) => Promise<void>;
  readonly onLater: () => void;
}

export function InteractionCard({ interaction, sourceLabel, busy, doneEcho, onAnswer, onLater }: InteractionCardProps): JSX.Element {
  const [selected, setSelected] = useState(0);
  const [other, setOther] = useState(interaction.method === 'input');
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const rows = rowsFor(interaction).map((row) => {
    if (row.label === 'confirm') return { ...row, label: '确认' };
    if (row.label === 'reject') return { ...row, label: '拒绝' };
    if (row.label === 'other') return { ...row, label: '自行输入…' };
    return row;
  });

  useEffect(() => {
    setSelected(0);
    setOther(interaction.method === 'input');
    setDraft('');
  }, [interaction.interactionId, interaction.method]);

  useEffect(() => {
    if (other) inputRef.current?.focus();
  }, [other]);

  const submit = async (value: unknown): Promise<void> => {
    if (busy || doneEcho !== null) return;
    await onAnswer(interaction, responseFor(interaction.method, value));
  };

  const submitCurrent = (): void => {
    if (interaction.method === 'input' || other) {
      if (draft.trim() !== '') void submit(draft);
      return;
    }
    const row = rows[selected];
    if (row === undefined) return;
    if (row.input === true) { setOther(true); return; }
    void submit(row.value);
  };

  return (
    <div
      className="card ask"
      tabIndex={-1}
      role="group"
      aria-label={interaction.title}
      data-testid="question-panel"
      onKeyDown={(event) => {
        if (busy || doneEcho !== null) return;
        if (event.key === 'Escape') { event.preventDefault(); onLater(); return; }
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          if ((event.target as HTMLElement).tagName === 'INPUT') return;
          event.preventDefault();
          submitCurrent();
          return;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          if (interaction.method === 'input' || other) return;
          event.preventDefault();
          const delta = event.key === 'ArrowDown' ? 1 : -1;
          const next = selected + delta < 0 ? rows.length - 1 : selected + delta >= rows.length ? 0 : selected + delta;
          setSelected(next);
          setOther(rows[next]?.input === true);
          return;
        }
        if (/^[1-9]$/.test(event.key) && interaction.method !== 'input' && !other) {
          const row = rows[Number(event.key) - 1];
          if (row === undefined) return;
          event.preventDefault();
          setSelected(Number(event.key) - 1);
          if (row.input === true) { setOther(true); return; }
          void submit(row.value);
        }
      }}
    >
      <div className="row" style={{ gap: 6 }}>
        <StateGlyph kind={doneEcho !== null ? 'done' : 'decide'} />
        <span className="t12 c-dec b6">{doneEcho !== null ? '答复已收到' : '等你回答'}</span>
        <span className="t12 f2 sp">{sourceLabel}</span>
        <span className="t12 f3">1 / 1</span>
        <button type="button" className="btn gh sm" onClick={onLater} disabled={busy}>稍后</button>
      </div>
      <div className="b6" style={{ marginTop: 8 }}>{interaction.title}</div>
      {interaction.message !== null && interaction.message !== '' && <p className="t13 f2" style={{ marginTop: 2 }}>{interaction.message}</p>}
      {doneEcho !== null ? (
        <div className="t13 f2" style={{ marginTop: 8 }}>答复已交回提问方：<b>{doneEcho}</b></div>
      ) : (
        <>
          {(interaction.method === 'select' || interaction.method === 'input') && (
            <div className="col" style={{ gap: 6, marginTop: 8 }}>
              {rows.filter((row) => row.input !== true).map((row, index) => (
                <button key={`${row.label}-${index}`} type="button" className={`opt${selected === index ? ' on' : ''}`} disabled={busy} onClick={() => { setSelected(index); void submit(row.value); }}>
                  <span className="kbd">{index + 1}</span>
                  <span className="col sp" style={{ gap: 1 }}>
                    <span className="t13 b5">{row.label}</span>
                  </span>
                </button>
              ))}
             {(interaction.method === 'select' || interaction.method === 'input') && (
                <div className="col" style={{ gap: 4 }}>
                  {interaction.method === 'select' && (
                    <button type="button" className={`opt${other ? ' on' : ''}`} disabled={busy} onClick={() => setOther(true)}>
                      <span className="kbd">{rows.length}</span>
                      <span className="t13 f2">自行输入…</span>
                    </button>
                  )}
                  {other && (
                    <input
                      ref={inputRef}
                      className="inp"
                      value={draft}
                      placeholder={interaction.placeholder ?? '输入你的答复'}
                      onChange={(event) => setDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                          event.preventDefault();
                          submitCurrent();
                        }
                        if (event.key === 'Escape') { event.preventDefault(); setOther(false); }
                      }}
                    />
                  )}
                </div>
              )}
            </div>
          )}
          {interaction.method === 'confirm' && (
            <div className="row" style={{ gap: 8, marginTop: 8 }}>
              {rows.map((row, index) => (
                <button key={row.label} type="button" className={`btn sm${index === 0 ? ' pri' : ''}`} disabled={busy} onClick={() => void submit(row.value)}>
                  <span className="kbd">{index + 1}</span>{row.label}
                </button>
              ))}
            </div>
          )}
          <div className="row t12 f3" style={{ marginTop: 10 }}>
            <span className="sp">数字键直选 · Enter 确认 · Esc 稍后 · 未答复不视为同意</span>
            <button type="button" className="btn sm" disabled={busy} onClick={onLater}>稍后</button>
            <button type="button" className="btn pri sm" disabled={busy} onClick={submitCurrent}>{busy ? '提交中…' : '确认'}</button>
          </div>
        </>
      )}
    </div>
  );
}

import { useEffect, useMemo, useReducer, useRef, useState, type JSX } from 'react';
import type { RpcClient } from '../data/rpc';
import { SessionStream, type PreparedSnapshot, type StreamFrame } from '../data/stream';
import { emptySlot, slotReducer, type TaskDetail } from '../data/slot';
import { Icon, StateGlyph } from '../design/Icon';
import { Elapsed } from './Elapsed';
import { phaseLabel } from './labels';
import { TranscriptView } from './TranscriptView';
import { buildChatRows } from './transcript';
import { WorkingLine } from './WorkingLine';
import { useI18n } from '../i18n/I18nProvider';

export interface MemberChatProps {
  readonly rpc: RpcClient;
  readonly projectId: string;
  readonly sessionId: string;
  readonly label: string;
  readonly phase: string;
  readonly expectedKind: string;
  readonly member: TaskDetail['members'][number] | undefined;
  readonly onClose: () => void;
  readonly onLink?: (href: string) => boolean;
}

/**
 * Read-only follow of one specialist session. It owns its own slot and stream, so looking at a
 * member never starts a write path or disturbs the chief transcript. The old workbench had the
 * same affordance; v6 kept the Task state but had no way to inspect the member that produced it.
 */
export function MemberChat({ rpc, projectId, sessionId, label, phase, expectedKind, member, onClose, onLink }: MemberChatProps): JSX.Element {
  const { t } = useI18n();
  const [slot, dispatch] = useReducer(slotReducer, undefined, emptySlot);
  const [status, setStatus] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const atBottom = useRef(true);
  const rows = useMemo(() => buildChatRows(slot.items, t), [slot.items, t]);

  useEffect(() => {
    setStatus('connecting');
    dispatch({ type: 'reset' });
    const stream = new SessionStream(rpc, projectId, sessionId, {
      onFrame: (frame: StreamFrame) => dispatch({ type: 'frame', frame }),
      onSnapshot: (snapshot: PreparedSnapshot) => {
        setStatus('connected');
        dispatch({ type: 'snapshot', snapshot, reason: 'resync' });
      },
      onOpen: () => setStatus('connected'),
      onError: () => setStatus('reconnecting'),
    });
    void stream.start().catch(() => setStatus('reconnecting'));
    return () => stream.stop();
  }, [rpc, projectId, sessionId]);

  useEffect(() => {
    const element = bodyRef.current;
    if (element !== null && atBottom.current) element.scrollTop = element.scrollHeight;
  }, [slot.items, slot.busy]);

  return (
    <div className="member-backdrop" onClick={onClose}>
      <aside className="member-drawer" onClick={(event) => event.stopPropagation()} aria-label={t('member.drawer')} data-testid="v6-member-chat">
        <header className="member-head">
          <StateGlyph kind={slot.busy === 'processing' ? 'run' : 'idle'} />
          <div className="col sp" style={{ gap: 1, minWidth: 0 }}>
            <span className="b6 ell">{label}</span>
            <span className="t12 f3 ell">
              {phaseLabel(phase, t)} · {expectedKind} · {sessionId}
            </span>
          </div>
          {status !== 'connected' && <span className="t12 f3">{status === 'reconnecting' ? t('member.reconnecting') : t('member.reading')}</span>}
          <Elapsed className="mono t11 f3" testId="v6-member-chat-elapsed" startedAt={member?.executionStartedAt} endedAt={member?.executionEndedAt} />
          <button type="button" className="btn gh ic sm" aria-label={t('member.close')} title={t('common.close')} onClick={onClose} data-testid="v6-member-chat-close">
            <Icon name="close" size={13} />
          </button>
        </header>
        <div
          className="member-body transcript"
          ref={bodyRef}
          data-testid="v6-member-chat-body"
          onScroll={() => {
            const element = bodyRef.current;
            if (element !== null) atBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 60;
          }}
        >
          <div className="transcript-inner">
            {slot.inputError !== null && (
              <div className="chat-banner err">
                <StateGlyph kind="block" />
                <div className="col sp" style={{ gap: 2 }}>
                  <span className="b6 c-bad">{slot.inputError.code}</span>
                  <span className="t12 f2 ell" title={slot.inputError.message}>{slot.inputError.message}</span>
                </div>
              </div>
            )}
            {slot.items.length === 0 ? (
              <div className="member-empty">{status === 'connected' ? t('member.empty') : t('member.loading')}</div>
            ) : (
              <TranscriptView
                rows={rows}
                queued={[]}
                pendingEcho={null}
                onCancelQueued={() => undefined}
                onOpenTask={() => undefined}
                onLink={onLink}
              />
            )}
            <WorkingLine busy={slot.busy} subject="member" />
          </div>
        </div>
        <footer className="member-foot">{t('member.footer')}</footer>
      </aside>
    </div>
  );
}

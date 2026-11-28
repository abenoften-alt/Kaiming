import { useState } from 'react';
import type { RpcClient } from '../../api/rpc';
import { newRequestId } from '../../api/rpc';
import { useI18n } from '../../i18n/I18nProvider';

interface V6Interaction {
  readonly interactionId: string;
  readonly method: 'confirm' | 'select' | 'input';
  readonly title: string;
  readonly message: string | null;
  readonly options: readonly string[] | null;
  readonly placeholder: string | null;
  readonly inputId: string | null;
  readonly taskId: string | null;
  readonly sourceSessionId: string;
  readonly chiefSessionId?: string;
  readonly revision: number;
  readonly createdAt: string;
}

export interface V6InboxPageProps {
  readonly rpc: RpcClient;
  readonly projectId: string;
  readonly projectName: string;
  readonly otherPending: number;
  readonly onOpenSwitcher: () => void;
  readonly interactions: readonly V6Interaction[];
  readonly onAnswered: () => void;
  readonly onOpenSession: (sessionId: string) => void;
  readonly onOpenWorkspace: () => void;
}

export function V6InboxPage({ rpc, projectId, projectName, otherPending, onOpenSwitcher, interactions, onAnswered, onOpenSession, onOpenWorkspace }: V6InboxPageProps) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, string>>({});
  const [typed, setTyped] = useState<Record<string, string>>({});

  const answer = async (entry: V6Interaction, response: unknown): Promise<void> => {
    setBusy(entry.interactionId);
    setError(null);
    try {
      await rpc.call(
        'interaction.respond',
        {
          projectId,
          chiefSessionId: entry.chiefSessionId ?? entry.sourceSessionId,
          interactionId: entry.interactionId,
          expectedRevision: entry.revision,
          response,
        },
        { requestId: newRequestId('answer') },
      );
      setDone((current) => ({ ...current, [entry.interactionId]: '答复已收到' }));
      onAnswered();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="v6-page" data-testid="v6-inbox">
      <div className="v6-page-in">
        <div className="v6-page-head">
          <div>
            <h1>等你决定</h1>
            <div className="sub">{projectName} · {interactions.length} 件</div>
          </div>
          <span className="sp" />
          {otherPending > 0 && <button type="button" className="v6-danger-link t13" onClick={onOpenSwitcher}>其他项目还有 {otherPending} 件 ›</button>}
          <button type="button" className="btn sm" onClick={onOpenWorkspace}>Git 工作区 ›</button>
        </div>
        {error !== null && <div className="v6-alert">{error}</div>}
        <div className="v6-inbox-list">
          {interactions.length === 0 && <div className="v6-lane-empty">没有需要你回答的问题。</div>}
          {interactions.map((entry) => {
            const isConfirm = entry.method === 'confirm';
            const options = entry.options ?? [];
            return (
              <article className="v6-inbox-card" key={entry.interactionId}>
                <div className="head">
                  <span className="kind">{isConfirm ? '删除确认' : '问题'}</span>
                  <span className="ell">{entry.taskId ?? '本项目'} · {entry.sourceSessionId}</span>
                  <span className="sp" />
                  <span>{new Date(entry.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
                <div className="q">{entry.title}</div>
                {entry.message !== null && <div className="msg">{entry.message}</div>}
                {done[entry.interactionId] !== undefined ? (
                  <div className="t13 c-ok">{done[entry.interactionId]}</div>
                ) : isConfirm ? (
                  <div className="v6-inbox-actions">
                    <button type="button" className="btn pri sm" disabled={busy === entry.interactionId} onClick={() => void answer(entry, { confirmed: true })}>允许这一次</button>
                    <button type="button" className="btn sm" disabled={busy === entry.interactionId} onClick={() => void answer(entry, { confirmed: false })}>拒绝</button>
                    <span className="t12 f3">沙箱生效时普通删除不再询问；高风险删除仍需确认。</span>
                  </div>
                ) : entry.method === 'select' ? (
                  <div className="v6-inbox-options">
                    {options.map((option, index) => (
                      <button type="button" key={option} className="opt" disabled={busy === entry.interactionId} onClick={() => void answer(entry, { value: option })}>
                        <span className="kbd">{index + 1}</span>
                        <span className="col sp"><span className="t13 b5">{option}</span></span>
                      </button>
                    ))}
                    <div className="opt" style={{ alignItems: 'center' }}>
                      <span className="kbd">{options.length + 1}</span>
                      <input
                        className="sp"
                        style={{ border: 0, outline: 0, background: 'transparent', font: 'inherit' }}
                        placeholder="自行输入…"
                        value={typed[entry.interactionId] ?? ''}
                        onChange={(event) => setTyped((current) => ({ ...current, [entry.interactionId]: event.target.value }))}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' && (typed[entry.interactionId] ?? '').trim() !== '') {
                            event.preventDefault();
                            void answer(entry, { value: typed[entry.interactionId]?.trim() });
                          }
                        }}
                      />
                      <button type="button" className="btn sm" disabled={busy === entry.interactionId || (typed[entry.interactionId] ?? '').trim() === ''} onClick={() => void answer(entry, { value: typed[entry.interactionId]?.trim() })}>确认</button>
                    </div>
                  </div>
                ) : (
                  <div className="v6-inbox-actions">
                    <input
                      className="fld"
                      placeholder={entry.placeholder ?? '输入回答…'}
                      value={typed[entry.interactionId] ?? ''}
                      onChange={(event) => setTyped((current) => ({ ...current, [entry.interactionId]: event.target.value }))}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && (typed[entry.interactionId] ?? '').trim() !== '') {
                          event.preventDefault();
                          void answer(entry, { value: typed[entry.interactionId]?.trim() });
                        }
                      }}
                    />
                    <button type="button" className="btn pri sm" disabled={busy === entry.interactionId || (typed[entry.interactionId] ?? '').trim() === ''} onClick={() => void answer(entry, { value: typed[entry.interactionId]?.trim() })}>确认</button>
                  </div>
                )}
                <div className="v6-inbox-actions">
                  <button type="button" className="btn gh sm" onClick={() => onOpenSession(entry.chiefSessionId ?? entry.sourceSessionId)}>进入会话</button>
                  {entry.taskId !== null && <span className="t12 f3">答复直接回到提问方；答复已收到和执行结果分开显示。</span>}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

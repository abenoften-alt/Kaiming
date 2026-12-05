import { useCallback, useEffect, useState, type JSX } from 'react';
import { newRequestId, RpcClient, RpcError } from '../data/rpc';
import { StateGlyph } from '../design/Icon';
import { roleLabel } from '../chat/task-view';
import { QuestionMessage } from '../chat/QuestionMessage';
import { useI18n } from '../i18n/I18nProvider';
import type { Translate } from '../i18n/I18nProvider';

export interface InboxPageProps {
  readonly rpc: RpcClient;
  readonly projectId: string;
  readonly onNavigate: (path: string) => void;
}

interface InteractionView {
  readonly interactionId: string;
  readonly method: string;
  readonly title: string;
  readonly message: string | null;
  readonly options: string[] | null;
  readonly placeholder: string | null;
  readonly inputId: string | null;
  readonly taskId: string | null;
  readonly sourceSessionId: string;
  readonly chiefSessionId?: string;
  readonly revision: number;
  readonly createdAt: string;
}

interface ProjectRowView {
  readonly projectId: string;
  readonly realPath: string;
  readonly revision: number;
  readonly directoryExists: boolean;
  readonly taskCount: number;
  readonly updatedAt: string;
  readonly pendingDecisions?: number;
  readonly worktreeCount?: number;
  readonly residualCount?: number;
}

interface TaskMeta {
  readonly goal: string;
  readonly status: string;
}

function optionLabel(option: string, t: Translate): string {
  switch (option) {
    case 'allow_once':
      return t('inbox.option.allowOnce');
    case 'allow':
      return t('inbox.option.allow');
    case 'reject':
      return t('inbox.option.reject');
    case 'trust_session':
      return t('inbox.option.trustSession');
    default:
      return option;
  }
}

function useVisiblePoll(read: () => Promise<void>, everyMs = 5000): void {
  useEffect(() => {
    void read();
    let timer: number | null = null;
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') void read();
    };
    const start = (): void => {
      if (timer !== null) window.clearInterval(timer);
      timer = window.setInterval(() => {
        if (document.visibilityState === 'visible') void read();
      }, everyMs);
    };
    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (timer !== null) window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [read, everyMs]);
}

function useInteractions(rpc: RpcClient, projectId: string) {
  const [interactions, setInteractions] = useState<readonly InteractionView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<void> => {
    if (projectId === '') {
      setInteractions([]);
      setLoading(false);
      setError(null);
      return;
    }
    try {
      const read = await rpc.call<{ interactions: readonly InteractionView[] }>('interaction.list', { projectId });
      setInteractions(read.interactions);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, [rpc, projectId]);
  useVisiblePoll(reload);

  return { interactions, loading, error, reload };
}

function useProjects(rpc: RpcClient) {
  const [projects, setProjects] = useState<readonly ProjectRowView[]>([]);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<void> => {
    try {
      const read = await rpc.call<{ projects: readonly ProjectRowView[] }>('project.list', { limit: 200 });
      setProjects(read.projects);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [rpc]);
  useVisiblePoll(reload, 10_000);
  return { projects, error };
}

/** Task goal + role labels are separate reads; failures stay visibly unknown rather than invented. */
function useInteractionContext(
  rpc: RpcClient,
  projectId: string,
  interactions: readonly InteractionView[],
): {
  readonly taskById: Readonly<Record<string, TaskMeta | null>>;
  readonly roleById: Readonly<Record<string, string | null>>;
} {
  const { t } = useI18n();
  const [taskById, setTaskById] = useState<Record<string, TaskMeta | null>>({});
  const [roleById, setRoleById] = useState<Record<string, string | null>>({});
  const signature = interactions
    .map((interaction) => `${interaction.taskId ?? '-'}:${interaction.sourceSessionId}`)
    .join('|');

  useEffect(() => {
    if (signature === '' || projectId === '') return;
    let cancelled = false;
    const taskIds = [...new Set(interactions.flatMap((interaction) => (interaction.taskId === null ? [] : [interaction.taskId])))];
    const sessionIds = [...new Set(interactions.map((interaction) => interaction.sourceSessionId))];

    void Promise.all(
      taskIds.map(async (taskId) => {
        try {
          const read = await rpc.call<{ task: { goal: string; status: string } }>('task.get', { projectId, taskId });
          return [taskId, { goal: read.task.goal, status: read.task.status }] as const;
        } catch {
          return [taskId, null] as const;
        }
      }),
    ).then((rows) => {
      if (cancelled) return;
      setTaskById((previous) => {
        const next = { ...previous };
        for (const [taskId, meta] of rows) next[taskId] = meta;
        return next;
      });
    });

    void Promise.all(
      sessionIds.map(async (sessionId) => {
        try {
          const read = await rpc.call<{ session: { roleId: string } }>('session.get', { projectId, sessionId });
          return [sessionId, roleLabel(read.session.roleId, t)] as const;
        } catch {
          return [sessionId, null] as const;
        }
      }),
    ).then((rows) => {
      if (cancelled) return;
      setRoleById((previous) => {
        const next = { ...previous };
        for (const [sessionId, role] of rows) next[sessionId] = role;
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
    // The signature changes only when a question's task or source session changes; task/role
    // maps are merged, never read here, so a resolved read cannot retrigger this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rpc, projectId, signature, t]);

  return { taskById, roleById };
}

function rowsFor(interaction: InteractionView, t: Translate): readonly { readonly label: string; readonly value: string | boolean }[] {
  if (interaction.method === 'confirm') {
    return [
      { label: t('common.confirm'), value: true },
      { label: t('inbox.option.reject'), value: false },
    ];
  }
  if (interaction.method === 'select') {
    return (interaction.options ?? []).map((option) => ({ label: optionLabel(option, t), value: option }));
  }
  return [];
}

function responseFor(method: string, value: string | boolean): unknown {
  if (method === 'confirm') return { confirmed: value === true };
  return { value };
}

function echoOf(response: unknown, t: Translate): string {
  if (typeof response === 'object' && response !== null) {
    const record = response as Record<string, unknown>;
    if (typeof record['value'] === 'string') return record['value'];
    if (typeof record['confirmed'] === 'boolean') return record['confirmed'] ? t('inbox.echo.allow') : t('inbox.echo.reject');
  }
  return '—';
}

function answerErrorText(error: unknown, t: Translate): string {
  const text = error instanceof Error ? error.message : String(error);
  if (!(error instanceof RpcError)) return text;
  if (error.code === 'INTERACTION_STALE') return t('inbox.error.stale', { text });
  if (error.code === 'VERSION_CONFLICT') return t('inbox.error.conflict', { text });
  if (error.code === 'FORBIDDEN') return t('inbox.error.forbidden', { text });
  return text;
}

function waitedText(createdAt: string, now: number, t: Translate): string {
  const start = new Date(createdAt).getTime();
  if (Number.isNaN(start) || start < 0) return '';
  const minutes = Math.floor(Math.max(0, now - start) / 60_000);
  if (minutes < 1) return t('inbox.waited.lessThanMinute');
  if (minutes < 60) return t('inbox.waited.minutes', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('inbox.waited.hours', { count: hours });
  return t('inbox.waited.days', { count: Math.floor(hours / 24) });
}

function projectNameOf(realPath: string): string {
  const parts = realPath.split('/').filter((part) => part !== '');
  return parts[parts.length - 1] ?? realPath;
}

function inboxHref(projectId: string): string {
  return `/v6/inbox${projectId === '' ? '' : `?project=${encodeURIComponent(projectId)}`}`;
}

export function InboxPage({ rpc, projectId, onNavigate }: InboxPageProps): JSX.Element {
  const { t } = useI18n();
  const { interactions, loading, error, reload } = useInteractions(rpc, projectId);
  const { projects, error: projectsError } = useProjects(rpc);
  const { taskById, roleById } = useInteractionContext(rpc, projectId, interactions);

  const [selection, setSelection] = useState<Record<string, number>>({});
  const [custom, setCustom] = useState<Record<string, true>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Record<string, true>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [deferred, setDeferred] = useState<Record<string, true>>({});
  const [answered, setAnswered] = useState<Record<string, true>>({});
  const [receipt, setReceipt] = useState<{ readonly title: string; readonly echo: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (receipt === null) return;
    const timer = window.setTimeout(() => setReceipt(null), 6000);
    return () => window.clearTimeout(timer);
  }, [receipt]);

  const visible = interactions.filter((interaction) => answered[interaction.interactionId] !== true);
  const currentProject = projects.find((project) => project.projectId === projectId);
  const currentName = currentProject === undefined ? t('inbox.currentProject') : projectNameOf(currentProject.realPath);
  const others = projects.filter(
    (project) => project.projectId !== projectId && (project.pendingDecisions ?? 0) > 0,
  );
  const otherTotal = others.reduce((sum, project) => sum + (project.pendingDecisions ?? 0), 0);

  const answer = async (interaction: InteractionView, response: unknown): Promise<void> => {
    if (busy[interaction.interactionId] === true) return;
    const id = interaction.interactionId;
    setBusy((previous) => ({ ...previous, [id]: true }));
    setErrors((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
    try {
      await rpc.call(
        'interaction.respond',
        {
          projectId,
          interactionId: id,
          expectedRevision: interaction.revision,
          ...(interaction.chiefSessionId === undefined ? {} : { chiefSessionId: interaction.chiefSessionId }),
          response,
        },
        { requestId: newRequestId('answer') },
      );
      setAnswered((previous) => ({ ...previous, [id]: true }));
      setReceipt({ title: interaction.title, echo: echoOf(response, t) });
      reload();
    } catch (cause) {
      setErrors((previous) => ({ ...previous, [id]: answerErrorText(cause, t) }));
      // A stale revision or a raced answer is corrected by the next read; the card and its draft
      // stay exactly where they are.
      reload();
    } finally {
      setBusy((previous) => {
        const next = { ...previous };
        delete next[id];
        return next;
      });
    }
  };

  const submit = (interaction: InteractionView): void => {
    const id = interaction.interactionId;
    const rows = rowsFor(interaction, t);
    const customMode =
      custom[id] === true ||
      interaction.method === 'input' ||
      (interaction.method !== 'confirm' && rows.length === 0);
    if (customMode) {
      const text = (drafts[id] ?? '').trim();
      if (text === '') return;
      void answer(interaction, responseFor(interaction.method, text));
      return;
    }
    const index = selection[id] ?? 0;
    const row = rows[index];
    if (row === undefined) return;
    void answer(interaction, responseFor(interaction.method, row.value));
  };

  const firstOther = others[0];
  const otherHref = firstOther === undefined ? inboxHref(projectId) : inboxHref(firstOther.projectId);

  return (
    <main className="col sp v6p-page" data-testid="v6-inbox-page">
      <div className="row v6p-page-head">
        <span className="t20 b6">{t('inbox.title')}</span>
        <span className="v6p-inbox-head-meta">{loading ? t('inbox.meta.reading', { name: currentName }) : t('inbox.meta.count', { name: currentName, count: visible.length })}</span>
        <span className="sp" />
        {otherTotal > 0 && (
          <button type="button" className="v6p-other" onClick={() => onNavigate(otherHref)}>
            <StateGlyph kind="decide" size={12} />
            <span className="ell">
              {others.length === 1
                ? t('inbox.other.one', { name: projectNameOf(firstOther?.realPath ?? ''), count: otherTotal })
                : t('inbox.other.many', { projects: others.length, count: otherTotal })}
            </span>
            <span className="f2">{t('inbox.switch')}</span>
          </button>
        )}
      </div>

      {error !== null && (
        <div className="v6p-banner bad" role="alert">
          <StateGlyph kind="block" size={13} />
          <span className="sp">{error}</span>
          <button type="button" className="btn sm" onClick={reload}>{t('common.retry')}</button>
        </div>
      )}
      {projectsError !== null && otherTotal === 0 && (
        <span className="t12 f3">{t('inbox.projectsError', { reason: projectsError })}</span>
      )}

      {receipt !== null && (
        <div className="v6p-inbox-receipt" role="status">
          <StateGlyph kind="done" size={13} />
          <span className="ell sp">{t('inbox.receipt', { echo: receipt.echo, title: receipt.title })}</span>
          <span className="t12">{t('inbox.receiptHint')}</span>
        </div>
      )}

      {loading && visible.length === 0 && <div className="v6p-empty">{t('inbox.loading')}</div>}
      {!loading && visible.length === 0 && error === null && (
        <div className="v6p-empty">{t('inbox.empty')}</div>
      )}

      <div className="v6p-inbox-list">
        {visible.map((interaction) => {
          const id = interaction.interactionId;
          const rows = rowsFor(interaction, t);
          const customMode =
            custom[id] === true ||
            interaction.method === 'input' ||
            (interaction.method !== 'confirm' && rows.length === 0);
          const selected = selection[id] ?? 0;
          const draft = drafts[id] ?? '';
          const isDeferred = deferred[id] === true;
          const isBusy = busy[id] === true;
          const task = interaction.taskId === null ? null : taskById[interaction.taskId] ?? null;
          const role = roleById[interaction.sourceSessionId] ?? null;
          const text = `${interaction.title} ${interaction.message ?? ''}`;
          const destructive = /删除|delete|git clean|移除|丢弃/i.test(text);
          const label = destructive ? t('inbox.label.deleteConfirm') : interaction.method === 'confirm' ? t('common.confirm') : t('inbox.label.question');
          const metaParts: string[] = [];
          if (task !== null && task.goal !== interaction.title) metaParts.push(task.goal);
          if (interaction.taskId !== null) metaParts.push(interaction.taskId);
          if (role !== null) metaParts.push(role);
          const waited = waitedText(interaction.createdAt, now, t);
          if (waited !== '') metaParts.push(t('inbox.waited', { duration: waited }));

          return (
            <article
              key={id}
              className={`col card v6p-question${destructive ? ' bad' : ''}${isDeferred ? ' deferred' : ''}`}
              tabIndex={0}
              role="group"
              aria-label={interaction.title}
              data-testid="v6-inbox-question"
              onKeyDown={(event) => {
                const target = event.target as HTMLElement | null;
                if (target !== null && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'BUTTON' || target.tagName === 'A' || target.tagName === 'SELECT')) return;
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setDeferred((previous) => ({ ...previous, [id]: true }));
                  return;
                }
                if (isDeferred) return;
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  submit(interaction);
                  return;
                }
                if (customMode) return;
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  if (rows.length === 0) return;
                  event.preventDefault();
                  setSelection((previous) => {
                    const current = previous[id] ?? 0;
                    const next = event.key === 'ArrowDown' ? current + 1 : current - 1;
                    return { ...previous, [id]: (next + rows.length) % rows.length };
                  });
                  return;
                }
                if (/^[1-9]$/.test(event.key)) {
                  const index = Number(event.key) - 1;
                  if (index < rows.length) {
                    event.preventDefault();
                    setSelection((previous) => ({ ...previous, [id]: index }));
                  }
                }
              }}
            >
              <div className="row v6p-qhead">
                <StateGlyph kind={destructive ? 'block' : 'decide'} size={14} />
                <span className="t12 b6">{label}</span>
                <span className="t12 f2 sp ell v6p-qmeta">{metaParts.join(' · ')}</span>
              </div>
              <div className="v6p-qtitle">{interaction.title}</div>
              {!isDeferred && interaction.message !== null && interaction.message !== '' && (
                destructive ? (
                  <div className="pre" style={{ whiteSpace: 'pre-wrap' }}>{interaction.message}</div>
                ) : (
                  <QuestionMessage text={interaction.message} className="v6p-qmessage" />
                )
              )}

              {isDeferred ? (
                <div className="row v6p-qactions">
                  <span className="t12 f3">{t('inbox.deferred')}</span>
                  <span className="sp" />
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => setDeferred((previous) => {
                      const next = { ...previous };
                      delete next[id];
                      return next;
                    })}
                  >
                    {t('inbox.answerNow')}
                  </button>
                  <button type="button" className="btn gh sm" onClick={() => onNavigate(chatHrefFor(projectId, interaction.sourceSessionId))}>
                    {t('inbox.openSession')}
                  </button>
                </div>
              ) : (
                <>
                  {rows.length > 0 && (
                    <div className="v6p-options">
                      {rows.map((row, index) => (
                        <button
                          key={`${row.label}-${String(index)}`}
                          type="button"
                          className={`opt v6p-option${customMode ? '' : selected === index ? ' on' : ''}`}
                          disabled={isBusy}
                          onClick={() => {
                            setCustom((previous) => {
                              const next = { ...previous };
                              delete next[id];
                              return next;
                            });
                            setSelection((previous) => ({ ...previous, [id]: index }));
                          }}
                        >
                          <span className="kbd">{index + 1}</span>
                          <span className="t13 b5">{row.label}</span>
                        </button>
                      ))}
                      {interaction.method !== 'confirm' && (
                        <button
                          type="button"
                          className={`opt v6p-option${customMode ? ' on' : ''}`}
                          disabled={isBusy}
                          onClick={() => setCustom((previous) => ({ ...previous, [id]: true }))}
                        >
                          <span className="kbd">{rows.length + 1}</span>
                          <span className="t13 b5">{t('inbox.custom')}</span>
                        </button>
                      )}
                    </div>
                  )}

                  {customMode && (
                    <div className="col v6p-custom">
                      <label className="fld">
                        <input
                          value={draft}
                          placeholder={interaction.placeholder ?? t('inbox.placeholder')}
                          aria-label={t('inbox.answerAria', { title: interaction.title })}
                          disabled={isBusy}
                          autoFocus={custom[id] === true && interaction.method === 'select'}
                          onChange={(event) => setDrafts((previous) => ({ ...previous, [id]: event.target.value }))}
                          onKeyDown={(event) => {
                            if (event.key === 'Escape') {
                              event.preventDefault();
                              setDeferred((previous) => ({ ...previous, [id]: true }));
                              return;
                            }
                            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                              event.preventDefault();
                              submit(interaction);
                            }
                          }}
                        />
                      </label>
                    </div>
                  )}

                  {errors[id] !== undefined && (
                    <div className="v6p-question-error" role="alert">
                      <StateGlyph kind="block" size={12} />
                      <span className="sp">{errors[id]}</span>
                    </div>
                  )}

                  <div className="row v6p-qactions">
                    <button
                      type="button"
                      className="btn pri sm"
                      disabled={isBusy || (customMode && draft.trim() === '')}
                      onClick={() => submit(interaction)}
                    >
                      {isBusy ? t('inbox.sending') : t('common.confirm')}
                    </button>
                    <button type="button" className="v6p-later" onClick={() => setDeferred((previous) => ({ ...previous, [id]: true }))}>
                      {t('inbox.later')}
                    </button>
                    <span className="sp" />
                    <button
                      type="button"
                      className="t12"
                      style={{ border: 0, background: 'transparent', textDecoration: 'underline', textUnderlineOffset: 2 }}
                      onClick={() => onNavigate(chatHrefFor(projectId, interaction.sourceSessionId))}
                    >
                      {t('inbox.openSession')}
                    </button>
                  </div>
                </>
              )}
            </article>
          );
        })}
      </div>

      {currentProject !== undefined && (currentProject.residualCount ?? 0) > 0 && (
        <div className="v6p-inbox-look">
          <span className="cap">{t('inbox.alsoLook')}</span>
          <button
            type="button"
            className="row card"
            style={{ padding: '10px 14px', textAlign: 'left' }}
            onClick={() => onNavigate(`/v6/workspace?project=${encodeURIComponent(projectId)}`)}
          >
            <StateGlyph kind="decide" size={13} />
            <span className="sp">
              {t('inbox.residual', { count: currentProject.residualCount ?? 0 })}
              {(currentProject.worktreeCount ?? 0) > 0 ? t('inbox.residualWorktrees', { count: currentProject.worktreeCount ?? 0 }) : ''}
            </span>
            <span className="t12 f2">{t('inbox.review')}</span>
          </button>
        </div>
      )}

      <span className="v6p-inbox-foot">
        {t('inbox.foot')}
      </span>
    </main>
  );
}

function chatHrefFor(projectId: string, sessionId: string): string {
  const params = new URLSearchParams();
  if (projectId !== '') params.set('project', projectId);
  if (sessionId !== '') params.set('session', sessionId);
  return `/v6${params.toString() === '' ? '' : `?${params.toString()}`}`;
}

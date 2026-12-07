import { useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useI18n, type Translate } from '../i18n/I18nProvider';
import type { ChiefSessionApi } from '../data/useSession';
import { ContextMeter } from './ContextMeter';
import type { WorkspaceApi } from '../data/useWorkspace';
import type { RpcClient } from '../data/rpc';
import type { PendingInteraction } from '../data/stream';
import type { TaskDetail } from '../data/slot';
import { buildChatRows } from './transcript';
import { TranscriptView } from './TranscriptView';
import { Composer } from './Composer';
import { InteractionCard } from './InteractionCard';
import { TaskLedger } from './TaskLedger';
import { TaskStrip } from './TaskStrip';
import { TaskLive } from './TaskLive';
import { WorktreeBadge } from './WorktreeBadge';
import { WorkingLine } from './WorkingLine';
import { MemberChat } from './MemberChat';
import { isTerminalStatus } from './task-view';
import { StateGlyph, Icon } from '../design/Icon';
import { echoOf } from './interaction-model';
import { useMarkdownFileLinks } from '../files/file-links';


export interface ChatScreenProps {
  readonly rpc: RpcClient;
  readonly projectId: string;
  readonly sessionId: string;
  readonly session: ChiefSessionApi;
  readonly workspace: WorkspaceApi;
  readonly onNavigate: (path: string) => void;
}

interface BacklogLite {
  readonly id: string;
  readonly title: string;
  readonly state: 'open' | 'done' | 'dropped';
  readonly ready: boolean;
  readonly openTasks?: readonly unknown[];
}

interface AnswerState {
  readonly busy: boolean;
  readonly echo: string | null;
  readonly error: string | null;
}

export function ChatScreen({ rpc, projectId, sessionId, session, workspace, onNavigate }: ChatScreenProps): JSX.Element {
  const { t } = useI18n();
  const row = workspace.sessions.find((entry) => entry.sessionId === sessionId) ?? null;
  const title = row?.title ?? titleOf(session, t);
  const revision = row?.revision ?? null;
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [ledgerOpen, setLedgerOpen] = useState(() => !window.matchMedia('(max-width: 1279px)').matches);
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 1279px)').matches);
  const [plan, setPlan] = useState<{ markdown: string; current: boolean } | null>(null);
  const [report, setReport] = useState<{ title: string; text: string } | null>(null);
  const [controlBusy, setControlBusy] = useState<'pause' | 'resume' | 'cancel' | null>(null);
  const [memberChat, setMemberChat] = useState<{
    readonly sessionId: string;
    readonly label: string;
    readonly phase: string;
    readonly expectedKind: string;
    readonly member: TaskDetail['members'][number];
  } | null>(null);
  const [questionsHidden, setQuestionsHidden] = useState(false);
  const [answers, setAnswers] = useState<Readonly<Record<string, AnswerState>>>({});
  const [atBottom, setAtBottom] = useState(true);
  const [seed, setSeed] = useState<string | null>(null);
  const [backlog, setBacklog] = useState<readonly BacklogLite[]>([]);
  const [recoveryFor, setRecoveryFor] = useState<string | null>(null);
  const [interrupted, setInterrupted] = useState<readonly { inputId: string; errorCode: string | null }[]>([]);
  const [pendingRecovery, setPendingRecovery] = useState<readonly string[]>([]);
  const [recoveryTaskId, setRecoveryTaskId] = useState<string | null>(null);
  const [recoveryDismissed, setRecoveryDismissed] = useState(false);
  const transcriptRef = useRef<HTMLDivElement | null>(null);
  /** Synchronous tail intent: scroll events and ResizeObserver callbacks must not race React state. */
  const followTailRef = useRef(true);
  const lastScrollTopRef = useRef(0);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1279px)');
    const update = (): void => {
      setNarrow(media.matches);
      if (media.matches) setLedgerOpen(false);
    };
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    try {
      const text = sessionStorage.getItem('v6.seed');
      if (text !== null) {
        setSeed(text);
        sessionStorage.removeItem('v6.seed');
      }
    } catch {
      // A blocked store is not a reason to lose the screen.
    }
  }, []);

  useEffect(() => {
    if (projectId === '') return;
    let cancelled = false;
    void rpc.call<{ items: readonly BacklogLite[] }>('backlog.list', { projectId, state: 'all', limit: 200 })
      .then((read) => { if (!cancelled) setBacklog(read.items.filter((item) => item.state === 'open' && item.ready).slice(0, 4)); })
      .catch(() => { if (!cancelled) setBacklog([]); });
    return () => { cancelled = true; };
  }, [rpc, projectId]);

  const task = session.slot.taskDetail;
  const projectRoot = workspace.project?.realPath ?? '';
  const openChatLink = useMarkdownFileLinks(projectId, projectRoot, null, onNavigate);
  const openTaskLink = useMarkdownFileLinks(projectId, projectRoot, task?.task.taskId ?? null, onNavigate);
  const openMember = (memberSessionId: string): void => {
    const member = task?.members.find((entry) => entry.sessionId === memberSessionId);
    if (member === undefined) return;
    setMemberChat({
      sessionId: member.sessionId,
      label: member.label,
      phase: member.phase,
      expectedKind: member.expectedKind,
      member,
    });
  };

  useEffect(() => {
    setMemberChat(null);
  }, [projectId, sessionId]);
  useEffect(() => {
    setPlan(null);
    setReport(null);
    if (task === null) return;
    let cancelled = false;
    void rpc.call<{ plan: { markdown: string; current: boolean } | null }>('task.get', { projectId, taskId: task.task.taskId, includePlan: true })
      .then((read) => { if (!cancelled) setPlan(read.plan ?? { markdown: '', current: false }); })
      .catch(() => { if (!cancelled) setPlan({ markdown: '', current: false }); });
    return () => { cancelled = true; };
  }, [rpc, projectId, task?.task.taskId, task?.task.revision]);

  useEffect(() => {
    setRecoveryFor(sessionId);
    setInterrupted([]);
    setPendingRecovery([]);
    setRecoveryTaskId(null);
    setRecoveryDismissed(false);
    if (projectId === '' || sessionId === '' || session.slot.busy !== 'idle') return;
    let cancelled = false;
    void rpc.call<{
      interruptedInputs: Array<{ inputId: string; errorCode: string | null }>;
      pendingInputs: Array<{ inputId: string; status: string }>;
      taskId: string | null;
    }>('session.recovery.inspect', { projectId, sessionId })
      .then((read) => {
        if (cancelled) return;
        setInterrupted(read.interruptedInputs);
        setPendingRecovery(read.pendingInputs.map((entry) => entry.inputId));
        setRecoveryTaskId(read.taskId);
      })
      .catch(() => {
        if (cancelled) return;
        setInterrupted([]);
        setPendingRecovery([]);
        setRecoveryTaskId(null);
      });
    return () => { cancelled = true; };
  }, [rpc, projectId, sessionId, session.slot.busy]);

  const rows = useMemo(() => buildChatRows(session.slot.items, t), [session.slot.items, t]);
  const pending = session.slot.pending.filter((interaction) => interaction.resolved !== true);
  const activeInteraction = pending[0] ?? null;
  const answer = activeInteraction === null ? undefined : answers[activeInteraction.interactionId];
  const lastUserText = useMemo(() => {
    for (let index = session.slot.items.length - 1; index >= 0; index -= 1) {
      const message = session.slot.items[index];
      if (message?.role !== 'user') continue;
      const text = message.content.map((block) => (block.type === 'text' ? block.text : '')).join('').trim();
      if (text !== '') return text;
    }
    return null;
  }, [session.slot.items]);

  const retryFailedInput = async (): Promise<void> => {
    if (lastUserText === null) {
      session.notify(t('chat.retryNoText'), 'error');
      return;
    }
    try {
      await session.submit(lastUserText);
    } catch (error) {
      session.notify(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const loadEarlier = async (): Promise<void> => {
    try {
      await session.loadEarlier(session.slot.items[0]?.entryId ?? '');
    } catch (error) {
      session.notify(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  useEffect(() => {
    if (activeInteraction === null) setQuestionsHidden(false);
  }, [activeInteraction?.interactionId]);

  // A new session starts at its tail; the previous session's manual scroll position must not leak.
  useLayoutEffect(() => {
    followTailRef.current = true;
    lastScrollTopRef.current = 0;
    setAtBottom(true);
    const element = transcriptRef.current;
    if (element !== null) element.scrollTop = element.scrollHeight;
  }, [projectId, sessionId]);

  const followTail = (behavior: ScrollBehavior = 'auto'): void => {
    followTailRef.current = true;
    setAtBottom(true);
    const element = transcriptRef.current;
    if (element === null) return;
    if (behavior === 'smooth') element.scrollTo({ top: element.scrollHeight, behavior });
    else element.scrollTop = element.scrollHeight;
    lastScrollTopRef.current = element.scrollTop;
  };

  // Streaming text grows inside one row, so rows.length alone never changes. A layout effect
  // follows every committed row update before paint; the observer below catches async growth
  // (images, Markdown layout) and container resizes from the composer/question panel.
  useLayoutEffect(() => {
    if (!followTailRef.current) return;
    const element = transcriptRef.current;
    if (element === null) return;
    element.scrollTop = element.scrollHeight;
    lastScrollTopRef.current = element.scrollTop;
  }, [rows, session.slot.pending.length, session.slot.busy]);

  useEffect(() => {
    const element = transcriptRef.current;
    const inner = element?.firstElementChild;
    if (element === null || inner === null || inner === undefined) return;
    const observer = new ResizeObserver(() => {
      if (!followTailRef.current) return;
      element.scrollTop = element.scrollHeight;
      lastScrollTopRef.current = element.scrollTop;
    });
    observer.observe(element);
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);

  const openTask = async (taskId: string): Promise<void> => {
    const detail = await session.refreshTask(taskId);
    if (detail === null) {
      session.notify(t('chat.taskUnreadable'), 'error');
      return;
    }
    setLedgerOpen(true);
  };

  const loadReport = async (resultId: string): Promise<void> => {
    const detail = task;
    if (detail === null) return;
    const result = detail.results.find((entry) => entry.resultId === resultId);
    try {
      const read = await rpc.call<{ text: string }>('task.report.get', { projectId, taskId: detail.task.taskId, resultId });
      setReport({ title: result?.summary ?? result?.label ?? result?.kind ?? t('task.report'), text: read.text });
    } catch (error) {
      session.notify(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const control = async (command: 'pause' | 'resume' | 'cancel'): Promise<void> => {
    if (task === null) return;
    setControlBusy(command);
    try {
      await rpc.call('task.control', { projectId, taskId: task.task.taskId, expectedRevision: task.task.revision, command });
      await session.refreshTask(task.task.taskId);
    } catch (error) {
      session.notify(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setControlBusy(null);
    }
  };

  const answerQuestion = async (interaction: PendingInteraction, response: unknown): Promise<void> => {
    setAnswers((current) => ({ ...current, [interaction.interactionId]: { busy: true, echo: null, error: null } }));
    try {
      await session.respond(interaction, response);
      setAnswers((current) => ({ ...current, [interaction.interactionId]: { busy: false, echo: echoOf(response), error: null } }));
      session.notify(t('chat.answerReceived'), 'success');
    } catch (error) {
      setAnswers((current) => ({ ...current, [interaction.interactionId]: { busy: false, echo: null, error: error instanceof Error ? error.message : String(error) } }));
    }
  };

  const rename = async (next: string): Promise<void> => {
    if (revision === null) return;
    try {
      const result = await rpc.call<{ sessionId: string; title: string | null; revision: number }>('session.rename', {
        projectId,
        sessionId,
        expectedRevision: revision,
        title: next,
      });
      workspace.applySessionRename(result.sessionId, result.title, result.revision);
      setEditingTitle(false);
    } catch (error) {
      session.notify(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const fork = async (): Promise<void> => {
    try {
      const forked = await rpc.call<{ sessionId: string }>('session.fork', { projectId, sessionId });
      await workspace.refreshSessions();
      workspace.selectSession(forked.sessionId);
    } catch (error) {
      session.notify(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const empty = rows.length === 0 && session.slot.items.length === 0 && session.slot.pendingEcho === null && session.status === 'connected';
  const context = session.slot.context;
  const model = session.config?.modelId ?? t('chat.unknownModel');
  const terminal = task !== null && isTerminalStatus(task.task.status);
  const memberChatMember = memberChat === null
    ? undefined
    : task?.members.find((entry) => entry.sessionId === memberChat.sessionId) ?? memberChat.member;

  return (
    <>
      <main className="col sp" style={{ minWidth: 0, minHeight: 0 }} data-testid="v6-chat">

      <header className="hd" data-testid="v6-chat-header">
        {editingTitle ? (
          <input
            className="inp"
            style={{ height: 28, minWidth: 200, maxWidth: 420 }}
            autoFocus
            value={titleDraft}
            maxLength={60}
            aria-label={t('chat.sessionName')}
            onChange={(event) => setTitleDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Enter') { event.preventDefault(); void rename(titleDraft); }
              if (event.key === 'Escape') { event.preventDefault(); setEditingTitle(false); }
            }}
            onBlur={() => setEditingTitle(false)}
          />
        ) : (
          <span className="b6 ell chat-title">{title}</span>
        )}
        {!editingTitle && (
          <button type="button" className="btn gh ic sm chat-rename" aria-label={t('chat.rename')} title={t('chat.rename')} onClick={() => { setTitleDraft(title); setEditingTitle(true); }}>
            <Icon name="edit" size={13} />
          </button>
        )}
        <button type="button" className="btn gh ic sm chat-fork" aria-label={t('chat.forkAria')} title={t('chat.fork')} onClick={() => void fork()}>
          <Icon name="branch" size={13} />
        </button>
        <WorktreeBadge
          task={task?.task ?? null}
          onOpen={() => onNavigate(`/v6/workspace?project=${encodeURIComponent(projectId)}`)}
        />
        <span className="sp" />
        <span className="chat-context">
          <ContextMeter
            key={sessionId}
            model={model}
            context={context}
            activity={session.slot.busy}
            compacting={session.slot.compacting}
            onCompact={session.compact}
          />
        </span>
        <button type="button" className="btn sm" aria-pressed={ledgerOpen} onClick={() => setLedgerOpen((value) => !value)} data-testid="v6-ledger-button">
          <Icon name="ledger" size={14} />
          <span className="chat-ledger-label">{t('task.ledgerShort')}</span>
        </button>
      </header>

      {session.status !== 'connected' && session.status !== 'idle' && (
        <div className="chat-banner" data-testid="v6-connection-banner">
          <StateGlyph kind="paused" />
          <div className="col sp" style={{ gap: 2 }}>
            <span className="b6">{session.status === 'offline' ? t('chat.connection.lost') : t('chat.connection.reconnecting')}</span>
            <span className="t12 f2">{session.status === 'offline' ? t('chat.connection.offlineNote') : t('chat.connection.reconnectNote')}</span>
          </div>
          <button type="button" className="btn sm" onClick={session.retry}>{t('chat.connection.retry')}</button>
        </div>
      )}
      {recoveryFor === sessionId && !recoveryDismissed && (interrupted.length > 0 || pendingRecovery.length > 0) && (
        <div className="chat-banner dec" data-testid="v6-interrupted-banner">
          <StateGlyph kind="paused" />
          <div className="col sp" style={{ gap: 2 }}>
            <span className="b6">{t('chat.recovery.title')}</span>
            <span className="t12 f2">
              {recoveryTaskId !== null ? t('chat.recovery.task', { id: recoveryTaskId }) : ''}
              {interrupted.length > 0 ? (interrupted.length === 1 ? t('chat.recovery.interruptedOne', { ids: interrupted[0]?.inputId ?? '' }) : t('chat.recovery.interrupted', { count: interrupted.length, ids: interrupted.map((entry) => entry.inputId).join(', ') })) : ''}
              {pendingRecovery.length > 0 ? (pendingRecovery.length === 1 ? t('chat.recovery.pendingOne', { ids: pendingRecovery[0] ?? '' }) : t('chat.recovery.pending', { count: pendingRecovery.length, ids: pendingRecovery.join(', ') })) : ''}
              {t('chat.recovery.note')}
            </span>
          </div>
          <button
            type="button"
            className="btn pri sm"
            onClick={() => setSeed(t('chat.recovery.seed', { details: `${recoveryTaskId !== null ? t('chat.recovery.seedTask', { id: recoveryTaskId }) : ''}${interrupted.map((entry) => entry.inputId).join(', ')}${pendingRecovery.length > 0 ? t('chat.recovery.seedPending', { ids: pendingRecovery.join(', ') }) : ''}` }))}
          >
            {t('chat.recovery.askChief')}
          </button>
          <button type="button" className="btn sm" onClick={() => setRecoveryDismissed(true)}>{t('chat.dismiss')}</button>
        </div>
      )}
      {session.slot.inputError !== null && (
        <InputErrorBanner error={session.slot.inputError} onSettings={() => onNavigate(`/v6/settings/models?project=${encodeURIComponent(projectId)}`)} onRetry={() => void retryFailedInput()} />
      )}
      {session.blocked !== null && (
        <div className="chat-banner dec" data-testid="v6-blocked-banner">
          <StateGlyph kind="decide" />
          <div className="col sp" style={{ gap: 2 }}>
            <span className="b6 c-dec">{session.blocked.code}</span>
            <span className="t12 f2">{session.blocked.detail}</span>
          </div>
          <button type="button" className="btn sm" onClick={session.dismissBlocked}>{t('chat.dismiss')}</button>
        </div>
      )}
      {session.historyProblems.length > 0 && (
        <div className="chat-banner" data-testid="v6-history-problems">
          <StateGlyph kind="paused" />
          <div className="col sp">
            <span className="b6">{t('chat.historyProblems')}</span>
            <span className="t12 f2">{session.historyProblems.join(t('chat.sentenceSeparator'))}</span>
          </div>
        </div>
      )}
      {task !== null && !terminal && (
        <TaskStrip
          detail={task}
          pendingQuestions={pending.length}
          onOpen={() => setLedgerOpen(true)}
          onPause={() => void control('pause')}
          onResume={() => void control('resume')}
          pending={controlBusy}
        />
      )}


      <div className="chat-main" style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
        <div className="transcript" ref={transcriptRef} onScroll={() => {
          const element = transcriptRef.current;
          if (element === null) return;
          const top = element.scrollTop;
          const gap = element.scrollHeight - top - element.clientHeight;
          const atTail = gap < 40;
          /*
           * A scroll event is not always the reader's hand. When a session switch installs a
           * shorter snapshot, the browser clamps scrollTop to the new maximum; when the new
           * content is short that clamp lands at 0 while the previous session was at its tail.
           * Reading that as "scrolled up" released the follow and left the pill pinned above the
           * real tail. Only a move that ends ABOVE the end is an upward gesture; a clamp that
           * lands exactly at the end keeps following. A downward move into the near-tail range
           * re-engages, as the previous near-bottom rule did.
           */
          const atEnd = gap < 1;
          const goingUp = top < lastScrollTopRef.current - 1;
          const goingDown = top > lastScrollTopRef.current + 1;
          if (goingUp && !atEnd) followTailRef.current = false;
          else if (atEnd || (goingDown && atTail)) followTailRef.current = true;
          lastScrollTopRef.current = top;
          setAtBottom(atTail && followTailRef.current);
        }}>
          <div className="transcript-inner">
            {session.slot.hasEarlier && (
              <button type="button" className="btn sm" onClick={() => void loadEarlier()}>{t('chat.loadEarlier')}</button>
            )}
            {empty ? <EmptyChat backlog={backlog} taskBusy={task !== null} onSeed={setSeed} /> : <TranscriptView rows={rows} queued={session.slot.queuedInputs} pendingEcho={session.slot.pendingEcho} onCancelQueued={(inputId) => void session.cancelQueuedInput(inputId)} onOpenTask={(taskId) => void openTask(taskId)} onLink={openChatLink} />}
            <WorkingLine busy={session.slot.busy} />
            {task !== null && <TaskLive detail={task} pendingQuestions={pending.length} onOpen={() => setLedgerOpen(true)} onOpenMember={openMember} />}
            {!atBottom && (
              <button type="button" className="scroll-latest" onClick={() => followTail('smooth')}>{t('chat.backToLatest')}</button>
            )}
            <div />
          </div>
        </div>

        {(questionsHidden && pending.length > 0) ? (
          <div className="composer-area" style={{ paddingBottom: 0 }}>
            <div className="composer-inner">
              <button type="button" className="card row" style={{ padding: '9px 12px', width: '100%', textAlign: 'left' }} onClick={() => setQuestionsHidden(false)}>
                <StateGlyph kind="decide" />
                <span className="t13 f2 sp">{pending.length === 1 ? t('chat.questions.hiddenOne') : t('chat.questions.hidden', { count: pending.length })}</span>
                <span className="t12 f3">{t('chat.questions.expand')}</span>
              </button>
            </div>
          </div>
        ) : activeInteraction !== null ? (
          <div className="composer-area" style={{ paddingBottom: 0 }}>
            <div className="composer-inner" data-testid="question-panel-wrap">
              <InteractionCard
                interaction={activeInteraction}
                sourceLabel={activeInteraction.taskId === null ? t('chat.fromChief') : t('chat.fromMember', { taskId: activeInteraction.taskId })}
                busy={answer?.busy === true}
                doneEcho={answer?.echo ?? null}
                onAnswer={answerQuestion}
                onLink={openChatLink}
                onLater={() => setQuestionsHidden(true)}
              />
              {answer?.error !== null && answer?.error !== undefined && <div className="err t12" style={{ marginTop: 4 }}>{answer.error}</div>}
              {pending.length > 1 && <div className="t12 f3" style={{ marginTop: 4 }}>{t('chat.questions.more', { count: pending.length - 1 })}</div>}
            </div>
          </div>
        ) : null}

        <div className="composer-area">
          <div className="composer-inner">
            <Composer
              busy={session.slot.busy}
              disabled={session.status !== 'connected' || !session.streamReady}
              seed={seed}
              onSeed={(inserted) => {
                setSeed(null);
                session.notify(inserted ? t('chat.seed.inserted') : t('chat.seed.kept'), inserted ? 'success' : 'info');
              }}
              onSubmit={async (text, attachments) => {
                followTail();
                try {
                  await session.submit(text, attachments);
                } catch (error) {
                  session.notify(error instanceof Error ? error.message : String(error), 'error');
                  throw error;
                }
              }}
              onUpload={session.upload}
              onStop={async () => {
                try {
                  await session.stop();
                } catch (error) {
                  session.notify(error instanceof Error ? error.message : String(error), 'error');
                }
              }}
            />
          </div>
        </div>
      </div>

      </main>
      {ledgerOpen && (
        narrow ? (
          <div className="ledger-overlay" onClick={() => setLedgerOpen(false)}>
            <div className="ledger-sheet" onClick={(event) => event.stopPropagation()} style={{ height: '100%', marginLeft: 'auto' }}>
              {task === null ? <EmptyLedger onClose={() => setLedgerOpen(false)} /> : <TaskLedger detail={task} pendingQuestions={pending.length} plan={plan} report={report} onClose={() => setLedgerOpen(false)} onOpenMember={openMember} onLoadPlan={() => void loadPlan(rpc, projectId, task, setPlan)} onLoadReport={(resultId) => void loadReport(resultId)} onControl={(command) => void control(command)} controlBusy={controlBusy} onLink={openTaskLink} />}
            </div>
          </div>
        ) : task === null ? (
          <EmptyLedger />
        ) : (
          <TaskLedger detail={task} pendingQuestions={pending.length} plan={plan} report={report} onOpenMember={openMember} onLoadPlan={() => void loadPlan(rpc, projectId, task, setPlan)} onLoadReport={(resultId) => void loadReport(resultId)} onControl={(command) => void control(command)} controlBusy={controlBusy} onLink={openTaskLink} />
        )
      )}
      {memberChat !== null && (
        <MemberChat
          rpc={rpc}
          projectId={projectId}
          sessionId={memberChat.sessionId}
          label={memberChatMember?.label ?? memberChat.label}
          phase={memberChatMember?.phase ?? memberChat.phase}
          expectedKind={memberChatMember?.expectedKind ?? memberChat.expectedKind}
          member={memberChatMember}
          onClose={() => setMemberChat(null)}
          onLink={openTaskLink}
        />
      )}
    </>
  );

}

async function loadPlan(rpc: RpcClient, projectId: string, task: TaskDetail, setPlan: (value: { markdown: string; current: boolean } | null) => void): Promise<void> {
  try {
    const read = await rpc.call<{ plan: { markdown: string; current: boolean } | null }>('task.get', { projectId, taskId: task.task.taskId, includePlan: true });
    setPlan(read.plan ?? { markdown: '', current: false });
  } catch {
    setPlan({ markdown: '', current: false });
  }
}

function titleOf(session: ChiefSessionApi, t: Translate): string {
  for (const message of session.slot.items) {
    if (message.role !== 'user') continue;
    const text = message.content.map((block) => (block.type === 'text' ? block.text : '')).join('').trim();
    if (text !== '') return text.length > 60 ? `${text.slice(0, 59)}…` : text;
  }
  return t('chat.newSession');
}

function InputErrorBanner({ error, onSettings, onRetry }: { error: NonNullable<ChiefSessionApi['slot']['inputError']>; onSettings: () => void; onRetry: () => void }): JSX.Element {
  const { t } = useI18n();
  const kind = classifyError(error.code, t);
  return (
    <div className="chat-banner err" data-testid="v6-input-error">
      <StateGlyph kind="block" />
      <div className="col sp" style={{ gap: 3 }}>
        <span className="b6 c-bad">{t('chat.runFailed', { title: kind.title })}</span>
        <span className="t13">{kind.copy}</span>
        {'message' in error && error.message !== '' && <span className="t12 f2 ell" title={error.message}>{t('chat.providerRaw')}{error.message}</span>}
      </div>
      <button type="button" className="btn sm" onClick={onSettings}>{t('chat.modelSettings')}</button>
      <button type="button" className="btn pri sm" onClick={onRetry}>{t('common.retry')}</button>
    </div>
  );
}

function classifyError(code: string, t: Translate): { title: string; copy: string } {
  switch (code) {
    case 'MODEL_UNAVAILABLE': return { title: t('chat.error.modelUnavailable.title'), copy: t('chat.error.modelUnavailable.copy') };
    case 'MODEL_RATE_LIMITED': return { title: t('chat.error.rateLimited.title'), copy: t('chat.error.rateLimited.copy') };
    case 'MODEL_ERROR': return { title: t('chat.error.modelFailed.title'), copy: t('chat.error.modelFailed.copy') };
    case 'INVALID_ARGUMENT': return { title: t('chat.error.invalidArgument.title'), copy: t('chat.error.invalidArgument.copy') };
    case 'TASK_BUSY': return { title: t('chat.error.taskBusy.title'), copy: t('chat.error.taskBusy.copy') };
    default: return { title: t('chat.error.incomplete.title'), copy: t('chat.error.incomplete.copy') };
  }
}

function EmptyLedger({ onClose }: { onClose?: () => void }): JSX.Element {
  const { t } = useI18n();
  return (
    <aside className="ledger" aria-label={t('task.ledger')}>
      {onClose !== undefined && <button type="button" className="btn gh sm ledger-close" onClick={onClose} aria-label={t('task.ledgerClose')}><Icon name="close" size={13} /></button>}
      <div className="col" style={{ alignItems: 'center', justifyContent: 'center', height: '100%', gap: 10, padding: 24, textAlign: 'center' }}>
        <span className="t20 b6">{t('task.empty.title')}</span>
        <span className="t13 f2" style={{ maxWidth: 260 }}>{t('task.empty.copy')}</span>
      </div>
    </aside>
  );
}

function EmptyChat({ backlog, taskBusy, onSeed }: { backlog: readonly BacklogLite[]; taskBusy: boolean; onSeed: (value: string) => void }): JSX.Element {
  const { t } = useI18n();
  const examples: ReadonlyArray<readonly [string, string]> = [
    [t('chat.empty.discussExample'), t('chat.empty.discussNote')],
    [t('chat.empty.noteExample'), t('chat.empty.noteNote')],
    [t('chat.empty.designExample'), t('chat.empty.designNote')],
    [t('chat.empty.implementExample'), t('chat.empty.implementNote')],
  ];
  return (
    <div className="col" style={{ gap: 18, maxWidth: 560, paddingBottom: 20 }}>
      <span className="t28 b6">{t('chat.empty.title')}</span>
      <span className="f2">{t('chat.empty.copy')}</span>
      <div className="col" style={{ gap: 8 }}>
        {examples.map(([text, note]) => (
          <div key={text} className="row card" style={{ padding: '11px 14px', gap: 12 }}>
            <StateGlyph kind="idle" size={14} />
            <span className="b5 sp">{text}</span>
            <span className="t13 f2">{note}</span>
          </div>
        ))}
      </div>
      {backlog.length > 0 && (
        <div className="col" style={{ gap: 6 }}>
          <span className="cap">{t('chat.empty.readyBacklog')}</span>
          {backlog.map((item) => (
            <button key={item.id} type="button" className="row card t13" style={{ padding: '8px 12px', width: '100%', textAlign: 'left' }} onClick={() => onSeed(t('chat.seed.implement', { id: item.id }))}>
              <span className="mono t11">{item.id}</span>
              <span className="sp ell">{item.title}</span>
              <span className="t12 f2">{t('chat.empty.prefill', { id: item.id })}</span>
            </button>
          ))}
        </div>
      )}
      {taskBusy && <span className="t12 f3">{t('chat.empty.busy')}</span>}
    </div>
  );
}



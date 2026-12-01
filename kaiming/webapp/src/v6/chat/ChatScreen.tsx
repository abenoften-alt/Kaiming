import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { ChiefSessionApi } from '../data/useSession';
import { compactOutcome, tokenShort } from './compact';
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
  const row = workspace.sessions.find((entry) => entry.sessionId === sessionId) ?? null;
  const title = row?.title ?? titleOf(session);
  const revision = row?.revision ?? null;
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [ledgerOpen, setLedgerOpen] = useState(() => !window.matchMedia('(max-width: 1279px)').matches);
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 1279px)').matches);
  const [plan, setPlan] = useState<{ markdown: string; current: boolean } | null>(null);
  const [report, setReport] = useState<{ title: string; text: string } | null>(null);
  const [controlBusy, setControlBusy] = useState<'pause' | 'resume' | 'cancel' | null>(null);
  const [compactBusy, setCompactBusy] = useState(false);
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

  const rows = useMemo(() => buildChatRows(session.slot.items), [session.slot.items]);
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
      session.notify('这次失败没有可重试的文本输入，请重新输入。', 'error');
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

  useEffect(() => {
    if (!atBottom) return;
    const element = transcriptRef.current;
    if (element === null) return;
    element.scrollTop = element.scrollHeight;
  }, [rows.length, session.slot.pending.length, session.slot.busy, atBottom]);

  const openTask = async (taskId: string): Promise<void> => {
    const detail = await session.refreshTask(taskId);
    if (detail === null) {
      session.notify('这个 Task 读取不到。', 'error');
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
      setReport({ title: result?.summary ?? result?.label ?? result?.kind ?? '报告', text: read.text });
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
      session.notify('答复已收到。', 'success');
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

  const compactNow = async (): Promise<void> => {
    if (compactBusy) return;
    setCompactBusy(true);
    try {
      const result = await session.compact();
      session.notify(compactOutcome(result), result.status === 'failed' ? 'error' : result.status === 'compacted' || result.status === 'nothing' ? 'success' : 'info');
    } catch (error) {
      session.notify(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setCompactBusy(false);
    }
  };

  const empty = rows.length === 0 && session.slot.items.length === 0 && session.slot.pendingEcho === null && session.status === 'connected';
  const context = session.slot.context;
  const contextLive = context !== null && context.live;
  const compactRunning = session.slot.busy === 'processing' || session.slot.busy === 'stopping';
  const compactPending = compactBusy || session.slot.compacting;
  const compactDisabled = !contextLive || compactRunning || compactPending;
  const compactReason = !contextLive
    ? '本进程没有这个会话实例，不能压缩'
    : compactRunning
      ? '会话正在运行，停止后才能压缩'
      : compactPending
        ? '正在压缩'
        : '立即压缩上下文';
  const model = session.config?.modelId ?? '未知模型';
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
            aria-label="会话名称"
            onChange={(event) => setTitleDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Enter') { event.preventDefault(); void rename(titleDraft); }
              if (event.key === 'Escape') { event.preventDefault(); setEditingTitle(false); }
            }}
            onBlur={() => setEditingTitle(false)}
          />
        ) : (
          <span className="b6 ell">{title}</span>
        )}
        {!editingTitle && (
          <button type="button" className="btn gh ic sm" aria-label="改名" title="改名" onClick={() => { setTitleDraft(title); setEditingTitle(true); }}>
            <Icon name="edit" size={13} />
          </button>
        )}
        <button type="button" className="btn gh ic sm" aria-label="分支这个会话" title="分支" onClick={() => void fork()}>
          <Icon name="branch" size={13} />
        </button>
        <span className="sp" />
        <TokenChip model={model} context={context} />
        <button
          type="button"
          className="btn gh sm"
          disabled={compactDisabled}
          title={compactReason}
          onClick={() => void compactNow()}
          data-testid="v6-compact"
        >
          {compactPending ? '压缩中…' : '压缩'}
        </button>
        <button type="button" className="btn sm" aria-pressed={ledgerOpen} onClick={() => setLedgerOpen((value) => !value)} data-testid="v6-ledger-button">
          <Icon name="ledger" size={14} />
          账本
        </button>
      </header>

      {session.status !== 'connected' && session.status !== 'idle' && (
        <div className="chat-banner" data-testid="v6-connection-banner">
          <StateGlyph kind="paused" />
          <div className="col sp" style={{ gap: 2 }}>
            <span className="b6">{session.status === 'offline' ? '连接断开' : '正在重连'}</span>
            <span className="t12 f2">{session.status === 'offline' ? '工作可能仍在继续，重新连接后以服务端状态为准。' : '正在重新读取会话与事件。'}</span>
          </div>
          <button type="button" className="btn sm" onClick={session.retry}>重连</button>
        </div>
      )}
      {recoveryFor === sessionId && !recoveryDismissed && (interrupted.length > 0 || pendingRecovery.length > 0) && (
        <div className="chat-banner dec" data-testid="v6-interrupted-banner">
          <StateGlyph kind="paused" />
          <div className="col sp" style={{ gap: 2 }}>
            <span className="b6">恢复检查</span>
            <span className="t12 f2">
              {recoveryTaskId !== null ? `关联 ${recoveryTaskId}。` : ''}
              {interrupted.length > 0 ? `${interrupted.length} 条输入已中断：${interrupted.map((entry) => entry.inputId).join(', ')}。` : ''}
              {pendingRecovery.length > 0 ? `${pendingRecovery.length} 条输入未停稳：${pendingRecovery.join(', ')}。` : ''}
              关闭页面不会丢失记录；继续工作前请先让主管核对状态。
            </span>
          </div>
          <button
            type="button"
            className="btn pri sm"
            onClick={() => setSeed(`请先核对以下恢复状态，再继续：${recoveryTaskId !== null ? `Task ${recoveryTaskId}；` : ''}${interrupted.map((entry) => entry.inputId).join(', ')}${pendingRecovery.length > 0 ? `；未停稳 ${pendingRecovery.join(', ')}` : ''}`)}
          >
            让主管核对
          </button>
          <button type="button" className="btn sm" onClick={() => setRecoveryDismissed(true)}>知道了</button>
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
          <button type="button" className="btn sm" onClick={session.dismissBlocked}>知道了</button>
        </div>
      )}
      {session.historyProblems.length > 0 && (
        <div className="chat-banner" data-testid="v6-history-problems">
          <StateGlyph kind="paused" />
          <div className="col sp">
            <span className="b6">历史读取有警告</span>
            <span className="t12 f2">{session.historyProblems.join('；')}</span>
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
          setAtBottom(element.scrollHeight - element.scrollTop - element.clientHeight < 40);
        }}>
          <div className="transcript-inner">
            {session.slot.hasEarlier && (
              <button type="button" className="btn sm" onClick={() => void loadEarlier()}>加载更早</button>
            )}
            {empty ? <EmptyChat backlog={backlog} taskBusy={task !== null} onSeed={setSeed} /> : <TranscriptView rows={rows} queued={session.slot.queuedInputs} pendingEcho={session.slot.pendingEcho} onCancelQueued={(inputId) => void session.cancelQueuedInput(inputId)} onOpenTask={(taskId) => void openTask(taskId)} onLink={openChatLink} />}
            {task !== null && <TaskLive detail={task} pendingQuestions={pending.length} onOpen={() => setLedgerOpen(true)} onOpenMember={openMember} />}
            <WorkingLine busy={session.slot.busy} />
            {!atBottom && (
              <button type="button" className="scroll-latest" onClick={() => {
                setAtBottom(true);
                transcriptRef.current?.scrollTo({ top: transcriptRef.current.scrollHeight, behavior: 'smooth' });
              }}>回到最新</button>
            )}
            <div />
          </div>
        </div>

        {(questionsHidden && pending.length > 0) ? (
          <div className="composer-area" style={{ paddingBottom: 0 }}>
            <div className="composer-inner">
              <button type="button" className="card row" style={{ padding: '9px 12px', width: '100%', textAlign: 'left' }} onClick={() => setQuestionsHidden(false)}>
                <StateGlyph kind="decide" />
                <span className="t13 f2 sp">{pending.length} 个问题需要你回答，工作暂停在这里。</span>
                <span className="t12 f3">展开</span>
              </button>
            </div>
          </div>
        ) : activeInteraction !== null ? (
          <div className="composer-area" style={{ paddingBottom: 0 }}>
            <div className="composer-inner" data-testid="question-panel-wrap">
              <InteractionCard
                interaction={activeInteraction}
                sourceLabel={activeInteraction.taskId === null ? '来自主管' : `来自成员 · ${activeInteraction.taskId}`}
                busy={answer?.busy === true}
                doneEcho={answer?.echo ?? null}
                onAnswer={answerQuestion}
                onLater={() => setQuestionsHidden(true)}
              />
              {answer?.error !== null && answer?.error !== undefined && <div className="err t12" style={{ marginTop: 4 }}>{answer.error}</div>}
              {pending.length > 1 && <div className="t12 f3" style={{ marginTop: 4 }}>还有 {pending.length - 1} 个问题，先回答上面的。</div>}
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
                session.notify(inserted ? '已放入输入框，未发送。' : '输入框已有内容，未覆盖。', inserted ? 'success' : 'info');
              }}
              onSubmit={async (text, attachments) => {
                setAtBottom(true);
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
            <div onClick={(event) => event.stopPropagation()} style={{ width: 'min(364px, calc(100vw - 24px))', height: '100%', marginLeft: 'auto' }}>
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

function titleOf(session: ChiefSessionApi): string {
  for (const message of session.slot.items) {
    if (message.role !== 'user') continue;
    const text = message.content.map((block) => (block.type === 'text' ? block.text : '')).join('').trim();
    if (text !== '') return text.length > 60 ? `${text.slice(0, 59)}…` : text;
  }
  return '新会话';
}

function TokenChip({ model, context }: { model: string; context: ChiefSessionApi['slot']['context'] }): JSX.Element {
  if (context === null) {
    return <span className="chip" title="占用未知"><span className="mono t11">{model}</span><span className="mono t11">占用未知</span></span>;
  }
  const window = tokenShort(context.contextWindow);
  const used = context.tokens === null ? '—' : tokenShort(context.tokens);
  const percent = context.percent;
  const color = percent === null ? 'var(--f3)' : percent >= 90 ? 'var(--bad)' : percent >= 70 ? 'var(--dec)' : 'var(--run)';
  const percentLabel = percent === null ? '' : ` · ${Math.round(percent)}%`;
  const bar = percent === null ? 0 : Math.min(100, Math.max(0, Math.round(percent)));
  return (
    <span className="chip" title={context.live ? '占用是对下一次请求的估算' : '本进程没有该会话实例'}>
      <span className="mono t11">{model}</span>
      {percent !== null && <span style={{ width: 36, height: 4, borderRadius: 2, background: 'var(--in)', overflow: 'hidden', display: 'inline-block' }}><span style={{ display: 'block', width: `${String(bar)}%`, height: '100%', background: color }} /></span>}
      <span className="mono t11">{used} / {window}{percentLabel}</span>
    </span>
  );
}

function InputErrorBanner({ error, onSettings, onRetry }: { error: NonNullable<ChiefSessionApi['slot']['inputError']>; onSettings: () => void; onRetry: () => void }): JSX.Element {
  const kind = classifyError(error.code);
  return (
    <div className="chat-banner err" data-testid="v6-input-error">
      <StateGlyph kind="block" />
      <div className="col sp" style={{ gap: 3 }}>
        <span className="b6 c-bad">运行失败 · {kind.title}</span>
        <span className="t13">{kind.copy}</span>
        {'message' in error && error.message !== '' && <span className="t12 f2 ell" title={error.message}>服务商原文：{error.message}</span>}
      </div>
      <button type="button" className="btn sm" onClick={onSettings}>去模型设置</button>
      <button type="button" className="btn pri sm" onClick={onRetry}>重试</button>
    </div>
  );
}

function classifyError(code: string): { title: string; copy: string } {
  switch (code) {
    case 'MODEL_UNAVAILABLE': return { title: '当前模型不可用', copy: '请检查服务商余额，或在设置里换一个模型。' };
    case 'MODEL_RATE_LIMITED': return { title: '模型额度或限流', copy: '请稍后重试，或在设置里换一个模型。这条消息没有被执行。' };
    case 'MODEL_ERROR': return { title: '模型运行失败', copy: '请检查服务商余额，或在设置里换一个模型。' };
    case 'INVALID_ARGUMENT': return { title: '请求参数不合法', copy: '请检查输入或重试。' };
    case 'TASK_BUSY': return { title: '当前 Task 仍在推进', copy: '请等待或暂停后继续。' };
    default: return { title: '运行没有完成', copy: '这条消息没有被执行，重试不会重复执行任何操作。' };
  }
}

function EmptyLedger({ onClose }: { onClose?: () => void }): JSX.Element {
  return (
    <aside className="ledger" aria-label="Task 账本">
      {onClose !== undefined && <button type="button" className="btn gh sm ledger-close" onClick={onClose} aria-label="关闭 Task 账本"><Icon name="close" size={13} /></button>}
      <div className="col" style={{ alignItems: 'center', justifyContent: 'center', height: '100%', gap: 10, padding: 24, textAlign: 'center' }}>
        <span className="t20 b6">还没有 Task</span>
        <span className="t13 f2" style={{ maxWidth: 260 }}>讨论不产生 Task。开始实施或设计后，Task 的进展、Plan 和报告会出现在这里。</span>
      </div>
    </aside>
  );
}

function EmptyChat({ backlog, taskBusy, onSeed }: { backlog: readonly BacklogLite[]; taskBusy: boolean; onSeed: (value: string) => void }): JSX.Element {
  return (
    <div className="col" style={{ gap: 18, maxWidth: 560, paddingBottom: 20 }}>
      <span className="t28 b6">想到哪说到哪。</span>
      <span className="f2">主管先陪你讨论。只有你明确开口，它才会记待办或开始交付。</span>
      <div className="col" style={{ gap: 8 }}>
        {[
          ['“先聊聊有没有必要”', '只讨论'],
          ['“记下来”', '记一条待办，不开工'],
          ['“先设计”', '建设计 Task，出规格和切片'],
          ['“实施 B-41”', '建实施 Task，进入交付'],
        ].map(([text, note]) => (
          <div key={text} className="row card" style={{ padding: '11px 14px', gap: 12 }}>
            <StateGlyph kind="idle" size={14} />
            <span className="b5 sp">{text}</span>
            <span className="t13 f2">{note}</span>
          </div>
        ))}
      </div>
      {backlog.length > 0 && (
        <div className="col" style={{ gap: 6 }}>
          <span className="cap">就绪的待办</span>
          {backlog.map((item) => (
            <button key={item.id} type="button" className="row card t13" style={{ padding: '8px 12px', width: '100%', textAlign: 'left' }} onClick={() => onSeed(`实施 ${item.id}`)}>
              <span className="mono t11">{item.id}</span>
              <span className="sp ell">{item.title}</span>
              <span className="t12 f2">预填“实施 {item.id}”</span>
            </button>
          ))}
        </div>
      )}
      {taskBusy && <span className="t12 f3">主区已被进行中的 Task 占用；这个会话如果开始写代码，会自动在新的 Worktree 里进行。</span>}
    </div>
  );
}



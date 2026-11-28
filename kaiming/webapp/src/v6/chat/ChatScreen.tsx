import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RpcError, type UploadedAttachment } from '../../api/rpc';
import { useI18n } from '../../i18n/I18nProvider';
import { Banner } from '../../chat/Banner';
import { Composer } from '../../chat/Composer';
import { InteractionPanel, type AnswerState } from '../../chat/InteractionPanel';
import { QueuedInputs } from '../../chat/QueuedInputs';
import { Transcript } from '../../chat/Transcript';
import { MemberDrawer } from '../../chat/MemberDrawer';
import { echoOf } from '../../chat/interaction-model';
import { resolveLink } from '../../files/link-target';
import { ensureNotificationPermission } from '../../lib/notifications';
import { errorText } from '../../lib/errors';
import type { PendingInteraction } from '../../api/stream';
import type { SessionRow } from '../../state/useWorkspace';
import type { ChiefSessionApi } from '../../state/useSession';
import type { TaskDetail, TaskMember } from '../../state/slot';
import type { TaskMemberRow } from '../../chat/task-labels';
import type { V6Route } from '../routes';
import { useBacklog } from '../../project/project-model';
import { V6TaskLedger } from './TaskLedger';

export interface V6ChatScreenProps {
  readonly session: ChiefSessionApi;
  readonly sessions: readonly SessionRow[];
  readonly currentSession: SessionRow | null;
  readonly projectId: string;
  readonly projectRealPath: string;
  readonly route: V6Route;
  readonly interactions: readonly { readonly interactionId: string; readonly chiefSessionId?: string }[];
  readonly draft: string | null;
  readonly onDraftConsumed: (inserted: boolean) => void;
  readonly onOpenInbox: () => void;
  readonly onHandOff: (text: string) => void;
  readonly onOpenWorkspace: () => void;
  readonly onOpenFile: (path: string, taskId?: string) => void;
  readonly onOpenSettings: () => void;
  readonly onNewSession: () => void;
  readonly onOpenRail: () => void;
  readonly notify: (message: string, kind?: 'info' | 'success' | 'error') => void;
}

function compactNumber(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(value);
}

function roleLabel(role: string): string {
  const map: Record<string, string> = { chief: '主管', designer: '设计', developer: '开发', reviewer: '审核', tester: '测试', settler: '结算', investigator: '调查' };
  return map[role] ?? role;
}

function phaseLabel(phase: string): string {
  const map: Record<string, string> = { clarify: '澄清', analyze: '分析', design: '设计', plan: '计划', develop: '开发', review: '审核', test: '测试', settle: '结算' };
  return map[phase] ?? phase;
}

export function V6ChatScreen({
  session,
  sessions,
  currentSession,
  projectId,
  projectRealPath,
  interactions,
  draft,
  onDraftConsumed,
  onOpenInbox,
  onHandOff,
  onOpenWorkspace,
  onOpenFile,
  onOpenSettings,
  onNewSession,
  onOpenRail,
  notify,
}: V6ChatScreenProps) {
  const { t } = useI18n();
  const { slot } = session;
  const txRef = useRef<HTMLDivElement | null>(null);
  const [taskOpen, setTaskOpen] = useState(false);
  const [taskAction, setTaskAction] = useState<'pause' | 'resume' | 'cancel' | null>(null);
  const [answers, setAnswers] = useState<Record<string, AnswerState>>({});
  const [follow, setFollow] = useState<string | null>(null);
  const [earlierLoading, setEarlierLoading] = useState(false);
  const [earlierMore, setEarlierMore] = useState(true);
  const [interrupted, setInterrupted] = useState<readonly { inputId: string; errorCode: string | null }[]>([]);
  const [recoveryDismissed, setRecoveryDismissed] = useState(false);
  const [compacting, setCompacting] = useState(false);
  const pinned = useRef(true);
  const backlog = useBacklog(session.rpc, projectId);

  const taskDetail: TaskDetail | null = slot.taskDetail;
  const openQuestions = slot.pending.filter((entry) => entry.resolved !== true);
  const context = slot.context;
  const branch = currentSession?.task?.branchName ?? taskDetail?.task.branchName ?? null;
  const title = currentSession?.title ?? '新会话';
  const model = session.config?.modelId ?? '—';
  const globalQuestions = interactions.length;

  useEffect(() => {
    setTaskOpen(false);
    setAnswers({});
    setFollow(null);
    setEarlierMore(true);
  }, [currentSession?.sessionId]);

  useEffect(() => {
    const element = txRef.current;
    if (element === null) return;
    const onScroll = (): void => {
      pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 72;
    };
    element.addEventListener('scroll', onScroll, { passive: true });
    return () => element.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const element = txRef.current;
    if (element !== null && pinned.current) element.scrollTop = element.scrollHeight;
  }, [slot.items, slot.busy, taskDetail]);

  useEffect(() => {
    if (projectId === '' || currentSession?.sessionId === undefined || slot.busy !== 'idle') return;
    let cancelled = false;
    void session.rpc.call<{ interruptedInputs: Array<{ inputId: string; errorCode: string | null }> }>('session.recovery.inspect', { projectId, sessionId: currentSession.sessionId })
      .then((read) => { if (!cancelled) { setInterrupted(read.interruptedInputs); setRecoveryDismissed((dismissed) => read.interruptedInputs.length === 0 ? false : dismissed); } })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [projectId, currentSession?.sessionId, slot.busy, session.rpc]);

  const members: readonly TaskMemberRow[] = useMemo(() => {
    if (taskDetail === null) return [];
    return taskDetail.members.map((member) => {
      const latest = [...taskDetail.results].reverse().find((entry) => entry.sessionId === member.sessionId);
      const question = openQuestions.find((entry) => entry.sourceSessionId === member.sessionId);
      return {
        sessionId: member.sessionId,
        label: roleLabel(member.roleId),
        phase: member.phase,
        assignment: member.label === '' || member.label === member.roleId ? '' : member.label,
        activity: member.activity ?? 'idle',
        lastInputStatus: member.lastInputStatus ?? null,
        executionStartedAt: member.executionStartedAt ?? null,
        executionEndedAt: member.executionEndedAt ?? null,
        latestVerdict: latest?.verdict ?? null,
        waitingUser: question !== undefined,
        note: question?.title ?? '',
        errorCode: member.errorCode ?? null,
        reportMissing: member.reportMissing === true,
      };
    });
  }, [taskDetail, openQuestions]);

  const sourceLabel = useCallback(
    (interaction: PendingInteraction): string => {
      if (interaction.sourceSessionId === undefined || interaction.sourceSessionId === currentSession?.sessionId) return '来自主管';
      return sessions.find((entry) => entry.sessionId === interaction.sourceSessionId)?.title ?? interaction.sourceSessionId;
    },
    [currentSession?.sessionId, sessions],
  );

  const answer = useCallback(
    async (interaction: PendingInteraction, response: unknown): Promise<void> => {
      setAnswers((current) => ({ ...current, [interaction.interactionId]: { kind: 'busy' } }));
      try {
        await session.respond(interaction, response);
        setAnswers((current) => ({ ...current, [interaction.interactionId]: { kind: 'done', echo: echoOf(response) } }));
      } catch (error) {
        const code = error instanceof RpcError ? error.code : '';
        setAnswers((current) => ({
          ...current,
          [interaction.interactionId]:
            code === 'STALE_INTERACTION' || code === 'INTERACTION_STALE' || code === 'REVISION_CONFLICT'
              ? { kind: 'stale' }
              : { kind: 'failed', message: error instanceof Error ? error.message : String(error) },
        }));
      }
    },
    [session],
  );

  const openLink = useCallback(
    (href: string): void => {
      const target = resolveLink(href, projectRealPath);
      if (target.kind === 'project') onOpenFile(target.path);
      else if (target.kind === 'outside') notify('该路径不在当前项目内', 'error');
      else if (target.kind === 'external') window.open(target.href, '_blank', 'noopener,noreferrer');
    },
    [projectRealPath, onOpenFile, notify],
  );

  const submit = useCallback(
    async (text: string, attachments: readonly UploadedAttachment[]): Promise<void> => {
      void ensureNotificationPermission();
      if (txRef.current !== null) txRef.current.scrollTop = txRef.current.scrollHeight;
      pinned.current = true;
      try {
        const outcome = await session.submit(text, attachments);
        if (outcome.queued) notify(outcome.waitingForTask === undefined ? '已排队，等待当前步骤结束' : `已排队 · ${outcome.waitingForTask}`, 'info');
      } catch (error) {
        notify(`发送失败：${errorText(error, t)}`, 'error');
        throw error;
      }
    },
    [session, notify, t],
  );

  const control = useCallback(
    async (command: 'pause' | 'resume' | 'cancel'): Promise<void> => {
      if (taskDetail === null || taskAction !== null) return;
      if (command === 'cancel' && !window.confirm('取消这个 Task？正在运行的工作会停止，已完成的报告保留。')) return;
      setTaskAction(command);
      try {
        await session.rpc.call('task.control', { projectId, taskId: taskDetail.task.taskId, command, expectedRevision: taskDetail.task.revision });
        await session.refreshTask(taskDetail.task.taskId);
      } catch (error) {
        notify(errorText(error, t), 'error');
      } finally {
        setTaskAction(null);
      }
    },
    [taskDetail, taskAction, session, projectId, notify, t],
  );

  const followMember = useCallback((member: TaskDetail['members'][number]) => {
    setFollow(member.sessionId);
  }, []);

  const followedMember: TaskMember | undefined = taskDetail?.members.find((entry) => entry.sessionId === follow);

  return (
    <section className="v6-main" data-testid="v6-chat">
      <div className="v6-conv">
        <div className="v6-hd">
          <button type="button" className="btn gh ic sm v6-rail-toggle" onClick={onOpenRail} title="会话" aria-label="会话">≡</button>
          <span className="title">{title}</span>
          {branch !== null && branch !== undefined && (
            <button type="button" className="chip" onClick={onOpenWorkspace} title="打开 Git 工作区">
              <span className="mono t11">⎇ {branch}</span>
            </button>
          )}
          <span className="sp" />
          {globalQuestions > 0 && (
            <button type="button" className="chip" onClick={onOpenInbox} title="等你决定">
              <span className="c-dec" aria-hidden="true">◆</span> {globalQuestions}
            </button>
          )}
          <span className="chip model"><span className="mono t11">{model}</span></span>
          {context !== null && (
            <button
              type="button"
              className={`ctx${context.percent !== null && context.percent >= 90 ? ' bad' : context.percent !== null && context.percent >= 70 ? ' warn' : ''}`}
              title="点击立即压缩上下文"
              disabled={compacting}
              onClick={() => {
                setCompacting(true);
                void session.compact()
                  .then((result) => notify(result.status === 'compacted' ? '压缩完成' : result.status === 'nothing' ? '无需压缩' : `压缩：${result.status}`, result.status === 'failed' ? 'error' : 'success'))
                  .catch((error: unknown) => notify(errorText(error, t), 'error'))
                  .finally(() => setCompacting(false));
              }}
            >
              {compactNumber(context.tokens)} / {compactNumber(context.contextWindow)} · {context.percent === null ? '—' : `${String(context.percent)}%`}
            </button>
          )}
          <button type="button" className="btn sm" onClick={() => setTaskOpen((open) => !open)} data-testid="v6-ledger-toggle">账本</button>
        </div>
        <Banner
          interrupted={recoveryDismissed ? [] : interrupted}
          onAskChief={(text) => onHandOff(text)}
          onDismissInterrupted={() => setRecoveryDismissed(true)}
          status={session.status}
          blocked={session.blocked}
          inputError={slot.inputError}
          onOpenSettings={onOpenSettings}
          onDismissBlocked={session.dismissBlocked}
          onRetry={session.retry}
          onNewSession={onNewSession}
          historyProblems={session.historyProblems}
        />
        <div className="v6-tx" ref={txRef} data-testid="transcript">
          <div className="v6-tx-in tx-in">
            {slot.items.length > 0 && slot.hasEarlier && earlierMore && (
              <button
                type="button"
                className="btn gh sm"
                disabled={earlierLoading}
                onClick={() => {
                  const oldest = slot.items.find((item) => item.entryId !== '');
                  if (oldest === undefined) {
                    setEarlierMore(false);
                    return;
                  }
                  setEarlierLoading(true);
                  void session.loadEarlier(oldest.entryId).then((more) => {
                    setEarlierLoading(false);
                    setEarlierMore(more);
                  }).catch((error: unknown) => {
                    setEarlierLoading(false);
                    setEarlierMore(false);
                    notify(errorText(error, t), 'error');
                  });
                }}
              >
                {earlierLoading ? '加载中…' : '更早的历史'}
              </button>
            )}
            {slot.items.length === 0 && slot.pendingEcho === null ? (
              <div className="v6-empty">
                <div className="hero">想到哪说到哪。</div>
                <div className="lead">主管先陪你讨论。只有你明确开口，它才会记待办或开始交付。</div>
                <div className="v6-empty-list">
                  {[
                    ['“先聊聊有没有必要”', '只讨论'],
                    ['“记下来”', '记一条待办，不开工'],
                    ['“先设计”', '建设计 Task，出规格和切片'],
                    ['“实施 B-41”', '建实施 Task，进入交付'],
                  ].map(([quote, effect]) => (
                    <div className="v6-empty-row" key={quote}>
                      <b>{quote}</b>
                      <span className="sp" />
                      <span>{effect}</span>
                    </div>
                  ))}
                </div>
                {backlog.data.items.filter((item) => item.state === 'open' && item.ready).length > 0 && (
                  <div className="v6-empty-list">
                    <div className="cap">就绪的待办</div>
                    {backlog.data.items.filter((item) => item.state === 'open' && item.ready).slice(0, 3).map((item) => (
                      <button type="button" className="v6-empty-row" key={item.id} onClick={() => onHandOff(`实施 ${item.id}`)}>
                        <span className="mono t11 f3">{item.id}</span>
                        <span className="sp ell">{item.title}</span>
                        <span className="t12 f2">预填“实施 {item.id}”</span>
                      </button>
                    ))}
                  </div>
                )}
                <div className="t12 f3">主区已被当前 Task 占用；这个会话如果开始写代码，会自动在新的 Worktree 里进行。</div>
              </div>
            ) : (
              <Transcript
                items={slot.items}
                busy={slot.busy}
                echo={slot.pendingEcho ?? undefined}
                variant="chief"
                members={members}
                liveSessions={new Set(members.filter((member) => member.activity === 'processing').map((member) => member.sessionId))}
                onFollow={(sessionId) => {
                  const member = taskDetail?.members.find((entry) => entry.sessionId === sessionId);
                  if (member !== undefined) followMember(member);
                }}
                onLink={openLink}
              />
            )}
          </div>
        </div>
        <div className="v6-dock">
          <div className="v6-dock-in dock-in">
            <InteractionPanel
              interactions={openQuestions}
              answerState={answers}
              onAnswer={answer}
              sourceLabel={sourceLabel}
              collapsed={false}
              onCollapse={() => undefined}
              onExpand={() => undefined}
              onRetry={() => setAnswers({})}
            />
            <QueuedInputs
              inputs={slot.queuedInputs}
              onWithdraw={async (inputId) => {
                try {
                  await session.cancelQueuedInput(inputId);
                } catch (error) {
                  notify(errorText(error, t), 'error');
                }
              }}
            />
            <div className="comp">
              <Composer
                busy={slot.busy}
                canStop={slot.currentInputId !== null && (slot.busy === 'processing' || slot.busy === 'stopping')}
                disabled={projectId === '' || session.status !== 'connected'}
                seed={draft}
                onSeed={(inserted) => onDraftConsumed(inserted)}
                onSubmit={submit}
                onUpload={(file) => session.upload(file)}
                onReleaseSight={() => {
                  pinned.current = true;
                  if (txRef.current !== null) txRef.current.scrollTop = txRef.current.scrollHeight;
                }}
                onStop={async () => {
                  await session.stop().catch((error: unknown) => {
                    notify(errorText(error, t), 'error');
                    throw error;
                  });
                }}
              />
            </div>
          </div>
        </div>
      </div>
      <V6TaskLedger
        rpc={session.rpc}
        projectId={projectId}
        detail={taskDetail}
        pendingQuestions={openQuestions.length}
        open={taskOpen}
        onClose={() => setTaskOpen(false)}
        onOpenFile={onOpenFile}
        projectRealPath={projectRealPath}
        onPause={() => void control('pause')}
        onResume={() => void control('resume')}
        onCancel={() => void control('cancel')}
        controlPending={taskAction}
      />
      {follow !== null && followedMember !== undefined && (
        <MemberDrawer
          rpc={session.rpc}
          projectId={projectId}
          sessionId={follow}
          label={roleLabel(followedMember.roleId)}
          phaseLabel={phaseLabel(followedMember.phase)}
          expectedKind={followedMember.expectedKind}
          member={followedMember}
          onClose={() => setFollow(null)}
        />
      )}
    </section>
  );
}

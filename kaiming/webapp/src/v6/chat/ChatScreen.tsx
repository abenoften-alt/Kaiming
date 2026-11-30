import type { JSX } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { methods, SessionStream, RpcError, type Api } from '../api';
import { Icon, StateGlyph } from '../ui';
import type { PendingInteraction, PreparedSnapshot, ProjectRow, SessionView, StreamFrame, TaskDetail, TranscriptMessage, UploadedAttachment } from '../types';
import { applyStreamFrame, dropStreaming } from '../stream-model';
import { compactText, contentBlocks, type ContentBlock } from '../transcript-content';
import { groupToolMessages, isToolGroup, type ToolGroup } from './tool-group';
import { Markdown } from './Markdown';
import { TaskLedger, TaskLedgerEmpty } from './TaskLedger';
import { describeToolCall } from './tool-summary';

type Attachment = UploadedAttachment;

export function ChatScreen({
  api,
  project,
  sessionId,
  sessionRevision,
  storedTitle,
  onSessionCreated,
  onChanged,
}: {
  api: Api;
  project: ProjectRow;
  sessionId: string | null;
  sessionRevision: number | null;
  storedTitle: string | null;
  onSessionCreated: (sessionId: string) => void;
  onChanged: () => void;
}): JSX.Element {
  const [snapshot, setSnapshot] = useState<PreparedSnapshot | null>(null);
  const [messages, setMessages] = useState<TranscriptMessage[]>([]);
  const [session, setSession] = useState<SessionView | null>(null);
  const [task, setTask] = useState<TaskDetail | null>(null);
  const [recovery, setRecovery] = useState<{ interrupted: number; pending: number; taskId: string | null } | null>(null);
  const [report, setReport] = useState<{ title: string; text: string } | null>(null);
  const [draft, setDraft] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [activeInteractionId, setActiveInteractionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showRawError, setShowRawError] = useState(false);
  const [earlierCursor, setEarlierCursor] = useState<string | null>(null);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [ledgerOpen, setLedgerOpen] = useState(() => window.matchMedia('(min-width: 1280px)').matches);
  const streamRef = useRef<SessionStream | null>(null);
  const tailRef = useRef<HTMLDivElement | null>(null);
  const transcriptRef = useRef<HTMLDivElement | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [uploading, setUploading] = useState(false);
  const refreshRef = useRef<() => void>(() => undefined);

  const projectId = project.projectId;
  const loadMessages = useCallback(async () => {
    try {
      const page = await methods.messagesList(api, { projectId, sessionId: sessionId ?? '', limit: 100 });
      setMessages(dropStreaming(page.messages));
      setEarlierCursor(page.previousCursor);
      setHasEarlier(page.previousCursor !== null);
    } catch (loadError) {
      setError(errorText(loadError));
    }
  }, [api, projectId, sessionId]);

  const loadEarlier = useCallback(async () => {
    if (sessionId === null || earlierCursor === null) return;
    try {
      const page = await methods.messagesList(api, { projectId, sessionId, limit: 100, before: earlierCursor });
      setMessages((current) => [...page.messages, ...current]);
      setEarlierCursor(page.previousCursor);
      setHasEarlier(page.previousCursor !== null);
    } catch (loadError) {
      setError(errorText(loadError));
    }
  }, [api, earlierCursor, projectId, sessionId]);

  const loadInteractions = useCallback(async () => {
    if (sessionId === null) return;
    try {
      const rows = await methods.interactionList(api, { projectId, sessionId });
      setSnapshot((current) => current === null ? current : { ...current, interactions: rows.interactions });
    } catch (loadError) {
      setError(errorText(loadError));
    }
  }, [api, projectId, sessionId]);

  const loadRecovery = useCallback(async () => {
    if (sessionId === null) {
      setRecovery(null);
      return;
    }
    try {
      const inspection = await methods.recoveryInspect(api, { projectId, sessionId });
      setRecovery({
        interrupted: inspection.interruptedInputs.length,
        pending: inspection.pendingInputs.length,
        taskId: inspection.taskId,
      });
    } catch {
      setRecovery(null);
    }
  }, [api, projectId, sessionId]);
  const loadSession = useCallback(async () => {
    if (sessionId === null) return;
    try {
      const row = await methods.sessionGet(api, projectId, sessionId);
      setSession(row.session);
    } catch (loadError) {
      setError(errorText(loadError));
    }
  }, [api, projectId, sessionId]);

  const loadTask = useCallback(async (taskId: string | null | undefined, ownerSessionId: string | null = sessionId) => {
    if (taskId === undefined || taskId === null) {
      setTask(null);
      return;
    }
    try {
      const detail = await methods.taskGet(api, { projectId, taskId, includePlan: true });
      if (ownerSessionId !== sessionId) return;
      setTask(detail);
    } catch (loadError) {
      if (ownerSessionId !== sessionId) return;
      setTask(null);
      setError(errorText(loadError));
    }
  }, [api, projectId, sessionId]);

  const refresh = useCallback(() => {
    void loadSession();
    void loadMessages();
    void loadInteractions();
    void loadRecovery();
    void loadTask(session?.task?.taskId ?? snapshot?.task?.taskId ?? null);
  }, [loadInteractions, loadMessages, loadRecovery, loadSession, loadTask, session?.task?.taskId, snapshot?.task?.taskId]);
  refreshRef.current = refresh;

  useEffect(() => {
    setSnapshot(null);
    setMessages([]);
    setTask(null);
    setReport(null);
    setError(null);
    setRecovery(null);
    setEarlierCursor(null);
    setHasEarlier(false);
    if (sessionId === null) return;
    const makeStream = (): SessionStream => new SessionStream(api, projectId, sessionId, {
      onSnapshot: (next) => {
        setSnapshot(next);
        setMessages(dropStreaming(next.messages));
        setHasEarlier(next.hasEarlier);
        void loadMessages();
        void loadTask(next.task?.taskId ?? null);
        void loadSession();
      },
      onFrame: (frame: StreamFrame) => {
        const eventType = frame.event?.type;
        if (frame.type === 'context') {
          const usage = frame.context;
          if (usage !== undefined) setSnapshot((current) => current === null ? current : { ...current, context: usage });
          return;
        }
        if (frame.type === 'pi') {
          setMessages((current) => applyStreamFrame(current, frame, frame.inputId).messages);
        }
        if (frame.type === 'invalidate' || frame.type === 'input' || frame.type === 'blocked' || eventType === 'message_end' || eventType === 'tool_result') {
          refreshRef.current();
        }
      },
      onResync: () => {
        streamRef.current?.stop();
        streamRef.current = makeStream();
        void streamRef.current.start();
      },
      onError: (streamError) => setError(errorText(streamError)),
    });
    streamRef.current = makeStream();
    void streamRef.current.start();
    return () => {
      streamRef.current?.stop();
      streamRef.current = null;
    };
  }, [api, loadSession, loadTask, projectId, sessionId]);

  useEffect(() => {
    const taskId = session?.task?.taskId ?? snapshot?.task?.taskId ?? null;
    if (taskId !== null) void loadTask(taskId);
  }, [loadTask, session?.task?.taskId, snapshot?.task?.taskId]);

  useEffect(() => {
    const el = transcriptRef.current;
    if (el === null) return;
    const update = (): void => {
      setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    return () => el.removeEventListener('scroll', update);
  }, [sessionId]);

  useEffect(() => {
    if (!atBottom) return;
    const el = transcriptRef.current;
    if (el === null) return;
    el.scrollTo({ top: el.scrollHeight });
  }, [messages, snapshot?.activity, atBottom]);

  const interactions = snapshot?.interactions ?? [];
  const activeInteraction = interactions.find((interaction) => interaction.interactionId === activeInteractionId) ?? interactions[0] ?? null;
  const inactiveInteractions = interactions.filter((interaction) => interaction.interactionId !== activeInteraction?.interactionId);
  const activity = snapshot?.activity ?? 'idle';
  const queued = (snapshot?.inputs ?? []).filter((input) => input.status === 'queued');
  const running = activity === 'processing' || activity === 'stopping';
  const groupedMessages = useMemo(() => groupToolMessages(messages), [messages]);
  const taskId = session?.task?.taskId ?? snapshot?.task?.taskId ?? task?.task.taskId ?? null;
  const context = snapshot?.context ?? null;
  const sessionTitle = useMemo(() => {
    if (storedTitle !== null && storedTitle.trim() !== '') {
      return storedTitle.length > 60 ? `${storedTitle.slice(0, 59)}…` : storedTitle;
    }
    const first = messages.find((message) => message.role === 'user');
    const compact = first === undefined ? '' : compactText(first.content);
    const text = compact.split('\n').map((line: string) => line.trim()).find((line: string) => line !== '') ?? '';
    return text === '' ? '未命名会话' : text.length > 60 ? `${text.slice(0, 59)}…` : text;
  }, [messages, storedTitle]);
  const lastInputError = snapshot?.lastInputError ?? null;

  const send = async (): Promise<void> => {
    if (sessionId === null || draft.trim() === '') return;
    try {
      await methods.submitInput(api, {
        projectId,
        sessionId,
        content: [
          { type: 'text', text: draft.trim() },
          ...attachments.map((attachment) => attachment.kind === 'image' ? { type: 'image' as const, attachmentId: attachment.id } : { type: 'document' as const, attachmentId: attachment.id, name: attachment.name }),
        ],
        ...(taskId === null ? {} : { taskId }),
      });
      setDraft('');
      setAttachments([]);
      refreshRef.current();
      onChanged();
    } catch (submitError) {
      setError(errorText(submitError));
    }
  };

  const stop = async (): Promise<void> => {
    const currentInput = snapshot?.currentInputId ?? session?.currentInputId;
    if (sessionId === null || currentInput === null || currentInput === undefined) return;
    try {
      await methods.stopInput(api, { projectId, sessionId, inputId: currentInput });
      refreshRef.current();
    } catch (stopError) {
      setError(errorText(stopError));
    }
  };

  const cancelQueued = async (inputId: string): Promise<void> => {
    if (sessionId === null) return;
    try {
      await methods.stopInput(api, { projectId, sessionId, inputId });
      refreshRef.current();
    } catch (cancelError) {
      setError(errorText(cancelError));
    }
  };

  const addFiles = async (files: readonly File[]): Promise<void> => {
    if (files.length === 0) return;
    if (attachments.length + files.length > 6) {
      setError('一条消息最多 6 个附件。');
      return;
    }
    setUploading(true);
    try {
      const uploaded = await Promise.all(files.map((file) => api.upload(file)));
      setAttachments((current) => [...current, ...uploaded].slice(0, 6));
      setError(null);
    } catch (uploadError) {
      setError(errorText(uploadError));
    } finally {
      setUploading(false);
    }
  };

  const answer = async (interaction: PendingInteraction, response: string | boolean): Promise<void> => {
    try {
      await methods.interactionRespond(api, {
        projectId,
        interactionId: interaction.interactionId,
        expectedRevision: interaction.revision,
        response: interaction.method === 'confirm' ? { confirmed: response === true } : response,
        ...(interaction.chiefSessionId === null || interaction.chiefSessionId === undefined ? {} : { chiefSessionId: interaction.chiefSessionId }),
      });
      refreshRef.current();
      onChanged();
    } catch (answerError) {
      setError(errorText(answerError));
    }
  };

  const rename = async (): Promise<void> => {
    if (sessionId === null || session === null) return;
    const next = window.prompt('会话名称', sessionTitle === '未命名会话' ? '' : sessionTitle);
    if (next === null || next.trim() === '') return;
    try {
      await methods.sessionRename(api, { projectId, sessionId, expectedRevision: sessionRevision ?? session.revision, title: next.trim() });
      refreshRef.current();
      onChanged();
    } catch (renameError) {
      setError(errorText(renameError));
    }
  };

  const fork = async (): Promise<void> => {
    if (sessionId === null) return;
    try {
      const created = await methods.sessionFork(api, { projectId, sessionId });
      onChanged();
      onSessionCreated(created.sessionId);
    } catch (forkError) {
      setError(errorText(forkError));
    }
  };

  const openReport = async (resultId: string): Promise<void> => {
    if (taskId === null) return;
    try {
      const detail = await methods.taskReport(api, { projectId, taskId, resultId });
      setReport({ title: detail.result.summary, text: detail.text });
    } catch (reportError) {
      setError(errorText(reportError));
    }
  };

  if (sessionId === null) {
    return <div className="main"><div className="page"><div className="empty-note">没有会话</div></div></div>;
  }

  return (
    <div className="main">
      <header className="hd">
        <span className="b6 ell sp">{sessionTitle}</span>
        <button type="button" className="btn gh ic sm" onClick={rename} aria-label="改名"><Icon name="pencil" /></button>
        <button type="button" className="btn gh ic sm" onClick={fork} aria-label="分支这个会话" title="分支：复制到新会话"><Icon name="branch" /></button>
        {context !== null && (
          <span className="chip mono token-chip" title="占用是对下一次请求的估算">
            {snapshot?.config?.modelId ?? '—'}
            {context.contextWindow > 0 && context.percent !== null ? (
              <>
                <span className="meter"><span style={{ width: `${Math.min(100, Math.max(0, context.percent))}%` }} /></span>
                {context.tokens === null ? '—' : tokenShort(context.tokens)} / {tokenShort(context.contextWindow)} · {Math.round(context.percent)}%
              </>
            ) : (
              <span className="f2">{context.tokens === null ? '占用未知' : `${tokenShort(context.tokens)} · 占用未知`}</span>
            )}
          </span>
        )}
        <button type="button" className="btn sm" aria-pressed={ledgerOpen} onClick={() => setLedgerOpen((value) => !value)}>账本</button>
      </header>

      {recovery !== null && (recovery.interrupted > 0 || recovery.pending > 0) && (
        <div className="banner unk" style={{ background: 'var(--unkbg)' }}>
          <StateGlyph kind="unknown" />
          <div className="col sp" style={{ gap: 4 }}>
            <div className="b6 c-unk">恢复检查</div>
            <div className="t13">
              有 {recovery.interrupted} 条中断输入、{recovery.pending} 条未停稳输入
              {recovery.taskId !== null ? `，关联 ${recovery.taskId}` : ''}。关闭页面不会丢失记录；继续工作前请先让主管核对状态。
            </div>
          </div>
        </div>
      )}
      {lastInputError !== null && (
        <div className="banner bad">
          <StateGlyph kind="block" />
          <div className="col sp" style={{ gap: 4 }}>
            <div className="row">
              <div className="b6 c-bad">运行失败</div>
              <span className="sp" />
              <button type="button" className="btn gh sm" onClick={() => setShowRawError((value) => !value)}>
                {showRawError ? '收起原文' : '服务商原文'}
              </button>
              <button
                type="button"
                className="btn gh sm"
                onClick={() => { void navigator.clipboard?.writeText(lastInputError.message); }}
              >
                复制
              </button>
            </div>
            <div className="t13">{classifyError(lastInputError.code, lastInputError.message)}</div>
            {showRawError && (
              <pre className="pre" style={{ maxHeight: 180 }}>{lastInputError.message}</pre>
            )}
            {!showRawError && (
              <div className="mono t12 f2 ell" title={lastInputError.message}>
                {singleLine(lastInputError.message).slice(0, 180)}
              </div>
            )}
          </div>
        </div>
      )}
      {snapshot?.blocked !== null && snapshot?.blocked !== undefined && (
        <div className="banner dec">
          <StateGlyph kind="decide" />
          <div className="col sp" style={{ gap: 4 }}>
            <div className="b6 c-dec">运行被阻塞</div>
            <div className="t13">{snapshot.blocked.detail}</div>
          </div>
        </div>
      )}
      {error !== null && <div className="banner bad"><StateGlyph kind="block" /><div className="t13 sp">{error}</div></div>}

      <div className="chat-body">
        <div className="chat-main">
          <div className="transcript" ref={transcriptRef}>
            <div className="transcript-inner">
              {hasEarlier && (
                <button type="button" className="btn sm" onClick={() => void loadEarlier()}>加载更早</button>
              )}
              {messages.length === 0 && <EmptyChat />}
              {groupedMessages.map((item) => isToolGroup(item) ? <ToolGroupRow key={item.key} group={item} /> : <MessageRow key={item.entryId} message={item} />)}
              {queued.map((input) => (
                <div key={input.inputId} className="tl" data-testid="v6-queued-input">
                  <StateGlyph kind="wait" />
                  <span className="mono b5">排队</span>
                  <span className="ell sp">{input.text ?? `${input.imageCount ?? 0} 张图片 · ${input.documentCount ?? 0} 个文档`}</span>
                  <button type="button" className="btn gh ic sm" aria-label="撤回排队消息" title="撤回排队消息" onClick={() => void cancelQueued(input.inputId)}>
                    <Icon name="close" />
                  </button>
                </div>
              ))}
              {running && (
                <div className="tl">
                  <StateGlyph kind="run" />
                  <span className="b5 sp">主管在等待模型或成员。关闭页面不会停止工作。</span>
                </div>
              )}
              {activity === 'idle' && interactions.length > 0 && (
                <div className="tl" style={{ borderColor: 'var(--dec)' }}>
                  <StateGlyph kind="decide" />
                  <span className="b5 sp c-dec">有一个问题需要你回答，工作暂停在这里。</span>
                </div>
              )}
              {!atBottom && (
                <button type="button" className="scroll-latest" onClick={() => { setAtBottom(true); transcriptRef.current?.scrollTo({ top: transcriptRef.current.scrollHeight, behavior: 'smooth' }); }}>
                  回到最新
                </button>
              )}
              <div ref={tailRef} />
            </div>
          </div>

          {interactions.length > 0 && activeInteraction !== null && (
            <div className="composer-area" style={{ paddingBottom: 0 }}>
              <QuestionCard key={activeInteraction.interactionId} interaction={activeInteraction} onAnswer={answer} />
              {inactiveInteractions.map((interaction) => (
                <div key={interaction.interactionId} className="card" style={{ padding: '10px 14px', borderColor: 'var(--dec)', marginTop: 8 }}>
                  <div className="row">
                    <StateGlyph kind="decide" size={13} />
                    <span className="t12 f2 ell sp">{interaction.title}</span>
                    <button type="button" className="btn sm" onClick={() => setActiveInteractionId(interaction.interactionId)}>处理</button>
                  </div>
                </div>
              ))}
              {inactiveInteractions.length > 0 && (
                <div className="t12 f3" style={{ marginTop: 6 }}>键盘只作用于当前活动卡；先处理上面的卡，再点“处理”切换。</div>
              )}
            </div>
          )}

          <div className="composer-area">
            <div
              className="comp"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                void addFiles([...event.dataTransfer.files]);
              }}
            >
              <textarea data-testid="composer"
                value={draft}
                placeholder={interactions.length > 0 ? '也可以继续补充，消息会排队；答复不排队，直接回到提问方。' : '补充当前 Task 的信息，或询问进展。其他话题请新开会话。'}
                onChange={(event) => setDraft(event.target.value)}
                onPaste={(event) => {
                  const files = [...event.clipboardData.files];
                  if (files.length === 0) return;
                  event.preventDefault();
                  void addFiles(files);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void send();
                  }
                }}
              />
              <div className="row t12 f3">
                <label className="btn gh ic sm" title="添加附件">
                  <Icon name="paperclip" />
                  <input type="file" hidden multiple onChange={(event) => {
                    const files = [...(event.target.files ?? [])];
                    event.target.value = '';
                    void addFiles(files);
                  }} />
                </label>
                <span className="sp" />
                <span className="ell">Enter 发送 · Shift+Enter 换行 · 可粘贴/拖入图片与文档</span>
                {running && snapshot?.currentInputId !== null && snapshot?.currentInputId !== undefined && (
                  <button type="button" className="btn sm" onClick={stop}>停止</button>
                )}
                <button type="button" className="btn pri sm" onClick={send} disabled={uploading || (draft.trim() === '' && attachments.length === 0)}>
                  {running ? '排队发送' : '发送'}
                </button>
              </div>
              {attachments.length > 0 && (
                <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                  {attachments.map((attachment) => (
                    <div key={attachment.id} className="card" style={{ padding: 6, gap: 4, minWidth: 100 }} data-testid="v6-attachment">
                      {attachment.kind === 'image' ? (
                        <img src={attachment.url} alt={attachment.name === undefined || attachment.name === '' ? '附件图片' : attachment.name} style={{ maxWidth: 180, maxHeight: 110, borderRadius: 6, display: 'block' }} />
                      ) : (
                        <div className="row t12" style={{ gap: 6, minHeight: 22 }}>
                          <StateGlyph kind="done" size={12} />
                          <span className="ell">{attachment.name}</span>
                        </div>
                      )}
                      <div className="row t11 f3">
                        <span className="sp ell">{attachment.kind === 'image' ? '图片' : attachment.mimeType}</span>
                        <button type="button" className="btn gh ic sm" onClick={() => setAttachments((current) => current.filter((item) => item.id !== attachment.id))} aria-label="移除附件"><Icon name="close" /></button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {ledgerOpen && (
          <aside className="ledger" aria-label="Task 账本">
            <button type="button" className="btn gh sm ledger-close" style={{ alignSelf: 'flex-end', margin: '8px 8px 0' }} onClick={() => setLedgerOpen(false)} aria-label="关闭 Task 账本"><Icon name="close" /></button>
            {taskId === null ? (
              <TaskLedgerEmpty />
            ) : (
              <TaskLedger
                task={task}
                onControl={async (command) => {
                  if (task === null) return;
                  try {
                    await methods.taskControl(api, { projectId, taskId: task.task.taskId, expectedRevision: task.task.revision, command });
                    refreshRef.current();
                    onChanged();
                  } catch (controlError) {
                    setError(errorText(controlError));
                  }
                }}
                onOpenReport={openReport}
              />
            )}
          </aside>
        )}
      </div>

      {report !== null && (
        <div className="overlay" onClick={() => setReport(null)}>
          <div className="modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-label="报告">
            <div className="row" style={{ padding: '16px 22px', borderBottom: '1px solid var(--ln)' }}>
              <div className="b6 sp">{report.title}</div>
              <button type="button" className="btn gh ic sm" onClick={() => setReport(null)} aria-label="关闭"><Icon name="close" /></button>
            </div>
            <div className="modal-body"><Markdown text={report.text} /></div>
          </div>
        </div>
      )}
    </div>
  );
}

function QuestionCard({ interaction, onAnswer }: { interaction: PendingInteraction; onAnswer: (interaction: PendingInteraction, response: string | boolean) => Promise<void> }): JSX.Element {
  const [selected, setSelected] = useState<number | null>(null);
  const [custom, setCustom] = useState('');
  const options = interaction.options ?? [];
  const confirmOnly = interaction.method === 'confirm' && options.length === 0;
  const canConfirm = confirmOnly || selected !== null || custom.trim() !== '';

  useEffect(() => {
    const key = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target !== null && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (event.key === 'Enter' && target !== null && target.closest('button, a') !== null) return;
      const number = Number(event.key);
      if (Number.isInteger(number) && number >= 1 && number <= options.length) setSelected(number - 1);
      if (event.key === 'Enter' && canConfirm) {
        if (confirmOnly) void onAnswer(interaction, true);
        else void onAnswer(interaction, selected === null ? custom.trim() : options[selected] ?? '');
      }
      if (event.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [canConfirm, confirmOnly, custom, interaction, onAnswer, options, selected]);

  const answer = (): void => {
    if (!canConfirm) return;
    void onAnswer(interaction, confirmOnly ? true : selected === null ? custom.trim() : options[selected] ?? '');
  };

  return (
    <div className="card question-card col" role="group" aria-label="等你回答">
      <div className="row">
        <StateGlyph kind="decide" />
        <span className="t12 c-dec b6">等你回答</span>
        <span className="t12 f2 ell sp">{interaction.title}</span>
      </div>
      {interaction.message !== null && interaction.message !== '' && <div className="t13 f2">{interaction.message}</div>}
      {confirmOnly ? (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn pri" onClick={() => onAnswer(interaction, true)}>是</button>
          <button type="button" className="btn" onClick={() => onAnswer(interaction, false)}>否</button>
        </div>
      ) : (
        <>
          {options.map((option, index) => (
            <button key={option} type="button" className={`opt${selected === index ? ' on' : ''}`} onClick={() => { setSelected(index); setCustom(''); }}>
              <span className="kbd">{index + 1}</span>
              <span>{option}</span>
            </button>
          ))}
          <button type="button" className={`opt dashed${custom.trim() !== '' ? ' on' : ''}`} onClick={() => setSelected(null)}>
            <span className="kbd">{options.length + 1}</span>
            <input value={custom} onChange={(event) => setCustom(event.target.value)} placeholder="自行输入…" style={{ border: 0, flex: 1, minWidth: 0 }} />
          </button>
        </>
      )}
      <div className="row t12 f3">
        <span className="sp">{confirmOnly ? 'Enter 确认 · 未答复不视为同意' : '数字键直选 · Enter 确认 · Esc 稍后 · 未答复不视为同意'}</span>
        <button type="button" className="btn sm" onClick={() => { setSelected(null); setCustom(''); }}>稍后</button>
        <button type="button" className="btn pri sm" disabled={!canConfirm} onClick={answer}>确认</button>
      </div>
    </div>
  );
}

function MessageRow({ message }: { message: TranscriptMessage }): JSX.Element {
  const blocks = contentBlocks(message.content);
  const compact = compactText(message.content);
  if (message.role === 'user') {
    return <div className="message u">{blocks.map((block, index) => renderBlock(block, `u-${index}`, false))}</div>;
  }
  if (message.role === 'toolResult' || message.role === 'toolCall' || message.toolName !== undefined) {
    const live = message.streaming === true;
    return (
      <details className="tool-row" data-testid="v6-tool-row">
        <summary>
          <StateGlyph kind={message.isError === true ? 'block' : message.role === 'toolCall' ? (live ? 'run' : 'idle') : 'done'} size={12} />
          <span className="tool-name">{message.toolName ?? (message.role === 'toolCall' ? 'tool call' : 'tool result')}</span>
          <span className="tool-summary">{toolSummary(message.content, message.role === 'toolCall')}</span>
        </summary>
        <div className="tool-body col" style={{ gap: 8 }}>{blocks.map((block, index) => renderBlock(block, `t-${index}`, true, live))}</div>
      </details>
    );
  }
  return (
    <div className="message">
      {blocks.map((block, index) => renderBlock(block, `a-${index}`, false, message.streaming === true))}
      {message.streaming === true && <span className="caret" />}
    </div>
  );
}

function ToolGroupRow({ group }: { group: ToolGroup }): JSX.Element {
  const { call, result } = group;
  const toolName = call.toolName ?? result?.toolName ?? 'tool';
  const live = call.streaming === true && result === null;
  const failed = result?.isError === true;
  const callSummary = toolSummary(call.content, true);
  const resultSummary = result === null ? null : toolSummary(result.content, false);
  const summary = [callSummary, resultSummary].filter(Boolean).join(' → ');
  const resultBlocks = result === null ? [] : contentBlocks(result.content);
  return (
    <details className="tool-row" data-testid="v6-tool-row">
      <summary>
        <StateGlyph kind={failed ? 'block' : result !== null ? 'done' : live ? 'run' : 'idle'} size={12} />
        <span className="tool-name">{toolName}</span>
        <span className="tool-summary">{singleLine(summary)}</span>
      </summary>
      <div className="tool-body col" style={{ gap: 8 }}>
        <pre className="pre" style={{ maxHeight: 180 }}>{callSummary}</pre>
        {resultBlocks.map((block, index) => renderBlock(block, `r-${index}`, true))}
      </div>
    </details>
  );
}

function renderBlock(block: ContentBlock, key: string, compact: boolean, toolLive = false): JSX.Element | null {
  if (block.type === 'text' && typeof block.text === 'string') {
    if (block.text.trim() === '') return null;
    return compact
      ? <div key={key} className="pre" style={{ maxHeight: 260, whiteSpace: 'pre-wrap', overflow: 'auto' }}>{block.text}</div>
      : <Markdown key={key} text={block.text} />;
  }
  if (block.type === 'thinking' && typeof block.thinking === 'string') {
    return (
      <details key={key} className="thinking-row">
        <summary><span className="mono">思考</span><span className="sp" />{block.thinking.length} 字</summary>
        <div className="thinking-body">{block.thinking}</div>
      </details>
    );
  }
  if (block.type === 'image') {
    const id = typeof block.id === 'string' ? block.id : '';
    if (id === '') return <div key={key} className="t12 f3">[图片]</div>;
    return (
      <a key={key} href={`/api/v1/attachments/${id}`} target="_blank" rel="noreferrer">
        <img src={`/api/v1/attachments/${id}`} alt="附件图片" style={{ maxWidth: 'min(520px, 100%)', maxHeight: 360, borderRadius: 8, border: '1px solid var(--ln)', display: 'block' }} />
      </a>
    );
  }
  if (block.type === 'document') {
    const id = typeof block.id === 'string' ? block.id : '';
    const text = typeof block.text === 'string' ? block.text : '';
    return (
      <div key={key} className="card" style={{ padding: '10px 12px', gap: 6 }}>
        <div className="row">
          <StateGlyph kind="done" size={12} />
          <span className="t13 b5 ell sp">{typeof block.name === 'string' ? block.name : 'document'}</span>
          {id !== '' && <a className="t12 f2" style={{ textDecoration: 'underline' }} href={`/api/v1/attachments/${id}`} target="_blank" rel="noreferrer">打开</a>}
        </div>
        <div className="t12 f3">{typeof block.mimeType === 'string' && block.mimeType !== '' ? block.mimeType : 'document'}{text !== '' ? ` · 提取 ${text.length.toLocaleString()} 字` : ''}</div>
        {text !== '' && <pre className="pre" style={{ maxHeight: 240, whiteSpace: 'pre-wrap' }}>{text}</pre>}
      </div>
    );
  }
  if (block.type === 'toolCall' || block.type === 'tool_use') {
    const argumentsText = typeof block.argumentsText === 'string' && block.argumentsText.trim() !== ''
      ? block.argumentsText
      : JSON.stringify(block.arguments ?? block.input ?? {}, null, 2);
    const name = typeof block.name === 'string' && block.name !== '' ? block.name : 'tool';
    const summary = describeToolCall(name, block.arguments ?? block.input ?? {});
    return (
      <details key={key} className="tool-row">
        <summary>
          <StateGlyph kind={toolLive ? 'run' : 'idle'} size={12} />
          <span className="tool-name">{name}</span>
          <span className="tool-summary">{singleLine(summary || argumentsText)}</span>
        </summary>
        <pre className="pre tool-body" style={{ maxHeight: 180 }}>{argumentsText}</pre>
      </details>
    );
  }
  const text = compactText(block);
  if (text === '') return null;
  return <pre key={key} className="pre" style={{ maxHeight: 220, whiteSpace: 'pre-wrap' }}>{text}</pre>;
}

function EmptyChat(): JSX.Element {
  return (
    <div className="col" style={{ gap: 18, maxWidth: 560 }}>
      <div className="t28 b6">想到哪说到哪。</div>
      <div className="f2">主管先陪你讨论。只有你明确开口，它才会记待办或开始交付。</div>
      <div className="card row" style={{ padding: '11px 14px', gap: 10 }}><StateGlyph kind="idle" /><span className="sp t13">“先聊聊有没有必要”</span><span className="t12 f3">只讨论</span></div>
      <div className="card row" style={{ padding: '11px 14px', gap: 10 }}><StateGlyph kind="plan" /><span className="sp t13">“记下来”</span><span className="t12 f3">记一条待办，不开工</span></div>
      <div className="card row" style={{ padding: '11px 14px', gap: 10 }}><StateGlyph kind="run" /><span className="sp t13">“先设计”</span><span className="t12 f3">建设计 Task，出规格和切片</span></div>
      <div className="card row" style={{ padding: '11px 14px', gap: 10 }}><StateGlyph kind="run" /><span className="sp t13">“实施 B-41”</span><span className="t12 f3">建实施 Task，进入交付</span></div>
    </div>
  );
}

function singleLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function parseToolArgs(content: unknown): unknown {
  if (typeof content === 'string' && content.trim().startsWith('{')) {
    try {
      return JSON.parse(content);
    } catch {
      return {};
    }
  }
  if (typeof content === 'object' && content !== null && !Array.isArray(content)) return content;
  return {};
}

function toolSummary(content: unknown, isCall: boolean): string {
  const blocks = contentBlocks(content);
  if (isCall) {
    const call = blocks.find((block) => block.type === 'toolCall' || block.type === 'tool_use');
    const name = typeof call?.name === 'string' && call.name !== '' ? call.name : 'tool';
    const args = call?.arguments ?? call?.input ?? parseToolArgs(content);
    return singleLine(describeToolCall(name, args));
  }
  const text = blocks.filter((block) => block.type === 'text').map((block) => typeof block.text === 'string' ? block.text : '').join(' ');
  const imageCount = blocks.filter((block) => block.type === 'image').length;
  const documentCount = blocks.filter((block) => block.type === 'document').length;
  const suffix = [imageCount > 0 ? `${imageCount} 图片` : '', documentCount > 0 ? `${documentCount} 文档` : ''].filter(Boolean).join(' · ');
  return [singleLine(text), suffix].filter(Boolean).join(' · ');
}

function classifyError(code: string, message: string): string {
  if (code === 'MODEL_UNAVAILABLE') return '当前模型不可用。请检查服务商余额，或在设置里换一个模型。';
  if (code === 'MODEL_RATE_LIMITED') return '服务商限流或额度不足。请稍后重试，或在设置里换一个模型。';
  if (code === 'MODEL_ERROR') return '模型运行失败。请检查服务商余额，或在设置里换一个模型。';
  if (code === 'INVALID_ARGUMENT') return '请求参数不合法。请检查输入或重试。';
  if (code === 'TASK_BUSY') return '当前会话仍在推进一项未结束的 Task，请等待或暂停后继续。';
  return '运行没有完成。这条消息没有被执行，重试不会重复执行任何操作。';
}

function errorText(error: unknown): string {
  if (error instanceof RpcError) return `${error.code}: ${error.message}`;
  if (error instanceof Error) return error.message;
  return String(error);
}

function tokenShort(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `${Math.round(value / 1000)}k`;
  return String(value);
}


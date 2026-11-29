import type { JSX } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { methods } from '../api';
import type { Api } from '../api';
import { writeStored } from '../storage';
import { Empty, ErrorNote, Loading, StateGlyph } from '../ui';
import type { InteractionRow, ProjectRow, SessionRow } from '../types';

/** An interaction whose options carry allow/reject/trust wording is a deletion confirmation. */
const DELETE_WORDING = /允许|拒绝|信任|allow|approve|permit|reject|deny|trust/i;

const ROLE_NAMES: Record<string, string> = {
  chief: '主管',
  design: '设计',
  designer: '设计',
  develop: '开发',
  developer: '开发',
  review: '审核',
  reviewer: '审核',
  test: '测试',
  tester: '测试',
  settle: '结算',
  investigation: '调查',
  investigator: '调查',
};

export function InboxPage({
  api,
  project,
  onChanged,
  navigate,
  refreshKey,
}: {
  api: Api;
  project: ProjectRow;
  onChanged: () => void;
  navigate: (path: string) => void;
  refreshKey: number;
}): JSX.Element {
  const projectId = project.projectId;
  const [interactions, setInteractions] = useState<InteractionRow[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [othersPending, setOthersPending] = useState<{ name: string; count: number }[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const [interactionRows, sessionRows, projectRows] = await Promise.all([
        methods.interactionList(api, { projectId }),
        methods.sessionList(api, projectId, { limit: 200 }),
        methods.projectList(api, { limit: 100 }).catch(() => null),
      ]);
      setInteractions(interactionRows.interactions);
      setSessions(sessionRows.sessions);
      setOthersPending(
        (projectRows?.projects ?? [])
          .filter((row) => row.projectId !== projectId && (row.pendingDecisions ?? 0) > 0)
          .map((row) => ({ name: projectNameOf(row), count: row.pendingDecisions ?? 0 })),
      );
      setError(null);
      setLoaded(true);
    } catch (loadError) {
      setError(errorText(loadError));
      setLoaded(true);
    }
  }, [api, projectId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const respond = useCallback(
    async (interaction: InteractionRow, response: string | boolean): Promise<void> => {
      try {
        await methods.interactionRespond(api, {
          projectId,
          interactionId: interaction.interactionId,
          expectedRevision: interaction.revision,
          response: interaction.method === 'confirm' ? { confirmed: response === true } : response,
          ...(interaction.chiefSessionId ? { chiefSessionId: interaction.chiefSessionId } : {}),
        });
        onChanged();
      } catch (respondError) {
        setError(errorText(respondError));
      }
    },
    [api, projectId, onChanged],
  );

  // The shell remembers the selected session per project; writing the key then entering /v6
  // opens that session's chat.
  const openSession = useCallback(
    (sessionId: string | null): void => {
      if (sessionId !== null) writeStored(`v6.session.${projectId}`, sessionId);
      navigate('/v6');
    },
    [navigate, projectId],
  );

  const sessionOf = useCallback(
    (interaction: InteractionRow): SessionRow | null =>
      interaction.sourceSessionId === null
        ? null
        : sessions.find((row) => row.sessionId === interaction.sourceSessionId) ?? null,
    [sessions],
  );

  const byOldest = (a: InteractionRow, b: InteractionRow): number => a.createdAt.localeCompare(b.createdAt);
  const isDeleteConfirm = (row: InteractionRow): boolean => (row.options ?? []).some((option) => DELETE_WORDING.test(option));
  const questions = interactions.filter((row) => !isDeleteConfirm(row)).sort(byOldest);
  const confirmations = interactions.filter(isDeleteConfirm).sort(byOldest);
  const residualCount = project.residualCount ?? 0;

  return (
    <div className="page">
      <div className="row">
        <span className="t20 b6">等你决定</span>
        <span className="t13 f2">
          {projectNameOf(project)} · {interactions.length} 件
        </span>
        <span className="sp" />
        {othersPending.length > 0 && (
          <span className="row t13" style={{ gap: 6, padding: '6px 10px', borderRadius: 6, background: 'var(--decbg)' }}>
            <StateGlyph kind="decide" size={12} />
            <span>{othersNotice(othersPending)}</span>
          </span>
        )}
      </div>

      {error !== null && <ErrorNote>{error}</ErrorNote>}

      {!loaded && error === null ? (
        <Loading />
      ) : interactions.length === 0 ? (
        <div style={{ maxWidth: 900 }}>
          <Empty title="没有在等你决定的事情" detail="成员有问题或需要授权删除时，会在这里出现，并注明等了多久。" />
        </div>
      ) : (
        <div className="col" style={{ gap: 12, maxWidth: 900 }}>
          {questions.map((interaction) => (
            <QuestionCard
              key={interaction.interactionId}
              interaction={interaction}
              session={sessionOf(interaction)}
              onRespond={respond}
              onOpenSession={openSession}
            />
          ))}
          {confirmations.map((interaction) => (
            <DeleteCard
              key={interaction.interactionId}
              interaction={interaction}
              session={sessionOf(interaction)}
              onRespond={respond}
              onOpenSession={openSession}
            />
          ))}
        </div>
      )}

      {residualCount > 0 && (
        <div className="col" style={{ gap: 6, maxWidth: 900, paddingTop: 6 }}>
          <span className="cap">也需要你看一眼</span>
          <a
            className="row card t13"
            href="/v6/workspace"
            style={{ padding: '10px 14px' }}
            onClick={(event) => {
              event.preventDefault();
              navigate('/v6/workspace');
            }}
          >
            <StateGlyph kind="decide" size={13} />
            <span className="sp">Git 工作区有 {residualCount} 个残留</span>
            <span className="t12 f2">去处理 ›</span>
          </a>
        </div>
      )}

      <span className="t12 f3">答复直接回到提问的成员；答复已收到和执行结果会分开显示。处理完这里，工作会自己继续。</span>
    </div>
  );
}

function QuestionCard({
  interaction,
  session,
  onRespond,
  onOpenSession,
}: {
  interaction: InteractionRow;
  session: SessionRow | null;
  onRespond: (interaction: InteractionRow, response: string | boolean) => Promise<void>;
  onOpenSession: (sessionId: string | null) => void;
}): JSX.Element {
  const options = interaction.options ?? [];
  const confirmOnly = interaction.method === 'confirm' && options.length === 0;
  const [selected, setSelected] = useState<number | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [custom, setCustom] = useState('');
  const [busy, setBusy] = useState(false);
  const canConfirm = !busy && (confirmOnly || selected !== null || custom.trim() !== '');

  const confirm = async (): Promise<void> => {
    if (!canConfirm) return;
    const response = confirmOnly ? true : selected !== null ? (options[selected] ?? '') : custom.trim();
    setBusy(true);
    try {
      await onRespond(interaction, response);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="col card" style={{ padding: '16px 18px', gap: 10, borderColor: 'var(--dec)' }} aria-label="问题">
      <div className="row">
        <StateGlyph kind="decide" size={14} />
        <span className="t12 b6 c-dec">问题</span>
        <span className="t12 f2 ell sp">{cardMeta(interaction, session, true)}</span>
      </div>
      <div className="b6" style={{ fontSize: 15 }}>{interaction.title}</div>
      {interaction.message !== null && interaction.message !== '' && <p className="t13 f2">{interaction.message}</p>}
      {confirmOnly ? (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn pri sm" disabled={busy} onClick={() => void onRespond(interaction, true)}>是</button>
          <button type="button" className="btn sm" disabled={busy} onClick={() => void onRespond(interaction, false)}>否</button>
        </div>
      ) : (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {options.map((option, index) => (
            <button
              key={`${index}-${option}`}
              type="button"
              className={`opt${selected === index ? ' on' : ''}`}
              style={{ width: 'auto', flex: '1 1 150px' }}
              disabled={busy}
              onClick={() => {
                setSelected(index);
                setCustom('');
                setCustomOpen(false);
              }}
            >
              <span className="kbd">{index + 1}</span>
              <span className="t13 b5 ell">{option}</span>
            </button>
          ))}
          {options.length === 0 || customOpen ? (
            <div className={`opt${custom.trim() !== '' ? ' on' : ''}`} style={{ width: 'auto', flex: '1 1 200px' }}>
              <span className="kbd">{options.length + 1}</span>
              <input
                autoFocus
                value={custom}
                placeholder="自行输入…"
                onChange={(event) => setCustom(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void confirm();
                  }
                }}
                style={{ border: 0, background: 'transparent', flex: 1, minWidth: 0 }}
              />
            </div>
          ) : (
            <button
              type="button"
              className="opt dashed"
              style={{ width: 'auto', flex: '0 0 auto' }}
              disabled={busy}
              onClick={() => {
                setCustomOpen(true);
                setSelected(null);
              }}
            >
              <span className="kbd">{options.length + 1}</span>
              <span className="t13 b5">自行输入…</span>
            </button>
          )}
          <button type="button" className="btn pri sm" disabled={!canConfirm} onClick={() => void confirm()}>
            确认
          </button>
        </div>
      )}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <EnterSessionLink sessionId={interaction.sourceSessionId} onOpen={onOpenSession} />
      </div>
    </article>
  );
}

function DeleteCard({
  interaction,
  session,
  onRespond,
  onOpenSession,
}: {
  interaction: InteractionRow;
  session: SessionRow | null;
  onRespond: (interaction: InteractionRow, response: string | boolean) => Promise<void>;
  onOpenSession: (sessionId: string | null) => void;
}): JSX.Element {
  const options = interaction.options ?? [];
  const [busy, setBusy] = useState(false);

  const respond = async (response: string): Promise<void> => {
    setBusy(true);
    try {
      await onRespond(interaction, response);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="col card" style={{ padding: '16px 18px', gap: 10, borderColor: 'var(--bad)' }} aria-label="删除确认">
      <div className="row">
        <StateGlyph kind="decide" size={14} />
        <span className="t12 b6 c-dec">删除确认</span>
        <span className="t12 f2 ell sp">{cardMeta(interaction, session, false)}</span>
      </div>
      <div className="b6" style={{ fontSize: 15 }}>{interaction.title}</div>
      {interaction.message !== null && interaction.message !== '' && <pre className="pre">{interaction.message}</pre>}
      <p className="t12 f2">沙箱生效时普通删除不再询问；删除未跟踪文件这类不可恢复的操作仍会先确认。</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {options.map((option, index) => {
          const label = deleteOptionLabel(option);
          return (
            <button
              key={`${index}-${option}`}
              type="button"
              className={`btn sm${label === '允许这一次' ? ' pri' : ''}`}
              disabled={busy}
              onClick={() => void respond(option)}
            >
              {label}
            </button>
          );
        })}
        <span className="sp" />
        <EnterSessionLink sessionId={interaction.sourceSessionId} onOpen={onOpenSession} />
      </div>
    </article>
  );
}

function EnterSessionLink({ sessionId, onOpen }: { sessionId: string | null; onOpen: (sessionId: string | null) => void }): JSX.Element {
  return (
    <a
      className="t12"
      href="/v6"
      style={{ textDecoration: 'underline', textUnderlineOffset: 2 }}
      onClick={(event) => {
        event.preventDefault();
        onOpen(sessionId);
      }}
    >
      进入会话
    </a>
  );
}

/** Canonical deletion-confirmation labels; unmapped options keep the server's wording. */
function deleteOptionLabel(option: string): string {
  if (/信任|trust/i.test(option)) return '本会话完全信任';
  if (/拒绝|reject|deny/i.test(option)) return '拒绝';
  if (/允许|allow|approve|permit/i.test(option)) return '允许这一次';
  return option;
}

function cardMeta(interaction: InteractionRow, session: SessionRow | null, withWait: boolean): string {
  const parts: string[] = [];
  if (session?.title) parts.push(session.title);
  if (interaction.taskId !== null) parts.push(interaction.taskId);
  if (session !== null) parts.push(ROLE_NAMES[session.roleId] ?? session.roleId);
  if (withWait) {
    const wait = waitLabel(interaction.createdAt);
    if (wait !== '') parts.push(wait);
  }
  return parts.join(' · ');
}

function waitLabel(createdAt: string): string {
  const startedAt = new Date(createdAt).getTime();
  if (Number.isNaN(startedAt)) return '';
  const minutes = Math.max(1, Math.floor((Date.now() - startedAt) / 60000));
  if (minutes < 60) return `等了 ${minutes} 分钟`;
  return `等了 ${Math.floor(minutes / 60)} 小时`;
}

function othersNotice(rows: { name: string; count: number }[]): string {
  if (rows.length === 1) {
    const first = rows[0];
    return first === undefined ? '' : `${first.name} 还有 ${first.count} 件`;
  }
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  return `${rows.length} 个项目还有 ${total} 件`;
}

function projectNameOf(project: ProjectRow): string {
  const segments = project.realPath.split('/').filter(Boolean);
  return segments[segments.length - 1] ?? project.realPath;
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

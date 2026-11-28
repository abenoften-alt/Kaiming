import { useEffect, useMemo, useState } from 'react';
import type { RpcClient } from '../../api/rpc';
import type { TaskDetail } from '../../state/slot';
import { flowOf } from '../../chat/task-flow';
import { baseDirOf } from '../../files/paths';
import { resolveLink } from '../../files/link-target';
import { MarkdownView } from '../../files/MarkdownView';
import { Markdown } from '../../chat/Markdown';
import { useI18n } from '../../i18n/I18nProvider';

export interface V6TaskLedgerProps {
  readonly rpc: RpcClient;
  readonly projectId: string;
  readonly detail: TaskDetail | null;
  readonly pendingQuestions: number;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onOpenFile: (path: string, taskId?: string) => void;
  readonly projectRealPath: string;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onCancel: () => void;
  readonly onFollowMember?: (sessionId: string) => void;
  readonly controlPending: 'pause' | 'resume' | 'cancel' | null;
}

const PHASES: Record<string, string> = {
  clarify: '澄清',
  analyze: '分析',
  design: '设计',
  plan: '计划',
  develop: '开发',
  review: '审核',
  test: '测试',
  settle: '结算',
};

const OPEN = new Set(['active', 'waiting', 'pausing', 'paused', 'cancelling']);

function phaseName(phase: string): string {
  return PHASES[phase] ?? phase;
}

function duration(from: string | null | undefined, to: string | null | undefined): string {
  if (from === undefined || from === null) return '';
  const start = new Date(from).getTime();
  const end = to === undefined || to === null ? Date.now() : new Date(to).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return '';
  const sec = Math.round((end - start) / 1000);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

function StatusGlyph({ kind }: { kind: 'run' | 'dec' | 'ok' | 'bad' | 'idle' }) {
  const glyph = kind === 'run' ? '◉' : kind === 'dec' ? '◆' : kind === 'ok' ? '●' : kind === 'bad' ? '■' : '○';
  return <span className={`v6-glyph ${kind}`} aria-hidden="true">{glyph}</span>;
}

export function V6TaskLedger({
  rpc,
  projectId,
  detail,
  pendingQuestions,
  open,
  onClose,
  onOpenFile,
  projectRealPath,
  onPause,
  onResume,
  onCancel,
  onFollowMember,
  controlPending,
}: V6TaskLedgerProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<'progress' | 'plan' | 'reports'>('progress');
  const [plan, setPlan] = useState<string | null>(null);
  const [openReport, setOpenReport] = useState<string | null>(null);
  const [report, setReport] = useState<{ text: string; truncated: boolean; path: string; relativePath: string | null } | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);

  const task = detail?.task ?? null;
  useEffect(() => {
    setTab('progress');
    setOpenReport(null);
    setReport(null);
    setReportError(null);
    setPlan(null);
    if (task === null) return;
    let cancelled = false;
    void rpc
      .call<{ plan: { markdown: string } | null }>('task.get', { projectId, taskId: task.taskId, includePlan: true })
      .then((read) => {
        if (!cancelled) setPlan(read.plan?.markdown ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [rpc, projectId, task?.taskId]);

  useEffect(() => {
    if (openReport === null || task === null) return;
    let cancelled = false;
    setReport(null);
    setReportError(null);
    void rpc
      .call<{ text: string; truncated: boolean; path: string; relativePath?: string | null }>('task.report.get', {
        projectId,
        taskId: task.taskId,
        resultId: openReport,
      })
      .then((read) => {
        if (!cancelled) setReport({ text: read.text, truncated: read.truncated, path: read.path, relativePath: read.relativePath ?? null });
      })
      .catch((error: unknown) => {
        if (!cancelled) setReportError(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
    };
  }, [rpc, projectId, task, openReport]);

  const flow = useMemo(
    () => (detail === null ? [] : flowOf({ task: detail.task, members: detail.members, pendingQuestions })),
    [detail, pendingQuestions],
  );

  if (detail === null || task === null) {
    return (
      <aside className={`v6-ledger${open ? ' open' : ''}`} aria-label="Task 账本">
        <div className="v6-lg-head">
          <div className="top">
            <span className="cap">Task 账本</span>
            <span className="sp" />
            <button type="button" className="btn gh ic sm v6-ledger-close" onClick={onClose} title="关闭">×</button>
          </div>
          <div className="b6">这个会话没有 Task</div>
          <div className="t13 f2">只是讨论。你说“记下来”会记一条待办；说“实施”或“先设计”才会建 Task。</div>
        </div>
        <div className="v6-lg-body">
          <div className="v6-lg-empty">
            <span className="cap">Task 账本</span>
            <span className="b6">还没有 Task</span>
            <span className="t13 f2">讨论不产生 Task。开始实施或设计后，这里会出现计划、阶段和报告。</span>
          </div>
        </div>
      </aside>
    );
  }

  const state = task.status === 'completed'
    ? { kind: 'ok' as const, label: '已完成' }
    : task.status === 'cancelled'
      ? { kind: 'bad' as const, label: '已取消' }
      : pendingQuestions > 0
        ? { kind: 'dec' as const, label: '等你回答' }
        : task.status === 'paused'
          ? { kind: 'idle' as const, label: '已暂停' }
          : { kind: 'run' as const, label: '实施中' };
  const realSteps = flow.filter((step) => step.kind !== 'plan');
  const done = realSteps.filter((step) => step.done).length;
  const reports = detail.results;
  const review = reports.some((entry) => entry.kind.toLowerCase().includes('review') && entry.verdict === 'pass');
  const test = task.requiresTest === false || reports.some((entry) => entry.kind.toLowerCase().includes('test') && entry.verdict === 'pass');
  const settle = reports.some((entry) => entry.kind.toLowerCase().includes('settle')) || task.status === 'completed';
  const checks = [
    { label: 'Plan 有验收与范围', done: plan !== null && plan.trim() !== '', detail: plan === null ? 'Plan 尚未读取' : 'Plan 已保存' },
    { label: '独立审核通过', done: review, detail: review ? '有通过报告' : '尚无独立审核通过' },
    { label: '独立测试通过', done: test, detail: test ? '通过或本 Task 不需要测试' : '尚无独立测试通过' },
    { label: '结算报告与规格、待办更新', done: settle, detail: settle ? '已结算' : '等待结算' },
    { label: '交付文件已提交', done: task.status === 'completed', detail: task.status === 'completed' ? '已提交' : '收口时核对' },
  ] as const;

  return (
    <aside className={`v6-ledger${open ? ' open' : ''}`} aria-label="Task 账本" data-testid="v6-task-ledger">
      <div className="v6-lg-head">
        <div className="top">
          <span className="mono id">{task.taskId}</span>
          <span className={`st ${state.kind}`}><StatusGlyph kind={state.kind} />{state.label}</span>
          <span className="sp" />
          <span className="mono t11 f3">{duration(task.createdAt, OPEN.has(task.status) ? undefined : task.updatedAt)}</span>
          <button type="button" className="btn gh ic sm v6-ledger-close" onClick={onClose} title="关闭">×</button>
        </div>
        <div className="goal">{task.goal}</div>
        <div className="v6-lg-meta">
          <span className="chip">{task.type === 'write' ? '实施' : '只读'}</span>
          {task.verificationProfile !== undefined && task.verificationProfile !== null && (
            <span className="chip">验证档 <span className="mono t11">{task.verificationProfile}</span></span>
          )}
          {task.branchName !== null && task.branchName !== undefined && (
            <button type="button" className="chip" onClick={() => onOpenFile('.', task.taskId)} title={task.workspacePath ?? ''}>
              <span className="mono t11">⎇ {task.branchName}</span>
            </button>
          )}
        </div>
        <div className="v6-lg-actions">
          {task.status === 'paused' ? (
            <button type="button" className="btn sm" disabled={controlPending !== null} onClick={onResume}>{controlPending === 'resume' ? '继续中…' : '继续'}</button>
          ) : (
            <button type="button" className="btn sm" disabled={controlPending !== null || !OPEN.has(task.status)} onClick={onPause}>{controlPending === 'pause' ? '暂停中…' : '暂停'}</button>
          )}
          <button type="button" className="btn gh sm" disabled={controlPending !== null || !OPEN.has(task.status)} onClick={onCancel}>取消 Task</button>
          <span className="sp" />
          <span className="mono t11 f3">{done}/{realSteps.length}</span>
        </div>
      </div>
      <div className="v6-lg-tabs" role="tablist">
        <button type="button" className={`tab${tab === 'progress' ? ' on' : ''}`} onClick={() => setTab('progress')}>进展</button>
        <button type="button" className={`tab${tab === 'plan' ? ' on' : ''}`} onClick={() => setTab('plan')}>Plan</button>
        <button type="button" className={`tab${tab === 'reports' ? ' on' : ''}`} onClick={() => setTab('reports')}>报告 · {reports.length}</button>
      </div>
      <div className="v6-lg-body">
        {tab === 'progress' && (
          <>
            <div className="v6-lg-section">
              {flow.length === 0 && <div className="v6-lg-empty">尚未进入阶段。</div>}
              {flow.map((step, index) => {
                const members = detail.members.filter((member) => member.phase === step.phase);
                const active = flow.findIndex((entry) => entry.kind !== 'plan' && !entry.done) === index;
                return (
                  <div className="v6-ph" key={`${step.phase}-${step.round}`}>
                    <span className={`ln${step.kind === 'plan' ? ' dash' : step.done ? '' : ' run'}`} aria-hidden="true" />
                    <span className={`v6-node${step.done ? ' done' : step.kind === 'plan' ? ' plan' : active ? ' run' : ''}`} aria-hidden="true">{step.done ? '✓' : ''}</span>
                    <div className="v6-ph-body">
                      <div className="v6-ph-h">
                        <span>{phaseName(step.phase)}</span>
                        {step.round > 1 && <span className="n">· 第 {step.round} 轮</span>}
                        {step.members > 0 && <span className="n">{step.members} 人</span>}
                        {active && <span className="c-run t11">当前</span>}
                      </div>
                      {step.kind === 'plan' && <span className="note">计划内 · 尚未开始</span>}
                      {members.map((member) => (
                        <button type="button" className="member" key={member.sessionId} onClick={() => onFollowMember?.(member.sessionId)} disabled={onFollowMember === undefined}>
                          <StatusGlyph kind={member.activity === 'processing' ? 'run' : member.lastInputStatus === 'completed' ? 'ok' : member.lastInputStatus === 'failed' ? 'bad' : 'idle'} />
                          <span className="ell">{member.label === '' ? member.roleId : member.label}</span>
                          <span className="dur">{duration(member.executionStartedAt, member.executionEndedAt)}</span>
                        </button>
                      ))}
                      {step.members === 0 && step.kind !== 'plan' && <span className="note">等待派发</span>}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="v6-lg-section">
              <div className="cap">完成条件 · 程序核对</div>
              {checks.map((check) => (
                <div key={check.label} className={`v6-check ${check.done ? 'done' : ''}`}>
                  <span className="glyph">{check.done ? '✓' : '○'}</span>
                  <span className="col">
                    <span>{check.label}</span>
                    <span className="why">{check.detail}</span>
                  </span>
                </div>
              ))}
            </div>
            {detail.scopeCheck !== undefined && (
              <div className="v6-lg-section">
                <div className="cap">范围检查</div>
                <div className="v6-scope">
                  声明 {detail.scopeCheck.declared?.length ?? 0} 个路径，越界 {detail.scopeCheck.outOfScope.length}
                  {detail.scopeCheck.outOfScope.length > 0 && <div className="c-bad">{detail.scopeCheck.outOfScope.join(', ')}</div>}
                </div>
              </div>
            )}
          </>
        )}
        {tab === 'plan' && (
          <div className="v6-lg-section">
            <div className="cap">总体 Plan</div>
            {plan === null || plan.trim() === '' ? (
              <div className="f3 t13">Plan 尚未保存或不可读。</div>
            ) : (
              <div className="md"><Markdown text={plan} /></div>
            )}
          </div>
        )}
        {tab === 'reports' && (
          <div className="v6-lg-section">
            {report === null && reports.length === 0 && <div className="f3 t13">还没有报告。</div>}
            {reports.map((entry) => (
              <button type="button" key={entry.resultId} className="v6-report-row" onClick={() => setOpenReport(entry.resultId)}>
                <StatusGlyph kind={entry.verdict === 'pass' ? 'ok' : entry.verdict === 'fail' ? 'bad' : 'idle'} />
                <span className="ell">{entry.summary ?? entry.label ?? entry.resultId}</span>
                <span className="sp" />
                <span className="kind">{entry.kind}</span>
              </button>
            ))}
            {reportError !== null && <div className="c-bad t12">{reportError}</div>}
            {report !== null && (
              <div className="v6-report-view">
                <div className="row">
                  <button type="button" className="btn gh sm" onClick={() => { setOpenReport(null); setReport(null); }}>返回报告列表</button>
                  <span className="sp" />
                  {report.relativePath !== null && (
                    <button type="button" className="btn gh sm" onClick={() => onOpenFile(report.relativePath ?? '', task.taskId)}>在文件里打开</button>
                  )}
                </div>
                <MarkdownView
                  text={report.text}
                  path={report.relativePath ?? report.path}
                  truncated={report.truncated}
                  resolveLink={(href) => resolveLink(href, projectRealPath, baseDirOf(report.relativePath))}
                  onOpenProjectFile={onOpenFile}
                  onOutside={() => undefined}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}

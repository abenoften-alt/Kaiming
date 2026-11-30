import { useEffect, useMemo, useState, type JSX } from 'react';
import type { TaskDetail, TaskMember } from '../data/slot';
import { StateGlyph, Icon } from '../design/Icon';
import { Markdown } from './Markdown';
import { flowOf } from './task-flow';
import { rosterGroupsOf } from './roster';
import { phaseLabel, taskStatusLabel } from './labels';
import { formatDuration } from './transcript';

export interface TaskLedgerProps {
  readonly detail: TaskDetail;
  readonly pendingQuestions: number;
  readonly plan: { readonly markdown: string; readonly current: boolean } | null;
  readonly report: { readonly title: string; readonly text: string } | null;
  readonly onClose?: (() => void) | undefined;
  readonly onLoadPlan: () => void;
  readonly onLoadReport: (resultId: string) => void;
  readonly onControl: (command: 'pause' | 'resume' | 'cancel') => void;
  readonly controlBusy: 'pause' | 'resume' | 'cancel' | null;
}

type Tab = 'progress' | 'plan' | 'report';

export function TaskLedger({ detail, pendingQuestions, plan, report, onClose, onLoadPlan, onLoadReport, onControl, controlBusy }: TaskLedgerProps): JSX.Element {
  const [tab, setTab] = useState<Tab>('progress');
  const [now, setNow] = useState(() => Date.now());
  const { task } = detail;
  const running = detail.members.some((member) => member.activity === 'processing');
  useEffect(() => {
    if (!running && task.status !== 'active' && task.status !== 'waiting') return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running, task.status]);

  const memberResults = useMemo(
    () => new Map(detail.members.map((member) => [member.sessionId, [...detail.results].reverse().find((result) => result.sessionId === member.sessionId) ?? null] as const)),
    [detail.members, detail.results],
  );
  const flowMembers = detail.members.map((member) => ({
    phase: member.phase,
    activity: member.activity,
    lastInputStatus: member.lastInputStatus,
    reportMissing: member.reportMissing,
    waitingUser: false,
    latestVerdict: memberResults.get(member.sessionId)?.verdict ?? null,
  }));
  const flow = flowOf({ task, members: flowMembers, pendingQuestions });
  const groups = rosterGroupsOf(detail.members, task.phase);
  const settled = detail.members.filter((member) => member.lastInputStatus === 'completed' || member.lastInputStatus === 'failed' || member.lastInputStatus === 'stopped' || member.lastInputStatus === 'interrupted').length;
  const statusKind = statusKindOf(task.status);
  const reviews = detail.results.filter((result) => result.kind === 'review');
  const tests = detail.results.filter((result) => result.kind === 'test');
  const settlements = detail.results.filter((result) => result.kind === 'settlement');
  const investigations = detail.results.filter((result) => result.kind === 'investigation');
  const reviewPassed = reviews.some((result) => result.verdict === 'passed');
  const reviewFailed = reviews.some((result) => result.verdict === 'failed');
  const testPassed = tests.some((result) => result.verdict === 'passed');
  const testFailed = tests.some((result) => result.verdict === 'failed');

  const conditions = task.type === 'read'
    ? [
        { label: 'Plan 有目标与范围', state: plan === null ? 'plan' as const : plan.current ? 'done' as const : 'block' as const, note: plan === null ? '读取中' : plan.current ? undefined : '文件已变化' },
        { label: '调查报告已提交', state: investigations.length > 0 ? 'done' as const : 'plan' as const, note: investigations.length > 0 ? undefined : '待执行' },
        { label: '结算报告已保存', state: settlements.length > 0 ? 'done' as const : 'plan' as const, note: settlements.length > 0 ? undefined : '待执行' },
      ]
    : [
        { label: 'Plan 有验收与范围', state: plan === null ? 'plan' as const : plan.current ? 'done' as const : 'block' as const, note: plan === null ? '读取中' : plan.current ? undefined : '文件已变化' },
        { label: '独立审核通过', state: reviewPassed ? 'done' as const : reviewFailed ? 'block' as const : 'plan' as const, note: reviewPassed ? undefined : reviewFailed ? '未通过' : '未开始' },
        { label: '独立测试通过', state: task.requiresTest === false ? 'plan' as const : testPassed ? 'done' as const : testFailed ? 'block' as const : 'plan' as const, note: task.requiresTest === false ? '不适用' : testPassed ? undefined : testFailed ? '未通过' : '未开始' },
        { label: '结算报告与规格、待办更新', state: settlements.length > 0 ? 'done' as const : 'plan' as const, note: settlements.length > 0 ? undefined : '未开始' },
        { label: '交付文件已提交', state: task.status === 'completed' ? 'done' as const : 'plan' as const, note: task.status === 'completed' ? undefined : '收口时核对' },
      ];

  const currentTime = (member: TaskMember): string | null => {
    if (member.executionStartedAt === null || member.executionStartedAt === undefined) return null;
    const start = new Date(member.executionStartedAt).getTime();
    const end = member.executionEndedAt === null || member.executionEndedAt === undefined ? now : new Date(member.executionEndedAt).getTime();
    if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
    return formatDuration(end - start);
  };

  return (
    <aside className="ledger" aria-label="Task 账本" data-testid="v6-task-ledger">
      {onClose !== undefined && (
        <button type="button" className="btn gh sm ledger-close" onClick={onClose} aria-label="关闭 Task 账本">
          <Icon name="close" size={13} />
        </button>
      )}
      <div className="col" style={{ padding: '16px 16px 14px', gap: 8 }}>
        <div className="row">
          <span className="mono t13 b6">{task.taskId}</span>
          <span className={`st ${statusKind}`}>{taskStatusLabel(task.status)}</span>
          <span className="sp" />
          <span className="mono t11 f3">{timeOf(task.updatedAt ?? task.createdAt)}</span>
        </div>
        <div className="b6">{task.goal}</div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <span className="tag">{workKindLabel(task.workKind, task.type)}</span>
          {task.verificationProfile !== null && task.verificationProfile !== undefined && <span className="tag">验证档 {task.verificationProfile}</span>}
          {scopeRef(task) !== null && <span className="tag new">{scopeRef(task)}</span>}
        </div>
        {(task.status === 'active' || task.status === 'waiting' || task.status === 'paused' || task.status === 'pausing') && (
          <div className="row" style={{ gap: 8, marginTop: 2 }}>
            {task.status === 'paused' || task.status === 'pausing' ? (
              <button type="button" className="btn sm" disabled={controlBusy !== null} onClick={() => onControl('resume')}>
                <Icon name="play" size={13} />{controlBusy === 'resume' ? '继续中' : '继续'}
              </button>
            ) : (
              <button type="button" className="btn sm" disabled={controlBusy !== null} onClick={() => onControl('pause')}>
                <Icon name="pause" size={13} />{controlBusy === 'pause' ? '暂停中' : '暂停'}
              </button>
            )}
            <button type="button" className="btn sm" disabled={controlBusy !== null} onClick={() => onControl('cancel')}>
              {controlBusy === 'cancel' ? '取消中' : '取消 Task'}
            </button>
          </div>
        )}
      </div>
      <div className="row" style={{ padding: '0 16px', borderBottom: '1px solid var(--ln)', flex: 'none' }}>
        <button type="button" className={`tab${tab === 'progress' ? ' on' : ''}`} onClick={() => setTab('progress')}>进展</button>
        <button type="button" className={`tab${tab === 'plan' ? ' on' : ''}`} onClick={() => { setTab('plan'); if (plan === null) onLoadPlan(); }}>Plan</button>
        <button type="button" className={`tab${tab === 'report' ? ' on' : ''}`} onClick={() => setTab('report')}>报告{detail.results.length > 0 ? ` · ${detail.results.length}` : ''}</button>
      </div>
      {tab === 'progress' && (
        <div className="col" style={{ overflow: 'auto', minHeight: 0, flex: 1 }}>
          <div className="col" style={{ padding: '14px 16px', gap: 2 }}>
            {flow.map((step, index) => {
              const group = step.kind === 'plan' ? undefined : groups[index];
              return (
                <div key={`${step.phase}-${step.round}-${index}`} className={`ph ${step.kind}${step.done ? ' done' : ''}`} data-phase={step.phase}>
                  <div className="ph-node">
                    <StateGlyph kind={step.done ? 'done' : step.kind === 'plan' ? 'plan' : step.kind === 'run' ? 'run' : step.kind === 'block' ? 'block' : step.kind === 'decide' ? 'decide' : 'idle'} />
                    {index < flow.length - 1 && <span className={`ln${step.kind === 'plan' ? ' dash' : step.kind === 'run' ? ' run' : ''}`} />}
                  </div>
                  <div className="col sp" style={{ gap: 4, paddingBottom: 12 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <span className={`t13${step.done ? ' b6' : ''}`}>{phaseLabel(step.phase)}{step.round > 1 ? ` · 第 ${step.round} 轮` : ''}</span>
                      {step.kind === 'plan' ? <span className="t12 f3">计划内</span> : <span className="t12 f3">{step.members} 名成员</span>}
                      {step.kind === 'plan' && <span className="t12 f3">未开始</span>}
                    </div>
                    {group?.rows.map((member) => {
                      const result = memberResults.get(member.sessionId);
                      const duration = currentTime(member);
                      return (
                        <div key={member.sessionId} className="row t12" style={{ gap: 6, minWidth: 0 }}>
                          <StateGlyph kind={memberGlyph(member, result?.verdict ?? null)} size={12} />
                          <span className="mono f3" style={{ width: 62 }}>{roleLabel(member.roleId)}</span>
                          <span className="ell sp">{member.label}</span>
                          {duration !== null && <span className="mono t11 f3">{duration}</span>}
                          {result !== undefined && result !== null && (
                            <button type="button" className="t12 f2" style={{ border: 0, background: 'transparent', textDecoration: 'underline', padding: 0 }} onClick={() => { setTab('report'); onLoadReport(result.resultId); }}>报告</button>
                          )}
                        </div>
                      );
                    })}
                    {step.kind === 'plan' && <span className="t12 f3" style={{ paddingLeft: 0 }}>主管尚未走到这一步</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {tab === 'plan' && (
        <div className="col" style={{ overflow: 'auto', minHeight: 0, flex: 1, padding: '14px 16px' }}>
          {plan === null ? <div className="t13 f3">正在读取 Plan…</div> : <Markdown text={plan.markdown} />}
        </div>
      )}
      {tab === 'report' && (
        <div className="col" style={{ overflow: 'auto', minHeight: 0, flex: 1, padding: '14px 16px', gap: 8 }}>
          {report === null ? (
            detail.results.length === 0 ? <div className="t13 f3">还没有报告。</div> : detail.results.map((result) => (
              <button key={result.resultId} type="button" className="card row" style={{ padding: '8px 10px', textAlign: 'left', border: '1px solid var(--ln)' }} onClick={() => onLoadReport(result.resultId)}>
                <StateGlyph kind={result.verdict === 'failed' ? 'block' : result.verdict === 'passed' ? 'done' : 'idle'} size={12} />
                <span className="t13 b5">{result.kind}</span>
                <span className="t12 f2 ell sp">{result.summary ?? result.label ?? result.resultId}</span>
                <Icon name="chevron" size={12} />
              </button>
            ))
          ) : (
            <>
              <div className="row"><span className="b6">{report.title}</span></div>
              <Markdown text={report.text} />
            </>
          )}
        </div>
      )}
      <div className="col" style={{ borderTop: '1px solid var(--ln)', padding: '12px 16px 14px', gap: 6, flex: 'none' }}>
        <div className="row"><span className="cap sp">完成条件 · 程序核对</span><span className="mono t11 f3">{conditions.filter((condition) => condition.state === 'done').length} / {conditions.length}</span></div>
        {conditions.map((condition) => (
          <div key={condition.label} className="row t13" style={{ gap: 6 }}>
            <StateGlyph kind={condition.state} size={13} />
            <span className={condition.state === 'done' ? '' : condition.state === 'block' ? 'c-bad' : 'f2'}>{condition.label}</span>
            {condition.note !== undefined && <span className="sp" />}
            {condition.note !== undefined && <span className="t12 f3">{condition.note}</span>}
          </div>
        ))}
        {detail.scopeCheck !== undefined && (
          <div className="row t12 f2" style={{ marginTop: 4 }}>
            <StateGlyph kind={detail.scopeCheck.outOfScope.length === 0 ? 'done' : 'block'} size={12} />
            <span>范围检查：声明 {detail.scopeCheck.declared === null ? 0 : detail.scopeCheck.declared.length} 个路径，越界 {detail.scopeCheck.outOfScope.length}</span>
          </div>
        )}
        <div className="row t12 f3" style={{ marginTop: 2 }}>结算 · {settled} / {detail.members.length} 名成员已停稳</div>
      </div>
    </aside>
  );
}

function statusKindOf(status: string): 'run' | 'dec' | 'ok' | 'bad' | 'unk' | 'idle' {
  if (status === 'active' || status === 'pausing') return 'run';
  if (status === 'waiting' || status === 'paused' || status === 'cancelling') return 'dec';
  if (status === 'completed') return 'ok';
  if (status === 'failed') return 'bad';
  if (status === 'cancelled') return 'idle';
  return 'unk';
}

function workKindLabel(workKind: string | undefined, type: string): string {
  if (workKind === 'implement') return '实施';
  if (workKind === 'design') return '设计';
  if (workKind === 'document') return '文档';
  if (type === 'write') return '实施';
  return '只读';
}

function scopeRef(task: { readonly goal: string; readonly scope: string }): string | null {
  const match = /(B-\d+)/.exec(`${task.goal} ${task.scope}`);
  return match?.[1] ?? null;
}

function timeOf(value: string | undefined): string {
  if (value === undefined || value === '') return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function memberGlyph(member: TaskMember, verdict: string | null): 'run' | 'decide' | 'block' | 'idle' | 'done' {
  if (member.activity === 'processing') return 'run';
  if (member.activity === 'queued') return 'idle';
  if (member.reportMissing === true) return 'block';
  if (member.lastInputStatus === 'failed' || verdict === 'failed' || verdict === 'blocked') return 'block';
  if (member.lastInputStatus === 'completed' && verdict !== 'failed' && verdict !== 'blocked') return 'done';
  return 'idle';
}

function roleLabel(roleId: string): string {
  switch (roleId) {
    case 'developer': return '开发';
    case 'reviewer': return '审核';
    case 'tester': return '测试';
    case 'settler': return '结算';
    case 'designer': return '设计';
    case 'investigator': return '调查';
    case 'chief': return '主管';
    default: return roleId;
  }
}

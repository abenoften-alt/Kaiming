import type { JSX } from 'react';
import { useState } from 'react';
import { Icon, phaseName, StateChip, StateGlyph, timeLabel, workKindName } from '../ui';
import type { TaskDetail, TaskMember, TaskSummary } from '../types';

type ControlCommand = 'pause' | 'resume' | 'cancel';

interface FlowStep {
  phase: string;
  round: number;
  kind: 'run' | 'decide' | 'wait' | 'paused' | 'block' | 'done' | 'idle' | 'plan';
  members: number;
  running: number;
}

export function TaskLedger({
  task,
  onControl,
  onOpenReport,
}: {
  task: TaskDetail | null;
  onControl: (command: ControlCommand) => Promise<void>;
  onOpenReport: (resultId: string) => Promise<void>;
}): JSX.Element {
  const [tab, setTab] = useState<'progress' | 'plan' | 'reports'>('progress');
  if (task === null) return <div className="loading" style={{ padding: 16 }}>读取 Task…</div>;
  const info = task.task;
  const status = taskState(info.status);
  const flow = flowOf(info, task.members);
  const conditions = completionConditions(task);

  return (
    <div className="col" style={{ padding: 16, gap: 14 }}>
      <div className="row">
        <span className="mono b6">{info.taskId}</span>
        <StateChip kind={status.kind} label={status.label} />
        <span className="sp" />
        <span className="mono t12 f3">{timeLabel(info.updatedAt)}</span>
      </div>
      <div className="b6" style={{ fontSize: 15, lineHeight: 1.45 }}>{info.goal}</div>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <span className="chip">{workKindName(info.workKind)}</span>
        {info.verificationProfile !== null && <span className="chip">验证档 <span className="mono t11">{info.verificationProfile}</span></span>}
        {info.backlogIds.map((id) => <span key={id} className="chip mono">{id}</span>)}
        {info.branchName !== null && <span className="chip mono">⎇ {info.branchName}</span>}
      </div>
      {info.summary !== null && info.summary !== '' && <div className="t13 f2">{info.summary}</div>}
      {info.nextStep !== null && info.nextStep !== '' && (
        <div className="row t13 f2">
          <StateGlyph kind="run" size={12} />
          <span className="sp">{info.nextStep}</span>
        </div>
      )}
      {info.blockReason !== null && info.blockReason !== '' && (
        <div className="row t13 c-bad">
          <StateGlyph kind="block" size={12} />
          <span className="sp">{info.blockReason}</span>
        </div>
      )}
      <div className="row" style={{ gap: 6 }}>
        {info.status === 'paused' || info.status === 'pausing' ? (
          <button type="button" className="btn sm" onClick={() => onControl('resume')}>继续</button>
        ) : (
          <button type="button" className="btn sm" onClick={() => onControl('pause')}><Icon name="pause" />暂停</button>
        )}
        <button type="button" className="btn gh sm" onClick={() => onControl('cancel')}>取消 Task</button>
      </div>
      <div className="row" style={{ gap: 18, borderBottom: '1px solid var(--ln)', margin: '6px -16px 0', padding: '0 16px' }}>
        <button type="button" className={`tab${tab === 'progress' ? ' on' : ''}`} onClick={() => setTab('progress')}>进展</button>
        <button type="button" className={`tab${tab === 'plan' ? ' on' : ''}`} onClick={() => setTab('plan')}>Plan</button>
        <button type="button" className={`tab${tab === 'reports' ? ' on' : ''}`} onClick={() => setTab('reports')}>报告 · {task.results.length}</button>
      </div>
      {tab === 'progress' && (
        <div className="col" style={{ gap: 0 }}>
          {flow.map((step, index) => (
            <div key={`${step.phase}-${step.round}-${index}`} className="ph">
              <div className={`ln${step.kind === 'plan' ? ' dash' : step.kind === 'run' ? ' run' : ''}`} />
              <StateGlyph kind={step.kind} />
              <div className="col sp" style={{ gap: 2, paddingBottom: step.kind === 'plan' ? 0 : 4 }}>
                <div className={`t13${step.kind === 'run' ? ' b6 c-run' : ' b5'}`}>
                  {phaseName(step.phase)}{step.round > 1 ? ` · 第 ${step.round} 轮` : ''}
                </div>
                {step.members > 0 && <div className="t12 f3">{step.members} 名成员{step.running > 0 ? ` · ${step.running} 运行中` : ''}</div>}
              </div>
            </div>
          ))}
          {task.members.length > 0 && (
            <>
              <div className="cap" style={{ marginTop: 8 }}>成员</div>
              {task.members.map((member) => (
                <div key={member.sessionId} className="row t12 f2" style={{ minHeight: 28 }}>
                  <StateGlyph kind={memberState(member)} size={12} />
                  <span className="mono">{member.roleId}</span>
                  <span className="ell sp">{phaseName(member.phase)}{member.label === null ? '' : ` · ${member.label}`}</span>
                </div>
              ))}
            </>
          )}
          <div className="col card" style={{ marginTop: 10, padding: 12, gap: 6 }}>
            <div className="row">
              <span className="cap sp">完成条件 · 程序核对</span>
              <span className="mono t11 f3">{conditions.filter((condition) => condition.state === true).length} / {conditions.length}</span>
            </div>
            {conditions.map((condition) => (
              <div key={condition.label} className="row t13">
                <StateGlyph kind={condition.state === true ? 'done' : condition.state === false ? 'block' : 'plan'} size={13} />
                <span className={`sp${condition.state === false ? ' c-bad' : condition.state === undefined ? ' f2' : ''}`}>{condition.label}</span>
                {condition.detail !== undefined && <span className={`t12${condition.state === false ? ' c-bad' : ' f3'}`}>{condition.detail}</span>}
              </div>
            ))}
            <div className="row t12 f2" style={{ paddingTop: 4 }}>
              <StateGlyph kind={task.scopeCheck?.outOfScope.length === 0 ? 'done' : 'decide'} size={12} />
              <span>范围检查：声明 {task.scopeCheck?.declared?.length ?? 0} 个路径，越界 {task.scopeCheck?.outOfScope.length ?? 0}</span>
            </div>
          </div>
        </div>
      )}
      {tab === 'plan' && (task.plan === null ? <div className="empty-note">没有 Plan</div> : <pre className="pre">{task.plan.markdown}</pre>)}
      {tab === 'reports' && (
        <div className="col" style={{ gap: 8 }}>
          {task.results.map((result) => (
            <button key={result.resultId} type="button" className="card" style={{ padding: '10px 12px', textAlign: 'left' }} onClick={() => onOpenReport(result.resultId)}>
              <div className="row">
                <StateChip kind={result.verdict === 'passed' ? 'done' : result.verdict === 'failed' ? 'block' : 'unknown'} label={result.verdict === 'passed' ? '通过' : result.verdict === 'failed' ? '未通过' : '待核实'} small />
                <span className="t11 f3 sp">{resultKindName(result.kind)}</span>
                <span className="mono t11 f3">{timeLabel(result.createdAt)}</span>
              </div>
              <div className="t13" style={{ marginTop: 4 }}>{result.summary}</div>
            </button>
          ))}
          {task.results.length === 0 && <div className="empty-note">还没有报告</div>}
        </div>
      )}
    </div>
  );
}

function taskState(status: string): { kind: 'run' | 'done' | 'block' | 'paused'; label: string } {
  switch (status) {
    case 'completed': return { kind: 'done', label: '已完成' };
    case 'cancelled': return { kind: 'block', label: '已取消' };
    case 'paused': case 'pausing': return { kind: 'paused', label: '已暂停' };
    case 'resuming': case 'processing': return { kind: 'run', label: '运行中' };
    default: return { kind: 'run', label: '实施中' };
  }
}

function memberState(member: TaskMember): 'run' | 'wait' | 'done' | 'block' | 'plan' {
  if (member.activity === 'processing') return 'run';
  if (member.activity === 'queued') return 'wait';
  if (member.lastInputStatus === 'completed') return 'done';
  if (member.lastInputStatus === null) return 'plan';
  return 'block';
}

interface CompletionCondition {
  label: string;
  state: boolean | undefined;
  detail?: string;
}

function completionConditions(task: TaskDetail): CompletionCondition[] {
  const results = task.results;
  const reviews = results.filter((result) => result.kind === 'review');
  const tests = results.filter((result) => result.kind === 'test');
  const settlements = results.filter((result) => result.kind === 'settlement');
  const investigations = results.filter((result) => result.kind === 'investigation');
  const reviewPassed = reviews.some((result) => result.verdict === 'passed');
  const reviewFailed = reviews.some((result) => result.verdict === 'failed');
  const testPassed = tests.some((result) => result.verdict === 'passed');
  const testFailed = tests.some((result) => result.verdict === 'failed');
  const settled = settlements.length > 0;
  const investigated = investigations.length > 0;
  if (task.task.type === 'read') {
    return [
      { label: 'Plan 有目标与范围', state: task.plan !== null },
      { label: '调查报告已提交', state: investigated ? true : undefined, detail: investigated ? '已保存' : '待执行' },
      { label: '结算报告已保存', state: settled ? true : undefined, detail: settled ? '已保存' : '待执行' },
    ];
  }
  return [
    { label: 'Plan 有验收与范围', state: task.plan !== null },
    {
      label: '独立审核通过',
      state: reviewPassed ? true : reviewFailed ? false : undefined,
      detail: reviewPassed ? '通过' : reviewFailed ? '未通过' : '待执行',
    },
    {
      label: '独立测试通过',
      state: task.task.requiresTest ? (testPassed ? true : testFailed ? false : undefined) : true,
      detail: task.task.requiresTest ? (testPassed ? '通过' : testFailed ? '未通过' : '待执行') : '不需要',
    },
    {
      label: '结算报告与规格、待办更新',
      state: settled ? true : undefined,
      detail: settled ? '已保存' : '待执行',
    },
    { label: '交付文件已提交', state: undefined, detail: '收口时核对' },
  ];
}

function resultKindName(kind: string): string {
  switch (kind) {
    case 'review': return '审核';
    case 'test': return '测试';
    case 'settlement': return '结算';
    case 'investigation': return '调查';
    case 'implementation': return '实施';
    case 'recovery': return '恢复';
    default: return kind;
  }
}

function flowOf(task: TaskSummary, members: readonly TaskMember[]): FlowStep[] {
  const phases = new Map<string, number>();
  for (const member of members) phases.set(member.phase, (phases.get(member.phase) ?? 0) + 1);
  const steps: FlowStep[] = [...phases.entries()].map(([phase, count], index) => {
    const phaseMembers = members.filter((member) => member.phase === phase);
    return {
      phase,
      round: index + 1,
      kind: phaseMembers.some((member) => member.activity === 'processing')
        ? 'run'
        : phaseMembers.some((member) => member.lastInputStatus === 'failed')
          ? 'block'
          : 'done',
      members: count,
      running: phaseMembers.filter((member) => member.activity === 'processing').length,
    };
  });
  const order = ['clarify', 'analyze', 'design', 'plan', 'develop', 'review', 'test', 'settle'];
  const current = Math.max(order.indexOf(task.phase), ...steps.map((step) => order.indexOf(step.phase)));
  const sequence = task.workKind === 'design' ? ['clarify', 'analyze', 'design', 'review', 'settle'] : ['plan', 'develop', 'review', ...(task.requiresTest ? ['test'] : []), 'settle'];
  const tail = sequence.filter((phase) => order.indexOf(phase) > current).map((phase): FlowStep => ({ phase, round: 1, kind: 'plan', members: 0, running: 0 }));
  return [...steps, ...tail];
}

export function TaskLedgerEmpty(): JSX.Element {
  return (
    <div className="ledger-empty">
      <div className="t11 f3 b6">Task 账本</div>
      <div className="ledger-empty-title">还没有 Task</div>
      <div className="ledger-empty-detail">讨论不产生 Task。开始实施或设计后，这里会出现计划、阶段和报告。</div>
    </div>
  );
}

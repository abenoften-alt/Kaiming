import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { TaskDetail } from '../data/slot';
import { StateGlyph, Icon } from '../design/Icon';
import { Markdown } from './Markdown';
import { currentStepIndex, flowOf } from './task-flow';
import { rosterGroupsOf } from './roster';
import { phaseLabel, taskStatusLabel } from './labels';
import { Elapsed } from './Elapsed';
import { flowMembersOf, isTerminalStatus, memberGlyph, roleLabel, statusKindOf, taskEndedAt } from './task-view';
import { useI18n, type Translate } from '../i18n/I18nProvider';

export interface TaskLedgerProps {
  readonly detail: TaskDetail;
  readonly pendingQuestions: number;
  readonly plan: { readonly markdown: string; readonly current: boolean } | null;
  readonly report: { readonly title: string; readonly text: string } | null;
  readonly onLink?: (href: string) => boolean;
  readonly onClose?: (() => void) | undefined;
  readonly onOpenMember: (sessionId: string) => void;
  readonly onLoadPlan: () => void;
  readonly onLoadReport: (resultId: string) => void;
  readonly onControl: (command: 'pause' | 'resume' | 'cancel') => void;
  readonly controlBusy: 'pause' | 'resume' | 'cancel' | null;
}

type Tab = 'progress' | 'plan' | 'report';

export function TaskLedger({ detail, pendingQuestions, plan, report, onClose, onOpenMember, onLoadPlan, onLoadReport, onControl, controlBusy, onLink }: TaskLedgerProps): JSX.Element {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>('progress');
  const { task } = detail;

  const memberResults = useMemo(
    () => new Map(detail.members.map((member) => [member.sessionId, [...detail.results].reverse().find((result) => result.sessionId === member.sessionId) ?? null] as const)),
    [detail.members, detail.results],
  );
  const flow = flowOf({ task, members: flowMembersOf(detail), pendingQuestions });
  const groups = rosterGroupsOf(detail.members, task.phase);

  // The progress tab follows the Task's own current phase, never individual member updates.
  // A manual scroll pauses following; the explicit button resumes it.
  const [followCurrent, setFollowCurrent] = useState(true);
  const progressRef = useRef<HTMLDivElement | null>(null);
  const stepRefs = useRef<Array<HTMLDivElement | null>>([]);
  const followRef = useRef(true);
  const lastActiveKey = useRef<string | null>(null);
  const lastTaskId = useRef<string | null>(null);
  const suppressScrollUntil = useRef(0);
  const activeIndex = currentStepIndex(task, groups, flow);
  const activeStep = activeIndex >= 0 ? flow[activeIndex] : undefined;
  const activeKey = `${task.taskId}:${task.phase}:${activeStep?.phase ?? ''}:${String(activeStep?.round ?? 0)}`;

  const centerActive = (behavior: ScrollBehavior): void => {
    const scroller = progressRef.current;
    const target = stepRefs.current[activeIndex] ?? null;
    if (scroller === null || target === null) return;
    const scrollerRect = scroller.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const top = scroller.scrollTop + (targetRect.top - scrollerRect.top) - (scroller.clientHeight - targetRect.height) / 2;
    suppressScrollUntil.current = Date.now() + 900;
    scroller.scrollTo({ top: Math.max(0, top), behavior });
  };

  useEffect(() => {
    if (tab !== 'progress') {
      lastActiveKey.current = null;
      return undefined;
    }
    if (lastTaskId.current !== task.taskId) {
      lastTaskId.current = task.taskId;
      followRef.current = true;
      setFollowCurrent(true);
      lastActiveKey.current = null;
    }
    if (lastActiveKey.current === null) {
      followRef.current = true;
      setFollowCurrent(true);
    }
    if (activeIndex < 0 || activeKey === lastActiveKey.current || progressRef.current === null) return undefined;
    lastActiveKey.current = activeKey;
    if (!followRef.current) return undefined;
    const frame = window.requestAnimationFrame(() => {
      centerActive(window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
    });
    return () => window.cancelAnimationFrame(frame);
  }, [tab, activeKey, task.taskId]);

  const handleProgressScroll = (): void => {
    if (Date.now() < suppressScrollUntil.current || !followRef.current) return;
    followRef.current = false;
    setFollowCurrent(false);
  };

  const resumeFollow = (): void => {
    followRef.current = true;
    setFollowCurrent(true);
    centerActive(window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
  };
  const settled = detail.members.filter((member) => member.lastInputStatus === 'completed' || member.lastInputStatus === 'failed' || member.lastInputStatus === 'stopped' || member.lastInputStatus === 'interrupted').length;
  const statusKind = statusKindOf(task.status);
  const terminal = isTerminalStatus(task.status);
  const reviews = detail.results.filter((result) => result.kind === 'review');
  const tests = detail.results.filter((result) => result.kind === 'test');
  const settlements = detail.results.filter((result) => result.kind === 'settlement');
  const investigations = detail.results.filter((result) => result.kind === 'investigation');
  const lastReview = reviews[reviews.length - 1];
  const lastTest = tests[tests.length - 1];
  const reviewPassed = lastReview?.verdict === 'passed';
  const reviewFailed = lastReview?.verdict === 'failed';
  const testPassed = lastTest?.verdict === 'passed';
  const testFailed = lastTest?.verdict === 'failed';

  const conditions = task.type === 'read'
    ? [
        { label: t('task.condition.planRead'), state: plan === null ? 'plan' as const : plan.current ? 'done' as const : 'block' as const, note: plan === null ? t('task.condition.reading') : plan.current ? undefined : t('task.condition.fileChanged') },
        { label: t('task.condition.investigation'), state: investigations.length > 0 ? 'done' as const : 'plan' as const, note: investigations.length > 0 ? undefined : t('task.condition.pending') },
        { label: t('task.condition.settlement'), state: settlements.length > 0 ? 'done' as const : 'plan' as const, note: settlements.length > 0 ? undefined : t('task.condition.pending') },
      ]
    : [
        { label: t('task.condition.planWrite'), state: plan === null ? 'plan' as const : plan.current ? 'done' as const : 'block' as const, note: plan === null ? t('task.condition.reading') : plan.current ? undefined : t('task.condition.fileChanged') },
        { label: t('task.condition.review'), state: reviewPassed ? 'done' as const : reviewFailed ? 'block' as const : 'plan' as const, note: reviewPassed ? undefined : reviewFailed ? t('common.member.notPassed') : t('common.member.notStarted') },
        { label: t('task.condition.test'), state: task.requiresTest === false ? 'plan' as const : testPassed ? 'done' as const : testFailed ? 'block' as const : 'plan' as const, note: task.requiresTest === false ? t('task.condition.notApplicable') : testPassed ? undefined : testFailed ? t('common.member.notPassed') : t('common.member.notStarted') },
        { label: t('task.condition.settlementDocs'), state: settlements.length > 0 ? 'done' as const : 'plan' as const, note: settlements.length > 0 ? undefined : t('common.member.notStarted') },
        { label: t('task.condition.delivery'), state: task.status === 'completed' ? 'done' as const : 'plan' as const, note: task.status === 'completed' ? undefined : t('task.condition.checkAtClose') },
      ];

  const endedAt = taskEndedAt(task);

  return (
    <aside className="ledger" aria-label={t('task.ledger')} data-testid="v6-task-ledger">
      {onClose !== undefined && (
        <button type="button" className="btn gh sm ledger-close" onClick={onClose} aria-label={t('task.ledgerClose')}>
          <Icon name="close" size={13} />
        </button>
      )}
      <div className="col" style={{ padding: '16px 16px 14px', gap: 8 }}>
        <div className="row">
          <span className="mono t13 b6">{task.taskId}</span>
          <span className={`st ${statusKind}`} data-testid="v6-task-status">{taskStatusLabel(task.status, t)}</span>
          <span className="sp" />
          <Elapsed className="mono t11 f3" testId="v6-task-elapsed" startedAt={task.createdAt} endedAt={endedAt} />
          <span className="mono t11 f3">{timeOf(task.updatedAt ?? task.createdAt)}</span>
        </div>
        <div className="b6 ledger-goal" title={task.goal}>{task.goal}</div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <span className="tag">{workKindLabel(task.workKind, task.type, t)}</span>
          {task.verificationProfile !== null && task.verificationProfile !== undefined && <span className="tag">{t('task.verificationProfile', { profile: task.verificationProfile })}</span>}
          {scopeRef(task) !== null && <span className="tag new">{scopeRef(task)}</span>}
        </div>
        {(task.status === 'active' || task.status === 'waiting' || task.status === 'paused' || task.status === 'pausing') && (
          <div className="row" style={{ gap: 8, marginTop: 2 }}>
            {task.status === 'paused' || task.status === 'pausing' ? (
              <button type="button" className="btn sm" disabled={controlBusy !== null} onClick={() => onControl('resume')}>
                <Icon name="play" size={13} />{controlBusy === 'resume' ? t('chat.control.resuming') : t('chat.control.resume')}
              </button>
            ) : (
              <button type="button" className="btn sm" disabled={controlBusy !== null} onClick={() => onControl('pause')}>
                <Icon name="pause" size={13} />{controlBusy === 'pause' ? t('chat.control.pausing') : t('chat.control.pause')}
              </button>
            )}
            <button type="button" className="btn sm" disabled={controlBusy !== null} onClick={() => onControl('cancel')}>
              {controlBusy === 'cancel' ? t('chat.control.cancelling') : t('chat.control.cancelTask')}
            </button>
          </div>
        )}
        {terminal && <div className="t12 f3" data-testid="v6-task-ended">{t('task.endedNote')}</div>}
      </div>
      <div className="row" style={{ padding: '0 16px', borderBottom: '1px solid var(--ln)', flex: 'none' }}>
        <button type="button" className={`tab${tab === 'progress' ? ' on' : ''}`} onClick={() => setTab('progress')}>{t('task.tab.progress')}</button>
        <button type="button" className={`tab${tab === 'plan' ? ' on' : ''}`} onClick={() => { setTab('plan'); if (plan === null) onLoadPlan(); }}>Plan</button>
        <button type="button" className={`tab${tab === 'report' ? ' on' : ''}`} onClick={() => setTab('report')}>{t('task.tab.report')}{detail.results.length > 0 ? ` · ${detail.results.length}` : ''}</button>
      </div>
      {tab === 'progress' && (
        <div className="ledger-progress">
          <div className="col ledger-progress-scroll" ref={progressRef} onScroll={handleProgressScroll}>
          <div className="col" style={{ padding: '14px 16px', gap: 2 }}>
            {flow.map((step, index) => {
              const group = step.kind === 'plan' ? undefined : groups[index];
              return (
                <div key={`${step.phase}-${step.round}-${index}`} className={`ph ${step.kind}${step.done ? ' done' : ''}`} data-phase={step.phase} ref={(node) => { stepRefs.current[index] = node; }}>
                  <div className="ph-node">
                    <span className={step.kind === 'run' && !step.done ? 'state-live' : undefined}><StateGlyph kind={step.done ? 'done' : step.kind === 'plan' ? 'plan' : step.kind === 'run' ? 'run' : step.kind === 'block' ? 'block' : step.kind === 'decide' ? 'decide' : 'idle'} /></span>
                    {index < flow.length - 1 && <span className={`ln${step.kind === 'plan' ? ' dash' : step.kind === 'run' ? ' run' : ''}`} />}
                  </div>
                  <div className="col sp" style={{ gap: 4, paddingBottom: 12 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <span className={`t13${step.done ? ' b6' : ''}`}>{phaseLabel(step.phase, t)}{step.round > 1 ? t('task.roundSuffix', { round: step.round }) : ''}</span>
                      {step.kind === 'plan' ? <span className="t12 f3">{t('task.step.planned')}</span> : <span className="t12 f3">{t('task.step.members', { count: step.members })}</span>}
                      {step.kind === 'plan' && <span className="t12 f3">{t('common.member.notStarted')}</span>}
                    </div>
                    {group?.rows.map((member) => {
                      const result = memberResults.get(member.sessionId);
                      const glyph = memberGlyph(member, result?.verdict ?? null);
                      return (
                        <div key={member.sessionId} className={`row t12 ledger-member ${glyph}`} style={{ gap: 6, minWidth: 0 }}>
                          <button
                            type="button"
                            className="row member-open"
                            onClick={() => onOpenMember(member.sessionId)}
                            title={t('member.open')}
                            style={{ gap: 6, minWidth: 0, flex: 1, border: 0, background: 'transparent', color: 'inherit', font: 'inherit', textAlign: 'left', padding: 0 }}
                          >
                            <span className={glyph === 'run' ? 'state-live' : undefined}><StateGlyph kind={glyph} size={12} /></span>
                            <span className="mono f3 ell" style={{ width: 62 }} title={roleLabel(member.roleId, t)}>{roleLabel(member.roleId, t)}</span>
                            <span className="ell sp">{member.label}</span>
                          </button>
                          <Elapsed className="mono t11 f3" testId="v6-member-elapsed" startedAt={member.executionStartedAt} endedAt={member.executionEndedAt} />
                          {result !== undefined && result !== null && (
                            <button type="button" className="t12 f2" style={{ border: 0, background: 'transparent', textDecoration: 'underline', padding: 0 }} onClick={() => { setTab('report'); onLoadReport(result.resultId); }}>{t('task.report')}</button>
                          )}
                        </div>
                      );
                    })}
                    {step.kind === 'plan' && <span className="t12 f3" style={{ paddingLeft: 0 }}>{t('task.step.notReached')}</span>}
                  </div>
                </div>
              );
            })}
            </div>
          </div>
          {!followCurrent && activeIndex >= 0 && (
            <button type="button" className="btn sm ledger-current-jump" onClick={resumeFollow} data-testid="v6-ledger-current">
              <Icon name="chevronDown" size={12} />
              {t('task.backToCurrent')}
            </button>
          )}
        </div>
      )}
      {tab === 'plan' && (
        <div className="col" style={{ overflow: 'auto', minHeight: 0, flex: 1, padding: '14px 16px' }}>
          {plan === null ? <div className="t13 f3">{t('task.planLoading')}</div> : <Markdown text={plan.markdown} onLink={onLink} />}
        </div>
      )}
      {tab === 'report' && (
        <div className="col" style={{ overflow: 'auto', minHeight: 0, flex: 1, padding: '14px 16px', gap: 8 }}>
          {report === null ? (
            detail.results.length === 0 ? <div className="t13 f3">{t('task.noReports')}</div> : detail.results.map((result) => (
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
              <Markdown text={report.text} onLink={onLink} />
            </>
          )}
        </div>
      )}
      <div className="col" style={{ borderTop: '1px solid var(--ln)', padding: '12px 16px 14px', gap: 6, flex: 'none' }}>
        <div className="row"><span className="cap sp">{t('task.conditions')}</span><span className="mono t11 f3">{conditions.filter((condition) => condition.state === 'done').length} / {conditions.length}</span></div>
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
            <span>{t('task.condition.scopeCheck', { declared: detail.scopeCheck.declared === null ? 0 : detail.scopeCheck.declared.length, outOfScope: detail.scopeCheck.outOfScope.length })}</span>
          </div>
        )}
        <div className="row t12 f3" style={{ marginTop: 2 }}>{t('task.condition.settled', { settled, total: detail.members.length })}</div>
      </div>
    </aside>
  );
}


function workKindLabel(workKind: string | undefined, type: string, t: Translate): string {
  if (workKind === 'implement') return t('task.workKind.implement');
  if (workKind === 'design') return t('task.workKind.design');
  if (workKind === 'document') return t('task.workKind.document');
  if (type === 'write') return t('task.workKind.implement');
  return t('task.workKind.read');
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


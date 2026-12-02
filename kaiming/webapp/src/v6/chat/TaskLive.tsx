import type { JSX } from 'react';
import type { TaskDetail } from '../data/slot';
import { StateGlyph } from '../design/Icon';
import { currentStepIndex, flowOf } from './task-flow';
import { rosterGroupsOf } from './roster';
import { phaseLabel, taskStatusLabel } from './labels';
import { Elapsed } from './Elapsed';
import { flowMembersOf, isTerminalStatus, memberGlyph, memberNote, resultFor, roleLabel, statusKindOf, taskEndedAt } from './task-view';
import { useI18n, type Translate } from '../i18n/I18nProvider';

export interface TaskLiveProps {
  readonly detail: TaskDetail;
  readonly pendingQuestions: number;
  readonly onOpen: () => void;
  readonly onOpenMember: (sessionId: string) => void;
}

/**
 * The Task in the conversation, not only in the right rail. Active Tasks show the current step
 * and its members (the only live member state); a finished Task stays as a terminal summary so
 * "the right rail is still open" has an answer the reader can see in the transcript.
 */
export function TaskLive({ detail, pendingQuestions, onOpen, onOpenMember }: TaskLiveProps): JSX.Element {
  const { t } = useI18n();
  const { task, members } = detail;
  const terminal = isTerminalStatus(task.status);
  const flow = flowOf({ task, members: flowMembersOf(detail), pendingQuestions });
  const groups = rosterGroupsOf(members, task.phase);
  const active = currentStepIndex(task, groups, flow);
  const current = active >= 0 ? groups[active] : groups[groups.length - 1];
  const running = members.filter((member) => member.activity === 'processing').length;
  const settled = members.filter(
    (member) => member.lastInputStatus === 'completed' || member.lastInputStatus === 'failed' || member.lastInputStatus === 'stopped' || member.lastInputStatus === 'interrupted',
  ).length;
  const stateKind = statusKindOf(task.status);
  const stateLabel =
    terminal ? taskStatusLabel(task.status, t)
      : pendingQuestions > 0 ? t('chat.taskLive.questions', { count: pendingQuestions })
        : task.status === 'waiting' ? t('task.state.waiting')
          : task.status === 'paused' ? t('common.status.paused')
            : task.status === 'pausing' ? t('common.status.pausing')
              : task.status === 'cancelling' ? t('common.status.cancelling')
                : running > 0 ? t('chat.taskLive.membersRunning', { count: running }) : t('chat.taskLive.chiefWorking');
  const currentRows = current?.rows ?? [];
  const showMembers = currentRows.length > 0;

  return (
    <div className={`task-live${terminal ? ' ended' : ' running'}`} data-testid="v6-task-live">
      <div className="task-live-head">
        <button type="button" className="task-id mono" onClick={onOpen} data-testid="v6-task-open">
          {task.taskId}
        </button>
        <span className={`st ${terminal ? stateKind : pendingQuestions > 0 || task.status === 'waiting' || task.status === 'paused' || task.status === 'cancelling' ? 'dec' : 'run'}`}>{stateLabel}</span>
        <span className="t12 f3">
          {phaseLabel(task.phase, t)}
          {!terminal && current !== undefined && current.round > 1 ? t('task.roundSuffix', { round: current.round }) : ''}
        </span>
        <span className="t12 f3">{t('chat.taskLive.settled', { settled, total: members.length })}</span>
        <span className="sp" />
        <Elapsed className="mono t11 f3" testId="v6-task-elapsed" startedAt={task.createdAt} endedAt={taskEndedAt(task)} />
        <button type="button" className="btn gh sm" onClick={onOpen}>{t('task.ledgerShort')}</button>
      </div>
      {terminal ? (
        <>
          <div className="task-live-summary" data-testid="v6-task-ended">
            <span className="b5">
              {task.status === 'completed' ? t('task.terminal.completed') : task.status === 'cancelled' ? t('task.terminal.cancelled') : t('task.terminal.failed')}
            </span>
            <span className="f3">{t('task.terminalNote')}</span>
            <span className="sp" />
            <span className="t12 f2">{resultSummary(detail, t)}</span>
          </div>
          {showMembers && (
            <div className="task-live-members" data-testid="v6-task-live-members">
              {currentRows.map((member) => <MemberRow key={member.sessionId} detail={detail} member={member} onOpen={onOpenMember} />)}
            </div>
          )}
        </>
      ) : showMembers ? (
        <div className="task-live-members" data-testid="v6-task-live-members">
          {currentRows.map((member) => <MemberRow key={member.sessionId} detail={detail} member={member} onOpen={onOpenMember} />)}
        </div>
      ) : (
        <div className="task-live-empty" data-testid="v6-task-live-empty">
          <StateGlyph kind="wait" size={12} />
          <span>{current === undefined ? t('chat.taskLive.waitingSteps') : t('chat.taskLive.waitingDispatch', { phase: phaseLabel(current.phase, t) })}</span>
        </div>
      )}
    </div>
  );
}

function MemberRow({ detail, member, onOpen }: { readonly detail: TaskDetail; readonly member: TaskDetail['members'][number]; readonly onOpen: (sessionId: string) => void }): JSX.Element {
  const { t } = useI18n();
  const result = resultFor(detail, member.sessionId);
  const state = memberNote(member, result?.verdict ?? null, t);
  const glyph = memberGlyph(member, result?.verdict ?? null);
  const role = roleLabel(member.roleId, t);
  return (
    <button type="button" className={`task-live-member ${state.kind}`} data-testid="v6-task-member-row" onClick={() => onOpen(member.sessionId)} title={t('member.open')}>
      <span className={glyph === 'run' ? 'state-live' : undefined}><StateGlyph kind={glyph} size={12} /></span>
      <span className="v6-member-role mono t11 f3 ell" title={role}>{role}</span>
      <span className="v6-member-label ell">{member.label}</span>
      <Elapsed className="mono t11 f3" testId="v6-member-elapsed" startedAt={member.executionStartedAt} endedAt={member.executionEndedAt} />
      <span className={`v6-member-note ${state.kind}`}>{state.note}</span>
    </button>
  );
}

function resultSummary(detail: TaskDetail, t: Translate): string {
  const reviews = detail.results.filter((result) => result.kind === 'review');
  const tests = detail.results.filter((result) => result.kind === 'test');
  const settlements = detail.results.filter((result) => result.kind === 'settlement');
  const parts: string[] = [];
  const lastReview = reviews[reviews.length - 1];
  const lastTest = tests[tests.length - 1];
  if (lastReview !== undefined) {
    parts.push(lastReview.verdict === 'failed'
      ? t('task.summary.reviewFailed')
      : lastReview.verdict === 'passed' ? t('task.summary.reviewPassed') : t('task.summary.reviewSubmitted'));
  }
  if (lastTest !== undefined) {
    parts.push(lastTest.verdict === 'failed'
      ? t('task.summary.testFailed')
      : lastTest.verdict === 'passed' ? t('task.summary.testPassed') : t('task.summary.testSubmitted'));
  }
  if (settlements.length > 0) parts.push(t('task.summary.settlements', { count: settlements.length }));
  parts.push(t('task.summary.reports', { count: detail.results.length }));
  return parts.join(' · ');
}

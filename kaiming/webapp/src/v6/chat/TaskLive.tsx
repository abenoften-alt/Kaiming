import type { JSX } from 'react';
import type { TaskDetail } from '../data/slot';
import { StateGlyph } from '../design/Icon';
import { currentStepIndex, flowOf } from './task-flow';
import { rosterGroupsOf } from './roster';
import { phaseLabel, taskStatusLabel } from './labels';
import { Elapsed } from './Elapsed';
import { flowMembersOf, isTerminalStatus, memberGlyph, memberNote, resultFor, roleLabel, statusKindOf, taskEndedAt } from './task-view';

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
    terminal ? taskStatusLabel(task.status)
      : pendingQuestions > 0 ? `${pendingQuestions} 个问题等你回答`
        : task.status === 'waiting' ? '等待中'
          : task.status === 'paused' ? '已暂停'
            : task.status === 'pausing' ? '暂停中'
              : task.status === 'cancelling' ? '取消中'
                : running > 0 ? `${running} 名成员运行中` : '主管正在推进';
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
          {phaseLabel(task.phase)}
          {!terminal && current !== undefined && current.round > 1 ? ` · 第 ${current.round} 轮` : ''}
        </span>
        <span className="t12 f3">{settled}/{members.length} 已结束</span>
        <span className="sp" />
        <Elapsed className="mono t11 f3" testId="v6-task-elapsed" startedAt={task.createdAt} endedAt={taskEndedAt(task)} />
        <button type="button" className="btn gh sm" onClick={onOpen}>账本</button>
      </div>
      {terminal ? (
        <>
          <div className="task-live-summary" data-testid="v6-task-ended">
            <span className="b5">
              {task.status === 'completed' ? 'Task 已完成' : task.status === 'cancelled' ? 'Task 已取消' : 'Task 失败'}
            </span>
            <span className="f3">右侧账本保留为记录；新 Task 建立后自动切换。</span>
            <span className="sp" />
            <span className="t12 f2">{resultSummary(detail)}</span>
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
          <span>{current === undefined ? '等待主管建立步骤' : `等待主管派发「${phaseLabel(current.phase)}」`}</span>
        </div>
      )}
    </div>
  );
}

function MemberRow({ detail, member, onOpen }: { readonly detail: TaskDetail; readonly member: TaskDetail['members'][number]; readonly onOpen: (sessionId: string) => void }): JSX.Element {
  const result = resultFor(detail, member.sessionId);
  const state = memberNote(member, result?.verdict ?? null);
  const glyph = memberGlyph(member, result?.verdict ?? null);
  return (
    <button type="button" className={`task-live-member ${state.kind}`} data-testid="v6-task-member-row" onClick={() => onOpen(member.sessionId)} title="打开成员会话">
      <span className={glyph === 'run' ? 'state-live' : undefined}><StateGlyph kind={glyph} size={12} /></span>
      <span className="v6-member-role mono t11 f3">{roleLabel(member.roleId)}</span>
      <span className="v6-member-label ell">{member.label}</span>
      <Elapsed className="mono t11 f3" testId="v6-member-elapsed" startedAt={member.executionStartedAt} endedAt={member.executionEndedAt} />
      <span className={`v6-member-note ${state.kind}`}>{state.note}</span>
    </button>
  );
}

function resultSummary(detail: TaskDetail): string {
  const reviews = detail.results.filter((result) => result.kind === 'review');
  const tests = detail.results.filter((result) => result.kind === 'test');
  const settlements = detail.results.filter((result) => result.kind === 'settlement');
  const parts: string[] = [];
  const lastReview = reviews[reviews.length - 1];
  const lastTest = tests[tests.length - 1];
  if (lastReview !== undefined) {
    parts.push(lastReview.verdict === 'failed' ? '审核未通过' : lastReview.verdict === 'passed' ? '审核通过' : '审核已提交');
  }
  if (lastTest !== undefined) {
    parts.push(lastTest.verdict === 'failed' ? '测试未通过' : lastTest.verdict === 'passed' ? '测试通过' : '测试已提交');
  }
  if (settlements.length > 0) parts.push(`结算 ${settlements.length} 份`);
  parts.push(`报告 ${detail.results.length} 份`);
  return parts.join(' · ');
}

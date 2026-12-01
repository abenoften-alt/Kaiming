import type { JSX } from 'react';
import type { TaskDetail } from '../data/slot';
import { StateGlyph } from '../design/Icon';
import { currentStepIndex, flowOf } from './task-flow';
import { rosterGroupsOf } from './roster';
import { phaseLabel, taskStatusLabel } from './labels';
import { Elapsed } from './Elapsed';
import { flowMembersOf, isTerminalStatus, statusKindOf, taskEndedAt } from './task-view';

export interface TaskStripProps {
  readonly detail: TaskDetail;
  readonly pendingQuestions: number;
  readonly onOpen: () => void;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly pending: 'pause' | 'resume' | 'cancel' | null;
}

/**
 * The running Task as one line above the transcript. It owns the answer to "where is the Task
 * now": the same `flowOf` the ledger draws, the same current step, the same planned tail. The
 * ledger holds the detail; this strip is the always-visible outline.
 */
export function TaskStrip({ detail, pendingQuestions, onOpen, onPause, onResume, pending }: TaskStripProps): JSX.Element | null {
  const { task, members } = detail;
  if (isTerminalStatus(task.status)) return null;

  const groups = rosterGroupsOf(members, task.phase);
  const flow = flowOf({ task, members: flowMembersOf(detail), pendingQuestions });
  const real = flow.filter((step) => step.kind !== 'plan');
  const done = flow.filter((step) => step.done).length;
  const active = currentStepIndex(task, groups, flow);
  const running = members.filter((member) => member.activity === 'processing').length;
  const statusKind = statusKindOf(task.status);
  const state =
    pending === 'cancel' ? { kind: 'dec' as const, label: '取消中' }
      : pending === 'pause' ? { kind: 'run' as const, label: '暂停中' }
      : pending === 'resume' ? { kind: 'run' as const, label: '继续中' }
        : task.status === 'pausing' ? { kind: 'run' as const, label: '暂停中' }
          : task.status === 'cancelling' ? { kind: 'dec' as const, label: '取消中' }
            : task.status === 'waiting' ? { kind: 'dec' as const, label: pendingQuestions > 0 ? '等你回答' : '等待中' }
              : task.status === 'paused' ? { kind: 'dec' as const, label: taskStatusLabel(task.status) }
                : pendingQuestions > 0 ? { kind: 'dec' as const, label: '等你回答' }
                  : { kind: 'run' as const, label: running > 0 ? `${running} 名成员运行中` : '主管正在推进' };

  return (
    <div className="task-strip" data-testid="v6-task-strip">
      <div className="task-strip-inner">
        <button type="button" className="task-id mono" onClick={onOpen} data-testid="v6-task-open">
          {task.taskId}
        </button>
        <ol className="v6-phases" data-testid="v6-task-phases">
          {flow.map((step, index) => {
            const plan = step.kind === 'plan';
            const here = index === active;
            return (
              <li
                key={`${step.phase}-${step.round}`}
                className={`v6-phase${plan ? ' plan' : step.done ? ' done' : ''}${here ? ' cur' : ''}${here ? ` ${step.kind}` : ''}`}
                data-phase={step.phase}
                data-state={plan ? 'plan' : step.done ? 'done' : here ? step.kind : 'idle'}
                {...(here ? { 'aria-current': 'step' } : {})}
              >
                <span className="v6-phase-dot" aria-hidden="true">{step.done ? '✓' : undefined}</span>
                <span className="v6-phase-name">{phaseLabel(step.phase)}{step.round > 1 ? <span className="v6-phase-round"> ×{step.round}</span> : null}</span>
              </li>
            );
          })}
        </ol>
        <span className="sp" />
        <span className="v6-prog" aria-hidden="true">
          <span className="v6-prog-bar" style={{ width: `${String(real.length === 0 ? 0 : Math.round((real.filter((step) => step.done).length / real.length) * 100))}%` }} />
        </span>
        <span className="v6-prog-n mono t11 f3">{done}/{real.length}</span>
        <Elapsed className="mono t11 f3" testId="v6-task-elapsed" startedAt={task.createdAt} endedAt={taskEndedAt(task)} />
        <span className={`st ${state.kind === 'dec' ? 'dec' : statusKind}`}>{state.label}</span>
        {pending === 'cancel' || task.status === 'cancelling' ? null : task.status === 'paused' ? (
          <button type="button" className="btn sm" disabled={pending !== null} onClick={onResume} data-testid="v6-task-resume">
            {pending === 'resume' ? '继续中' : '继续'}
          </button>
        ) : (
          <button type="button" className="btn sm" disabled={pending !== null || task.status === 'pausing'} onClick={onPause} data-testid="v6-task-pause">
            {pending === 'pause' || task.status === 'pausing' ? '暂停中' : '暂停'}
          </button>
        )}
      </div>
    </div>
  );
}

import type { JSX } from 'react';
import type { TaskDetail } from '../data/slot';
import { StateGlyph } from '../design/Icon';
import { currentStepIndex, flowOf } from './task-flow';
import { rosterGroupsOf } from './roster';
import { phaseLabel, taskStatusLabel } from './labels';
import { Elapsed } from './Elapsed';
import { flowMembersOf, isTerminalStatus, statusKindOf, taskEndedAt } from './task-view';
import { useI18n } from '../i18n/I18nProvider';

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
  const { t } = useI18n();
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
    pending === 'cancel' ? { kind: 'dec' as const, label: t('chat.control.cancelling') }
      : pending === 'pause' ? { kind: 'run' as const, label: t('chat.control.pausing') }
      : pending === 'resume' ? { kind: 'run' as const, label: t('chat.control.resuming') }
        : task.status === 'pausing' ? { kind: 'run' as const, label: t('common.status.pausing') }
          : task.status === 'cancelling' ? { kind: 'dec' as const, label: t('common.status.cancelling') }
            : task.status === 'waiting' ? { kind: 'dec' as const, label: pendingQuestions > 0 ? t('common.taskStatus.waiting') : t('task.state.waiting') }
              : task.status === 'paused' ? { kind: 'dec' as const, label: taskStatusLabel(task.status, t) }
                : pendingQuestions > 0 ? { kind: 'dec' as const, label: t('common.taskStatus.waiting') }
                  : { kind: 'run' as const, label: running > 0 ? t('chat.taskLive.membersRunning', { count: running }) : t('chat.taskLive.chiefWorking') };

  return (
    <div className="task-strip" data-testid="v6-task-strip">
      <div className="task-strip-inner">
        <button type="button" className="task-id mono" onClick={onOpen} data-testid="v6-task-open">
          {task.taskId}
        </button>
        <span className="task-strip-current" data-testid="v6-task-strip-current">
          {active >= 0 && flow[active] !== undefined ? phaseLabel(flow[active].phase, t) : t('task.tab.progress')}
        </span>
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
                <span className="v6-phase-name">{phaseLabel(step.phase, t)}{step.round > 1 ? <span className="v6-phase-round"> ×{step.round}</span> : null}</span>
              </li>
            );
          })}
        </ol>
        <span className="sp" />
        <span className="v6-prog" aria-hidden="true">
          <span className="v6-prog-bar" style={{ width: `${String(real.length === 0 ? 0 : Math.round((real.filter((step) => step.done).length / real.length) * 100))}%` }} />
        </span>
        <span className="v6-prog-n mono t11 f3">{done}/{real.length}</span>
        <span className="task-strip-elapsed"><Elapsed className="mono t11 f3" testId="v6-task-elapsed" startedAt={task.createdAt} endedAt={taskEndedAt(task)} /></span>
        <span className={`st ${state.kind === 'dec' ? 'dec' : statusKind}`}>{state.label}</span>
        {pending === 'cancel' || task.status === 'cancelling' ? null : task.status === 'paused' ? (
          <button type="button" className="btn sm" disabled={pending !== null} onClick={onResume} data-testid="v6-task-resume">
            {pending === 'resume' ? t('chat.control.resuming') : t('chat.control.resume')}
          </button>
        ) : (
          <button type="button" className="btn sm" disabled={pending !== null || task.status === 'pausing'} onClick={onPause} data-testid="v6-task-pause">
            {pending === 'pause' || task.status === 'pausing' ? t('chat.control.pausing') : t('chat.control.pause')}
          </button>
        )}
      </div>
    </div>
  );
}

import type { MessageKey } from '../i18n/catalog';
import type { Translate } from '../i18n/I18nProvider';

const PHASE_KEYS: Record<string, MessageKey> = {
  clarify: 'common.phase.clarify',
  analyze: 'common.phase.analyze',
  design: 'common.phase.design',
  plan: 'common.phase.plan',
  develop: 'common.phase.develop',
  review: 'common.phase.review',
  test: 'common.phase.test',
  settle: 'common.phase.settle',
};

const STATUS_KEYS: Record<string, MessageKey> = {
  active: 'common.status.active',
  waiting: 'common.taskStatus.waiting',
  pausing: 'common.status.pausing',
  paused: 'common.status.paused',
  cancelling: 'common.status.cancelling',
  completed: 'common.status.completed',
  cancelled: 'common.status.cancelled',
  failed: 'common.status.failed',
};

export function phaseLabel(phase: string, t: Translate): string {
  const key = PHASE_KEYS[phase];
  return key === undefined ? phase : t(key);
}

export function taskStatusLabel(status: string, t: Translate): string {
  const key = STATUS_KEYS[status];
  return key === undefined ? status : t(key);
}

export function sessionStatusLine(
  task: { readonly taskId: string; readonly phase: string; readonly status: string } | null,
  channel: string | null,
  t: Translate,
): string {
  if (task !== null) return `${task.taskId} ${phaseLabel(task.phase, t)} · ${taskStatusLabel(task.status, t)}`;
  if (channel === 'mcp') return t('common.session.external');
  return t('common.session.discussion');
}

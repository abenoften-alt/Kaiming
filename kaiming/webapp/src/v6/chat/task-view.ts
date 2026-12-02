import type { TaskDetail, TaskMember } from '../data/slot';
import type { MessageKey } from '../i18n/catalog';
import type { Translate } from '../i18n/I18nProvider';

/**
 * Shared Task presentation predicates. The ledger, the chat TaskLive block and the strip must
 * name the same member state; keeping these here is cheaper than three copies that drift.
 */
export type MemberKind = 'run' | 'decide' | 'block' | 'idle' | 'done';
export type StatusKind = 'run' | 'dec' | 'ok' | 'bad' | 'unk' | 'idle';

export function resultFor(detail: TaskDetail, sessionId: string): TaskDetail['results'][number] | null {
  return [...detail.results].reverse().find((result) => result.sessionId === sessionId) ?? null;
}
export interface FlowMemberView {
  readonly phase: string;
  readonly activity: TaskMember['activity'];
  readonly lastInputStatus: TaskMember['lastInputStatus'];
  readonly reportMissing: boolean | undefined;
  readonly waitingUser: boolean;
  readonly latestVerdict: string | null;
}

/** The exact member view `flowOf` must see; a raw TaskMember has no verdict fields. */
export function flowMembersOf(detail: TaskDetail): FlowMemberView[] {
  const results = new Map(detail.members.map((member) => [member.sessionId, resultFor(detail, member.sessionId)] as const));
  return detail.members.map((member) => ({
    phase: member.phase,
    activity: member.activity,
    lastInputStatus: member.lastInputStatus,
    reportMissing: member.reportMissing,
    waitingUser: false,
    latestVerdict: results.get(member.sessionId)?.verdict ?? null,
  }));
}

export function memberGlyph(member: TaskMember, verdict: string | null): MemberKind {
  if (member.activity === 'processing') return 'run';
  if (member.activity === 'queued') return 'idle';
  if (member.reportMissing === true) return 'block';
  if (member.lastInputStatus === 'failed' || verdict === 'failed' || verdict === 'blocked') return 'block';
  if (member.lastInputStatus === 'completed' && verdict !== 'failed' && verdict !== 'blocked') return 'done';
  return 'idle';
}

export function memberNote(member: TaskMember, verdict: string | null, t: Translate): { kind: MemberKind; note: string } {
  if (member.activity === 'processing') return { kind: 'run', note: t('common.member.running') };
  if (member.activity === 'queued') return { kind: 'idle', note: t('common.member.queued') };
  if (member.reportMissing === true) return { kind: 'block', note: t('common.member.missingReport') };
  if (member.lastInputStatus === 'failed' || verdict === 'failed') return { kind: 'block', note: t('common.member.notPassed') };
  if (verdict === 'blocked') return { kind: 'decide', note: t('common.member.blocked') };
  if (member.lastInputStatus === 'completed') {
    return { kind: 'done', note: verdict === 'passed' ? t('common.member.passed') : t('common.member.submitted') };
  }
  if (member.lastInputStatus === 'stopped') return { kind: 'idle', note: t('common.member.stopped') };
  if (member.lastInputStatus === 'interrupted') return { kind: 'idle', note: t('common.member.interrupted') };
  return { kind: 'idle', note: t('common.member.notStarted') };
}

const ROLE_KEYS: Record<string, MessageKey> = {
  developer: 'common.role.developer',
  reviewer: 'common.role.reviewer',
  tester: 'common.role.tester',
  settler: 'common.role.settler',
  designer: 'common.role.designer',
  investigator: 'common.role.investigator',
  chief: 'common.role.chief',
};

export function roleLabel(roleId: string, t: Translate): string {
  const key = ROLE_KEYS[roleId];
  return key === undefined ? roleId : t(key);
}

export function statusKindOf(status: string): StatusKind {
  if (status === 'active' || status === 'pausing') return 'run';
  if (status === 'waiting' || status === 'paused' || status === 'cancelling') return 'dec';
  if (status === 'completed') return 'ok';
  if (status === 'failed') return 'bad';
  if (status === 'cancelled') return 'idle';
  return 'unk';
}

export function isTerminalStatus(status: string): boolean {
  return status === 'completed' || status === 'cancelled' || status === 'failed';
}

/** A Task's recorded execution window; paused also stops, because nothing is moving. */
export function taskEndedAt(task: { readonly status: string; readonly updatedAt?: string | undefined }): string | null {
  if (task.updatedAt === undefined || task.updatedAt === '') return null;
  return isTerminalStatus(task.status) || task.status === 'paused' ? task.updatedAt : null;
}

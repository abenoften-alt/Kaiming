import type { JSX } from 'react';
import type { TaskSummaryView } from '../data/slot';
import { Icon } from '../design/Icon';
import { useI18n } from '../i18n/I18nProvider';

export interface WorktreeBadgeProps {
  readonly task: Pick<TaskSummaryView, 'workspaceState' | 'branchName' | 'workspacePath' | 'worktreeRoot'> | null;
  readonly onOpen?: () => void;
}

/**
 * A conversation whose Task runs in an independent worktree must say so in its own header. Main
 * checkout Tasks stay unmarked: "no badge" is the normal in-place case, and a badge is a fact the
 * user can open the Git workspace from.
 */
export function WorktreeBadge({ task, onOpen }: WorktreeBadgeProps): JSX.Element | null {
  const { t } = useI18n();
  if (task === null) return null;
  const state = task.workspaceState ?? 'legacy';
  if (state === 'in_place' || state === 'legacy' || state === 'removed') return null;
  const branch = task.branchName;
  if (branch == null && state !== 'provisioning') return null;

  const path = task.workspacePath ?? task.worktreeRoot ?? '';
  const title = branch == null
    ? t('chat.worktree.preparing')
    : path === ''
      ? t('chat.worktree.title', { branch })
      : t('chat.worktree.titlePath', { branch, path });
  const suffix = state === 'branch_kept'
    ? t('chat.worktree.kept')
    : state === 'merged'
      ? t('chat.worktree.merged')
      : null;

  const shortBranch = branch == null ? null : branch.slice(branch.lastIndexOf('/') + 1);
  const content = (
    <>
      <Icon name="branch" size={12} />
      {shortBranch === null ? (
        <span className="mono">{t('chat.worktree.preparing')}</span>
      ) : (
        <>
          <span className="mono chat-worktree-full">{branch}</span>
          <span className="mono chat-worktree-short">{shortBranch}</span>
        </>
      )}
      {suffix !== null && <span className="chat-worktree-state">{suffix}</span>}
    </>
  );
  if (onOpen === undefined) {
    return <span className="chip chat-worktree" data-testid="chat-worktree" title={title}>{content}</span>;
  }
  return (
    <button
      type="button"
      className="chip chat-worktree"
      data-testid="chat-worktree"
      title={title}
      aria-label={t('chat.worktree.open')}
      onClick={onOpen}
    >
      {content}
    </button>
  );
}

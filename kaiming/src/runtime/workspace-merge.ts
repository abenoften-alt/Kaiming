/**
 * Host-owned merge of a retained Task branch into main. The browser RPC and the chief's
 * task(op=merge) use this same preview/lock/cleanup path; the model never supplies a path or
 * directly runs git.
 */
import type { Store, TaskRow } from '../store/store.ts';
import {
  branchTip,
  mergePreview,
  mergeWorktree,
  repoRootOf,
  withRepoLock,
  WorktreeError,
} from './worktree.ts';
import { completeMergedTask } from './workspace-cleanup.ts';

export interface RetainedBranchProject {
  readonly id: string;
  readonly realPath: string;
}

export interface MergeRetainedBranchResult {
  readonly taskId: string;
  readonly workspaceState: 'merged';
  readonly alreadyMerged: boolean;
  readonly mergeCommit: string;
  readonly cleanup: 'removed' | 'kept';
  readonly cleanupError?: string;
}

export function mergeRetainedBranch(params: {
  readonly store: Store;
  readonly project: RetainedBranchProject;
  readonly taskId: string;
  readonly expectedRevision?: number;
  readonly expectedMainHead?: string;
  readonly expectedTip?: string;
  /**
   * The chief path requires main to still be at the branch's base. A moved main needs a fresh
   * combined-tree review/test, so it must remain branch_kept for a later integration flow.
   */
  readonly requireBaseHead?: boolean;
}): MergeRetainedBranchResult {
  const { store, project, taskId } = params;
  const task = store.getTask(taskId);
  if (task === undefined || task.projectId !== project.id) {
    throw new WorktreeError('NOT_FOUND', `Task ${taskId} does not exist in this project`, { taskId });
  }
  if (task.status !== 'completed') {
    throw new WorktreeError('INVALID_ARGUMENT', 'only a completed Task branch can be merged', {
      taskId,
      status: task.status,
    });
  }
  if (task.workspaceState === 'merged') {
    return {
      taskId,
      workspaceState: 'merged',
      alreadyMerged: true,
      mergeCommit: task.landedCommit ?? '',
      cleanup: 'kept',
    };
  }
  if (task.workspaceState !== 'branch_kept') {
    throw new WorktreeError('INVALID_ARGUMENT', 'the Task has no retained branch to merge', {
      taskId,
      workspaceState: task.workspaceState,
    });
  }
  if (params.expectedRevision !== undefined && task.revision !== params.expectedRevision) {
    throw new WorktreeError('VERSION_CONFLICT', 'the Task changed; reload before merging', {
      taskId,
      expectedRevision: params.expectedRevision,
      actualRevision: task.revision,
    });
  }
  if (task.branchName === null || task.baseBranch === null || task.baseCommit === null) {
    throw new WorktreeError('INVALID_ARGUMENT', 'the Task branch record is incomplete', { taskId });
  }
  const branchName = task.branchName;
  const baseBranch = task.baseBranch;
  const baseCommit = task.baseCommit;
  const preview = mergePreview({
    projectRoot: project.realPath,
    branchName,
    baseBranch,
    baseCommit,
    workspaceRelPath: task.workspaceRelPath,
    worktreeRoot: task.worktreeRoot,
  });
  if (!preview.mainTrackedClean) {
    throw new WorktreeError('WORKSPACE_BUSY', 'the main checkout has tracked changes; commit or stash them first', {
      taskId,
      preview,
    });
  }
  if (preview.emptyBranch) {
    throw new WorktreeError('INVALID_ARGUMENT', 'the branch has no commit beyond its base', { taskId, preview });
  }
  if (!preview.canCleanMerge) {
    throw new WorktreeError('WORKSPACE_BUSY', 'the branch needs conflict resolution', { taskId, preview });
  }
  if (
    params.requireBaseHead === true &&
    !preview.alreadyMerged &&
    preview.mainHead !== preview.baseCommit
  ) {
    throw new WorktreeError(
      'WORKSPACE_BUSY',
      'main moved after the branch was created; a fresh combined-tree review and test are required before merging',
      { taskId, baseCommit: preview.baseCommit, actualMainHead: preview.mainHead, preview },
    );
  }
  if (params.expectedMainHead !== undefined && params.expectedMainHead !== preview.mainHead) {
    throw new WorktreeError('VERSION_CONFLICT', 'main moved since the preview; reload before merging', {
      taskId,
      expectedMainHead: params.expectedMainHead,
      actualMainHead: preview.mainHead,
    });
  }
  if (params.expectedTip !== undefined && params.expectedTip !== preview.branchTip) {
    throw new WorktreeError('VERSION_CONFLICT', 'the branch moved since the preview; reload before merging', {
      taskId,
      expectedTip: params.expectedTip,
      actualTip: preview.branchTip,
    });
  }
  return withRepoLock(repoRootOf(project.realPath), () => {
    const tip = branchTip(project.realPath, branchName);
    if (tip === undefined || tip !== preview.branchTip) {
      throw new WorktreeError('VERSION_CONFLICT', 'the branch moved after the preview; reload', {
        taskId,
        expectedTip: preview.branchTip,
        actualTip: tip ?? null,
      });
    }
    const merged = mergeWorktree({
      projectRoot: project.realPath,
      branchName,
      baseBranch,
      baseCommit,
      expectedTip: params.expectedTip ?? preview.branchTip,
      expectedMainHead: params.expectedMainHead ?? preview.mainHead,
      worktreeRoot: task.worktreeRoot,
      message: `Merge ${branchName}`,
      ...(params.requireBaseHead === true ? { ffOnly: true } : {}),
    });
    const completed = completeMergedTask({
      store,
      project,
      task,
      merged,
    });
    return {
      taskId,
      workspaceState: 'merged',
      alreadyMerged: merged.outcome === 'already_merged',
      mergeCommit: merged.head,
      cleanup: completed.cleanup,
      ...(completed.cleanupError === undefined ? {} : { cleanupError: completed.cleanupError }),
    };
  });
}

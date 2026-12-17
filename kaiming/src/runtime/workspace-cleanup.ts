/**
 * Host-owned terminal workspace cleanup. Both the browser RPC and the chief's task(op=cleanup)
 * call this same path; no model-supplied path or force flag can skip the terminal/dirty checks.
 */
import { existsSync, rmdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Store, TaskRow } from '../store/store.ts';
import {
  branchExists,
  isAncestor,
  removeBranch,
  removeWorktree,
  repoRootOf,
  withRepoLock,
  worktreeRegistered,
  WorktreeError,
} from './worktree.ts';

export interface TerminalWorkspaceProject {
  readonly id: string;
  readonly realPath: string;
}

export interface TerminalWorkspaceCleanupResult {
  readonly taskId: string;
  readonly workspaceState: TaskRow['workspaceState'];
  readonly branchName: string | null;
  readonly revision: number;
}

export function cleanupTerminalWorkspace(params: {
  readonly store: Store;
  readonly project: TerminalWorkspaceProject;
  readonly taskId: string;
  readonly expectedRevision: number;
}): TerminalWorkspaceCleanupResult {
  let lockKey: string;
  try {
    lockKey = repoRootOf(params.project.realPath);
  } catch {
    lockKey = params.project.realPath;
  }
  return withRepoLock(lockKey, () => cleanupTerminalWorkspaceUnlocked(params));
}

function cleanupTerminalWorkspaceUnlocked(params: {
  readonly store: Store;
  readonly project: TerminalWorkspaceProject;
  readonly taskId: string;
  readonly expectedRevision: number;
}): TerminalWorkspaceCleanupResult {
  const task = params.store.getTask(params.taskId);
  if (task === undefined || task.projectId !== params.project.id) {
    throw new WorktreeError('NOT_FOUND', `Task ${params.taskId} does not exist in this project`, {
      taskId: params.taskId,
    });
  }
  if (task.status !== 'completed' && task.status !== 'cancelled') {
    throw new WorktreeError('INVALID_ARGUMENT', 'only a terminal Task workspace can be removed', {
      taskId: task.id,
      status: task.status,
    });
  }
  if (task.revision !== params.expectedRevision) {
    throw new WorktreeError('VERSION_CONFLICT', 'the Task changed; reload before removing the workspace', {
      taskId: task.id,
      expectedRevision: params.expectedRevision,
      actualRevision: task.revision,
    });
  }
  let worktreeRemoved = false;
  if (task.worktreeRoot !== null || task.branchName !== null) {
    const worktreeRoot = task.worktreeRoot;
    if (
      worktreeRoot !== null &&
      (existsSync(worktreeRoot) || worktreeRegistered(params.project.realPath, worktreeRoot))
    ) {
      try {
        removeWorktree({
          projectRoot: params.project.realPath,
          worktreeRoot,
          branchName: task.branchName ?? '',
          deleteBranch: false,
        });
      } catch (error) {
        throw new WorktreeError('WORKSPACE_BUSY', 'the retained worktree could not be removed', {
          taskId: task.id,
          ...(error instanceof WorktreeError ? error.details : {}),
        });
      }
      worktreeRemoved = true;
      try {
        rmdirSync(dirname(worktreeRoot));
      } catch {
        // The project worktree root may still hold sibling Tasks; only an empty parent goes.
      }
    }
  }
  let branchRemoved = false;
  if (task.branchName !== null) {
    if (!branchExists(params.project.realPath, task.branchName)) {
      branchRemoved = true;
    } else {
      const base = task.baseBranch;
      const safe = base === null || isAncestor(params.project.realPath, task.branchName, base);
      if (safe) {
        try {
          branchRemoved = removeBranch(params.project.realPath, task.branchName, {
            ...(base !== null ? { mergedInto: base } : {}),
          });
        } catch (error) {
          throw new WorktreeError('WORKSPACE_BUSY', 'the merged Task branch could not be removed', {
            taskId: task.id,
            ...(error instanceof WorktreeError ? error.details : {}),
          });
        }
      } else if (!worktreeRemoved) {
        throw new WorktreeError(
          'WORKSPACE_BUSY',
          'the branch is not merged into the base branch; merge it before removing this residual',
          { taskId: task.id, branchName: task.branchName, baseBranch: base },
        );
      }
    }
  }
  const updated = params.store.markWorkspaceRemoved(task.id, params.expectedRevision, { branchRemoved });
  return {
    taskId: task.id,
    workspaceState: updated.workspaceState,
    branchName: updated.branchName,
    revision: updated.revision,
  };
}

export interface MergedTaskCleanupResult {
  readonly updated: TaskRow;
  readonly cleanup: 'removed' | 'kept';
  readonly cleanupError?: string;
}

/**
 * Mark a just-merged branch as merged, then reclaim its worktree/branch. A cleanup failure keeps
 * the merged truth and leaves an explicit cleanupError rather than fabricating an unmerged state.
 */
export function completeMergedTask(params: {
  readonly store: Store;
  readonly project: TerminalWorkspaceProject;
  readonly task: TaskRow;
  readonly merged: { readonly outcome: 'merged' | 'already_merged'; readonly head: string };
}): MergedTaskCleanupResult {
  const { store, project, task, merged } = params;
  const updated = store.markWorkspaceMerged(
    task.id,
    merged.outcome === 'already_merged' ? 'the branch was already merged' : null,
  );
  let cleanup: 'removed' | 'kept' = 'kept';
  let cleanupError: string | undefined;
  try {
    if (updated.worktreeRoot !== null) {
      removeWorktree({
        projectRoot: project.realPath,
        worktreeRoot: updated.worktreeRoot,
        branchName: task.branchName as string,
        deleteBranch: true,
        ...(task.baseBranch !== null ? { mergedInto: task.baseBranch } : {}),
      });
    } else if (task.branchName !== null && branchExists(project.realPath, task.branchName)) {
      removeBranch(project.realPath, task.branchName, {
        ...(task.baseBranch !== null ? { mergedInto: task.baseBranch } : {}),
      });
    }
    cleanup = 'removed';
    try {
      store.markWorkspaceBranchRemoved(task.id, updated.revision);
    } catch {
      // The symbolic fact is already gone; the residual can repair the audit row.
    }
  } catch (error) {
    cleanupError = error instanceof Error ? error.message : String(error);
    try {
      store.markWorkspaceCleanupPending(task.id, cleanupError);
    } catch {
      // The merge itself is truthful; the residual remains visible.
    }
  }
  return {
    updated,
    cleanup,
    ...(cleanupError === undefined ? {} : { cleanupError }),
  };
}

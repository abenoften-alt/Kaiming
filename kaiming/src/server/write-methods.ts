/**
 * The write surface (R1's P4-c methods): accepting a user input, stopping one, and - in this slice -
 * nothing else yet. Handlers only do what the contract says: they verify identity and state, hand the
 * real work to the worker, and report the stored facts.
 */
import { randomUUID } from 'node:crypto';
import { rmdirSync, existsSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { MAX_ATTACHMENTS_PER_INPUT, readDocument, readImage } from './attachments.ts';
import { RpcError, type RpcRouter } from './rpc.ts';
import type { InputRow, Store } from '../store/store.ts';
import type { CompactionOutcome } from '../runtime/runner.ts';
import {
  BacklogConflictError,
  BacklogNotFoundError,
  BacklogProblemError,
  addItem,
  closeItem,
  maxBacklogNumber,
  readBacklog,
  reopenItem,
  updateItem,
  type BacklogItem,
} from '../runtime/backlog-store.ts';
import { wakeForSettledStep } from './step-wake.ts';
import { textOfPayload } from '../runtime/input-text.ts';
import {
  branchExists,
  branchTip,
  isAncestor,
  mergePreview,
  mergeWorktree,
  removeBranch,
  removeWorktree,
  repoRootOf,
  withRepoLock,
  worktreeRegistered,
  WorktreeError,
} from '../runtime/worktree.ts';
import { digestOfText } from '../runtime/plan-store.ts';

export interface WriteMethodsOptions {
  /** Attachment storage for image blocks; absent means this server accepts text only. */
  readonly attachmentDir?: string;
  readonly store: Store;
  /** Wakes the worker so an accepted input actually runs. */
  readonly notify: () => void;
  /** Stops a live run and waits for it to be idle. */
  readonly stopInput: (
    sessionId: string,
    params: { inputId: string; requestKey: string; reason: string },
  ) => Promise<{ readonly status: InputRow['status']; readonly stopRequested: boolean }>;
  /** Business invalidation (M4): the caller's pages re-read the named entity. */
  readonly invalidate?: (sessionId: string, entity: 'input' | 'task' | 'session' | 'interaction' | 'backlog', id: string) => void;
  /** Deliver a saved answer to the awaiting Pi call (M5); without a bridge the answer is only stored. */
  readonly resolveInteraction?: (interactionId: string, response: unknown) => boolean;
  /** Run Pi's own compaction for one idle session (manual entry); validation lives in the runner. */
  readonly compactSession?: (sessionId: string) => Promise<CompactionOutcome>;
  /** Copy the source conversation's current branch into a new Pi file (fork). */
  readonly forkSessionFile?: (params: {
    readonly sourcePiFile: string;
    readonly cwd: string;
  }) => { readonly piFile: string; readonly leafEntryId: string };
  readonly controlTask: (params: {
    taskId: string;
    expectedRevision: number;
    command: 'pause' | 'resume' | 'cancel';
  }) => Promise<{ readonly status: string; readonly revision: number; readonly currentSessionIds: readonly string[] }>;
  /** Host cleanup after a session is deleted or archived; best-effort and never fails the write. */
  readonly cleanupSession?: (sessionId: string) => void;
}

export function registerWriteMethods(router: RpcRouter, options: WriteMethodsOptions): void {
  const { store } = options;
  const cleanupSession = (sessionId: string): void => {
    try {
      options.cleanupSession?.(sessionId);
    } catch {
      // The Session row is already deleted/archived; a failed temp removal is a residual only.
    }
  };

  router.register('session.input.submit', {
    write: true,
    run: (params, context): unknown => {
      const project = requireProject(store, params);
      const sessionId = readString(params, 'sessionId');
      if (sessionId === undefined) {
        throw new RpcError('INVALID_ARGUMENT', 'sessionId is required');
      }
      const session = store.getSession(sessionId);
      if (session === undefined || session.projectId !== project.id) {
        throw new RpcError('NOT_FOUND', `session ${sessionId} does not exist in this project`, { sessionId });
      }
      if (session.roleId !== 'chief') {
        // User input goes to the chief; a professional session only runs what it was delegated.
        throw new RpcError('FORBIDDEN', `session ${sessionId} is a ${session.roleId} session; user input goes to the chief`, {
          sessionId,
        });
      }
      const content = params['content'];
      if (!Array.isArray(content) || content.length === 0) {
        throw new RpcError('INVALID_ARGUMENT', 'content must be a non-empty array of content blocks');
      }
      // Images and documents are references to bytes this server already stored (U6). Validating
      // here means a queued input can never name a missing file, and the runner never has to guess.
      let attachmentCount = 0;
      for (const part of content) {
        const block = typeof part === 'object' && part !== null ? (part as Record<string, unknown>) : {};
        if (block['type'] === 'text') {
          if (typeof block['text'] !== 'string') {
            throw new RpcError('INVALID_ARGUMENT', 'a text block needs a string text');
          }
          continue;
        }
        if (block['type'] === 'image') {
          if (options.attachmentDir === undefined) {
            throw new RpcError('INVALID_ARGUMENT', 'image upload is not enabled on this server');
          }
          const attachmentId = block['attachmentId'];
          if (typeof attachmentId !== 'string' || readImage(options.attachmentDir, attachmentId) === undefined) {
            throw new RpcError('INVALID_ARGUMENT', 'the image attachment does not exist', {
              attachmentId: typeof attachmentId === 'string' ? attachmentId : null,
            });
          }
          attachmentCount += 1;
          if (attachmentCount > MAX_ATTACHMENTS_PER_INPUT) {
            throw new RpcError('INVALID_ARGUMENT', `one message may carry at most ${MAX_ATTACHMENTS_PER_INPUT} attachments`, {
              limit: MAX_ATTACHMENTS_PER_INPUT,
            });
          }
          continue;
        }
        if (block['type'] === 'document') {
          if (options.attachmentDir === undefined) {
            throw new RpcError('INVALID_ARGUMENT', 'document upload is not enabled on this server');
          }
          const attachmentId = block['attachmentId'];
          if (typeof attachmentId !== 'string' || readDocument(options.attachmentDir, attachmentId) === undefined) {
            throw new RpcError('INVALID_ARGUMENT', 'the document attachment does not exist', {
              attachmentId: typeof attachmentId === 'string' ? attachmentId : null,
            });
          }
          if (block['name'] !== undefined && typeof block['name'] !== 'string') {
            throw new RpcError('INVALID_ARGUMENT', 'a document block needs a string name');
          }
          attachmentCount += 1;
          if (attachmentCount > MAX_ATTACHMENTS_PER_INPUT) {
            throw new RpcError('INVALID_ARGUMENT', `one message may carry at most ${MAX_ATTACHMENTS_PER_INPUT} attachments`, {
              limit: MAX_ATTACHMENTS_PER_INPUT,
            });
          }
          continue;
        }
        throw new RpcError('INVALID_ARGUMENT', `unknown content block ${String(block['type'])}`);
      }
      const taskId = readString(params, 'taskId');
      if (taskId !== undefined && taskId !== session.currentTaskId) {
        throw new RpcError('INVALID_ARGUMENT', 'the cited Task is not the Task this session is coordinating', {
          cited: taskId,
          currentTaskId: session.currentTaskId,
        });
      }
      if (taskId !== undefined && store.getTask(taskId) === undefined) {
        throw new RpcError('NOT_FOUND', `Task ${taskId} does not exist`, { taskId });
      }
      const inputId = context.requestId;
      if (inputId === '') {
        throw new RpcError('INVALID_ARGUMENT', 'a stable requestId is required');
      }
      const accepted = store.acceptInput({
        inputId,
        projectId: project.id,
        sessionId,
        // Only the running Task's own work is consumable, so an unassociated input waits for it.
        ...(taskId !== undefined ? { taskId } : {}),
        actorId: context.actorId ?? 'local',
        sourceKey: `${sessionId}:${inputId}`,
        requestKey: inputId,
        method: 'session.input.submit',
        kind: 'user',
        payload: { content },
      });
      // The input is stored; the worker is only a hint to run it now.
      options.invalidate?.(sessionId, 'input', accepted.inputId);
      // The session rail groups by activity, so an accepted input changes that list too.
      options.invalidate?.(sessionId, 'session', sessionId);
      options.notify();
      const busy = store.listInputs(sessionId).some((input) => input.status === 'processing');
      // Retained means the store will not hand this input out now: an unassociated topic waits
      // for the Task to end, while a cited supplement waits only while the chief is mid-turn.
      // A paused Task's own turn can run at once, so naming it as the wait reason would be false.
      const waitingForTask =
        session.currentTaskId !== null && (taskId === undefined || busy)
          ? session.currentTaskId
          : undefined;
      return {
        inputId: accepted.inputId,
        status: accepted.status,
        revision: accepted.revision,
        ...(waitingForTask === undefined ? {} : { waitingForTask }),
      };
    },
  });

  router.register('session.input.stop', {
    write: true,
    run: (params, context): unknown => {
      const project = requireProject(store, params);
      const sessionId = readString(params, 'sessionId');
      const inputId = readString(params, 'inputId');
      if (sessionId === undefined || inputId === undefined) {
        throw new RpcError('INVALID_ARGUMENT', 'sessionId and inputId are required');
      }
      const session = store.getSession(sessionId);
      if (session === undefined || session.projectId !== project.id) {
        throw new RpcError('NOT_FOUND', `session ${sessionId} does not exist in this project`, { sessionId });
      }
      const input = store.getInput(inputId);
      if (input === undefined || input.sessionId !== sessionId) {
        throw new RpcError('NOT_FOUND', `input ${inputId} does not exist in this session`, { inputId });
      }
      if (input.status === 'processing') {
        // Record the intent, abort the real run and wait until it is idle before reporting.
        const stopped = options.stopInput(sessionId, {
          inputId,
          requestKey: context.requestId === '' ? `stop:${inputId}` : `stop:${context.requestId}`,
          reason: 'user',
        });
        return stopped.then((result) =>
          stopResult(store, sessionId, inputId, result.status, result.stopRequested, options.invalidate),
        );
      }
      if (input.status === 'queued') {
        const result = store.requestStop({
          inputId,
          requestKey: context.requestId === '' ? `stop:${inputId}` : `stop:${context.requestId}`,
          reason: 'user',
        });
        // Stopping the last queued member settles the step without any run outcome to report.
        // A queued stop leaves the worker nothing to claim, so the notice needs its own wake-up.
        if (wakeSettledStep(store, input.taskId, options)) options.notify();
        return stopResult(store, sessionId, inputId, result.status, result.stopRequested, options.invalidate);
      }
      // Already settled: stopping is idempotent and reports the current state unchanged.
      return stopResult(store, sessionId, inputId, input.status, false, options.invalidate);
    },
  });

  router.register('session.compact', {
    write: true,
    run: async (params): Promise<unknown> => {
      const project = requireProject(store, params);
      const sessionId = readString(params, 'sessionId');
      if (sessionId === undefined) {
        throw new RpcError('INVALID_ARGUMENT', 'sessionId is required');
      }
      const session = store.getSession(sessionId);
      if (session === undefined || session.projectId !== project.id) {
        throw new RpcError('NOT_FOUND', `session ${sessionId} does not exist in this project`, { sessionId });
      }
      // The runner owns the idle/interrupted/live-instance checks and the claim lock.
      return (await options.compactSession?.(sessionId)) ?? { status: 'unavailable' };
    },
  });

  router.register('task.control', {
    write: true,
    run: async (params): Promise<unknown> => {
      const project = requireProject(store, params);
      const taskId = readString(params, 'taskId');
      const command = params['command'];
      const expectedRevision = params['expectedRevision'];
      if (taskId === undefined || typeof expectedRevision !== 'number') {
        throw new RpcError('INVALID_ARGUMENT', 'taskId and expectedRevision are required');
      }
      if (command !== 'pause' && command !== 'resume' && command !== 'cancel') {
        throw new RpcError('INVALID_ARGUMENT', 'command must be pause, resume or cancel');
      }
      const task = store.getTask(taskId);
      if (task === undefined || task.projectId !== project.id) {
        throw new RpcError('NOT_FOUND', `Task ${taskId} does not exist in this project`, { taskId });
      }
      // The stop flow lives in the runner: the final status is written only after the work stopped.
      const controlled = await options.controlTask({ taskId, expectedRevision, command });
      options.invalidate?.(task.chiefSessionId, 'task', taskId);
      // Resuming can find the step already settled; no run outcome will report that.
      if (command === 'resume') wakeSettledStep(store, taskId, options);
      options.notify();
      return {
        taskId,
        command,
        status: controlled.status,
        revision: controlled.revision,
        currentSessionIds: controlled.currentSessionIds,
      };
    },
  });

  router.register('task.workspace.remove', {
    write: true,
    run: (params): unknown => {
      const project = requireProject(store, params);
      const taskId = readString(params, 'taskId');
      const expectedRevision = params['expectedRevision'];
      if (taskId === undefined || typeof expectedRevision !== 'number') {
        throw new RpcError('INVALID_ARGUMENT', 'taskId and expectedRevision are required');
      }
      const task = store.getTask(taskId);
      if (task === undefined || task.projectId !== project.id) {
        throw new RpcError('NOT_FOUND', `Task ${taskId} does not exist in this project`, { taskId });
      }
      if (task.status !== 'completed' && task.status !== 'cancelled') {
        throw new RpcError('INVALID_ARGUMENT', 'only a terminal Task workspace can be removed', {
          taskId,
          status: task.status,
        });
      }
      let worktreeRemoved = false;
      if (task.worktreeRoot !== null || task.branchName !== null) {
        const worktreeRoot = task.worktreeRoot;
        if (worktreeRoot !== null && (existsSync(worktreeRoot) || worktreeRegistered(project.realPath, worktreeRoot))) {
          try {
            removeWorktree({
              projectRoot: project.realPath,
              worktreeRoot,
              branchName: task.branchName ?? '',
              deleteBranch: false,
            });
          } catch (error) {
            throw new RpcError('WORKSPACE_BUSY', 'the retained worktree could not be removed', {
              taskId,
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
        if (!branchExists(project.realPath, task.branchName)) {
          branchRemoved = true;
        } else {
          const base = task.baseBranch;
          const safe = base === null || isAncestor(project.realPath, task.branchName, base);
          if (safe) {
            try {
              branchRemoved = removeBranch(project.realPath, task.branchName, {
                ...(base !== null ? { mergedInto: base } : {}),
              });
            } catch (error) {
              throw new RpcError('WORKSPACE_BUSY', 'the merged Task branch could not be removed', {
                taskId,
                ...(error instanceof WorktreeError ? error.details : {}),
              });
            }
          } else if (!worktreeRemoved) {
            throw new RpcError(
              'WORKSPACE_BUSY',
              'the branch is not merged into the base branch; merge it before removing this residual',
              { taskId, branchName: task.branchName, baseBranch: base },
            );
          }
        }
      }
      const updated = store.markWorkspaceRemoved(taskId, expectedRevision, { branchRemoved });
      options.invalidate?.(task.chiefSessionId, 'task', taskId);
      options.notify();
      return {
        taskId,
        workspaceState: updated.workspaceState,
        branchName: updated.branchName,
        revision: updated.revision,
      };
    },
  });

  router.register('task.workspace.merge', {
    write: true,
    run: (params): unknown => {
      const project = requireProject(store, params);
      const taskId = readString(params, 'taskId');
      const expectedRevision = params['expectedRevision'];
      if (taskId === undefined || typeof expectedRevision !== 'number') {
        throw new RpcError('INVALID_ARGUMENT', 'taskId and expectedRevision are required');
      }
      const task = store.getTask(taskId);
      if (task === undefined || task.projectId !== project.id) {
        throw new RpcError('NOT_FOUND', `Task ${taskId} does not exist in this project`, { taskId });
      }
      if (task.status !== 'completed') {
        throw new RpcError('INVALID_ARGUMENT', 'only a completed Task branch can be merged', {
          taskId,
          status: task.status,
        });
      }
      if (task.workspaceState === 'merged') {
        return { taskId, workspaceState: 'merged', alreadyMerged: true, cleanup: 'kept' };
      }
      if (task.workspaceState !== 'branch_kept') {
        throw new RpcError('INVALID_ARGUMENT', 'the Task has no retained branch to merge', {
          taskId,
          workspaceState: task.workspaceState,
        });
      }
      if (task.revision !== expectedRevision) {
        throw new RpcError('VERSION_CONFLICT', 'the Task changed; reload before merging', {
          taskId,
          expectedRevision,
          actualRevision: task.revision,
        });
      }
      if (task.branchName === null || task.baseBranch === null || task.baseCommit === null) {
        throw new RpcError('INVALID_ARGUMENT', 'the Task branch record is incomplete', { taskId });
      }
      const expectedMainHead = readString(params, 'expectedMainHead');
      const expectedTip = readString(params, 'expectedTip');
      const preview = mergePreview({
        projectRoot: project.realPath,
        branchName: task.branchName,
        baseBranch: task.baseBranch,
        baseCommit: task.baseCommit,
        workspaceRelPath: task.workspaceRelPath,
        worktreeRoot: task.worktreeRoot,
      });
      if (!preview.mainTrackedClean) {
        throw new RpcError('WORKSPACE_BUSY', 'the main checkout has tracked changes; commit or stash them first', {
          taskId,
          preview,
        });
      }
      if (preview.emptyBranch) {
        throw new RpcError('INVALID_ARGUMENT', 'the branch has no commit beyond its base', { taskId, preview });
      }
      if (!preview.canCleanMerge) {
        throw new RpcError('WORKSPACE_BUSY', 'the branch needs conflict resolution', {
          taskId,
          preview,
        });
      }
      if (expectedMainHead !== undefined && expectedMainHead !== preview.mainHead) {
        throw new RpcError('VERSION_CONFLICT', 'main moved since the preview; reload before merging', {
          taskId,
          expectedMainHead,
          actualMainHead: preview.mainHead,
        });
      }
      if (expectedTip !== undefined && expectedTip !== preview.branchTip) {
        throw new RpcError('VERSION_CONFLICT', 'the branch moved since the preview; reload before merging', {
          taskId,
          expectedTip,
          actualTip: preview.branchTip,
        });
      }
      try {
        const result = withRepoLock(repoRootOf(project.realPath), () => {
          const tip = branchTip(project.realPath, task.branchName as string);
          if (tip === undefined || tip !== preview.branchTip) {
            throw new RpcError('VERSION_CONFLICT', 'the branch moved after the preview; reload', {
              taskId,
              expectedTip: preview.branchTip,
              actualTip: tip ?? null,
            });
          }
          const merged = mergeWorktree({
            projectRoot: project.realPath,
            branchName: task.branchName as string,
            baseBranch: task.baseBranch as string,
            baseCommit: task.baseCommit as string,
            expectedTip: expectedTip ?? preview.branchTip,
            expectedMainHead: expectedMainHead ?? preview.mainHead,
            worktreeRoot: task.worktreeRoot,
            message: `Merge ${task.branchName}`,
          });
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
                mergedInto: task.baseBranch as string,
              });
            } else if (branchExists(project.realPath, task.branchName as string)) {
              removeBranch(project.realPath, task.branchName as string, {
                mergedInto: task.baseBranch as string,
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
            taskId,
            workspaceState: 'merged',
            alreadyMerged: merged.outcome === 'already_merged',
            mergeCommit: merged.head,
            cleanup,
            ...(cleanupError === undefined ? {} : { cleanupError }),
          };
        });
        options.invalidate?.(task.chiefSessionId, 'task', taskId);
        options.notify();
        return result;
      } catch (error) {
        if (error instanceof RpcError) throw error;
        throw new RpcError('WORKSPACE_BUSY', error instanceof Error ? error.message : String(error), {
          taskId,
          ...(error instanceof WorktreeError ? error.details : {}),
        });
      }
    },
  });

  router.register('task.workspace.mergeSession', {
    write: true,
    run: (params, context): unknown => {
      const project = requireProject(store, params);
      const taskId = readString(params, 'taskId');
      const expectedRevision = params['expectedRevision'];
      if (taskId === undefined || typeof expectedRevision !== 'number') {
        throw new RpcError('INVALID_ARGUMENT', 'taskId and expectedRevision are required');
      }
      const task = store.getTask(taskId);
      if (task === undefined || task.projectId !== project.id) {
        throw new RpcError('NOT_FOUND', `Task ${taskId} does not exist in this project`, { taskId });
      }
      if (task.status !== 'completed' || task.workspaceState !== 'branch_kept') {
        throw new RpcError('INVALID_ARGUMENT', 'only a completed retained branch can start a merge session', {
          taskId,
          status: task.status,
          workspaceState: task.workspaceState,
        });
      }
      if (task.revision !== expectedRevision) {
        throw new RpcError('VERSION_CONFLICT', 'the Task changed; reload before starting a merge session', {
          taskId,
          expectedRevision,
          actualRevision: task.revision,
        });
      }
      if (task.branchName === null || task.baseBranch === null || task.baseCommit === null) {
        throw new RpcError('INVALID_ARGUMENT', 'the Task branch record is incomplete', { taskId });
      }
      const preview = mergePreview({
        projectRoot: project.realPath,
        branchName: task.branchName,
        baseBranch: task.baseBranch,
        baseCommit: task.baseCommit,
        workspaceRelPath: task.workspaceRelPath,
        worktreeRoot: task.worktreeRoot,
      });
      if (!preview.mainTrackedClean) {
        throw new RpcError('WORKSPACE_BUSY', 'the main checkout has tracked changes; commit or stash them first', {
          taskId,
          preview,
        });
      }
      if (preview.emptyBranch) {
        throw new RpcError('INVALID_ARGUMENT', 'the branch has no commit beyond its base', { taskId, preview });
      }
      const seed = `${project.id}:${task.id}:${String(task.revision)}:${context.requestId}`;
      const sessionId = `s-${digestOfText(seed).slice(0, 12)}`;
      const inputId = `i-${digestOfText(`input:${seed}`).slice(0, 12)}`;
      const title = `合并 · ${task.branchName}`.slice(0, 60);
      if (store.getSession(sessionId) === undefined) {
        store.createSession({
          id: sessionId,
          projectId: project.id,
          roleId: 'chief',
          cwd: project.realPath,
          title,
        });
      }
      const prompt = [
        'This is a merge-only session, not a new feature. Do not ask the user to run shell commands.',
        '',
        `Merge branch ${task.branchName} from Task ${task.id} into ${task.baseBranch}.`,
        `Base commit: ${task.baseCommit}. Main branch: ${preview.mainBranch ?? '(detached)'}.`,
        `Preview: ${JSON.stringify({
          canCleanMerge: preview.canCleanMerge,
          alreadyMerged: preview.alreadyMerged,
          conflictFiles: preview.conflictFiles,
          bothModifiedFiles: preview.bothModifiedFiles,
          backlogIssues: preview.backlogIssues,
          mainAheadCount: preview.mainAheadCount,
          branchAheadCount: preview.branchAheadCount,
        })}`,
        '',
        'Rules:',
        '1. Create the merge Task first, before any merge operation on main. Use workKind=document for a clean merge or document/metadata-only conflicts; use workKind=implement when source code conflicts exist.',
        '2. Do not run git merge yourself. The host and the settler own .git.',
        '3. Clean merge: dispatch settler to run `git merge --no-ff`, preserve all original commit SHAs, then dispatch reviewer once on the merged tree, then settle.',
        '4. Conflict: dispatch settler to start `git merge --no-ff` and leave conflict markers. An exit code of 1 with conflict files is the expected preparation result, not a failed run; report the conflict file list and continue. For document/backlog conflicts, settler resolves only those files and commits. For code conflicts, dispatch one developer to edit only the listed conflict files, then reviewer, then targeted tester, then settler commits.',
        '5. Never rebase. Never force-overwrite main. On an unexpected conflict run `git merge --abort` and report.',
        '6. Do not add new backlog items or widen scope. Keep the merge Task limited to the merge and its evidence.',
      ].join('\n');
      const accepted = store.acceptInput({
        inputId,
        projectId: project.id,
        sessionId,
        actorId: context.actorId ?? 'local',
        sourceKey: `merge-session:${seed}`,
        requestKey: `merge-session:${seed}`,
        method: 'task.workspace.mergeSession',
        kind: 'user',
        payload: { content: [{ type: 'text', text: prompt }] },
      });
      options.invalidate?.(sessionId, 'session', sessionId);
      options.notify();
      return {
        sessionId,
        inputId: accepted.inputId,
        status: accepted.status,
        title,
        preview,
      };
    },
  });

  router.register('session.cleanup', {
    write: true,
    run: (params): unknown => {
      const project = requireProject(store, params);
      const sessionId = readString(params, 'sessionId');
      const expectedRevision = params['expectedRevision'];
      if (sessionId === undefined || typeof expectedRevision !== 'number') {
        throw new RpcError('INVALID_ARGUMENT', 'sessionId and expectedRevision are required');
      }
      const session = store.getSession(sessionId);
      if (session === undefined || session.projectId !== project.id) {
        throw new RpcError('NOT_FOUND', `session ${sessionId} does not exist in this project`, { sessionId });
      }
      const gaps = store.sessionCleanupGaps(sessionId);
      if (gaps.length > 0) {
        // A referenced or still-working session is never deleted: the reasons are the answer.
        throw new RpcError('WORKSPACE_BUSY', 'the session is still referenced or has unfinished work', { gaps });
      }
      options.invalidate?.(sessionId, 'session', sessionId);
      store.deleteSession({ sessionId, expectedRevision });
      cleanupSession(sessionId);
      return { sessionId, deleted: true };
    },
  });

  router.register('session.archive', {
    write: true,
    run: (params): unknown => {
      const project = requireProject(store, params);
      const sessionId = readString(params, 'sessionId');
      const expectedRevision = params['expectedRevision'];
      const archived = params['archived'];
      if (sessionId === undefined || typeof expectedRevision !== 'number' || typeof archived !== 'boolean') {
        throw new RpcError('INVALID_ARGUMENT', 'sessionId, expectedRevision and archived are required');
      }
      const session = store.getSession(sessionId);
      if (session === undefined || session.projectId !== project.id) {
        throw new RpcError('NOT_FOUND', `session ${sessionId} does not exist in this project`, { sessionId });
      }
      const updated = store.archiveSession({ sessionId, expectedRevision, archived });
      if (archived) cleanupSession(sessionId);
      options.invalidate?.(sessionId, 'session', sessionId);
      return { sessionId, ...updated };
    },
  });

  router.register('session.rename', {
    write: true,
    run: (params): unknown => {
      const project = requireProject(store, params);
      const sessionId = readString(params, 'sessionId');
      const expectedRevision = params['expectedRevision'];
      const raw = params['title'];
      if (sessionId === undefined || typeof expectedRevision !== 'number' || typeof raw !== 'string') {
        throw new RpcError('INVALID_ARGUMENT', 'sessionId, title and expectedRevision are required', {
          sessionId,
          title: raw,
        });
      }
      const session = store.getSession(sessionId);
      if (session === undefined || session.projectId !== project.id) {
        throw new RpcError('NOT_FOUND', `session ${sessionId} does not exist in this project`, { sessionId });
      }
      // The rail lists chief conversations, so naming a sub-session would be a write nobody can see
      // (and would invite a second, invisible vocabulary for the same session).
      if (session.roleId !== 'chief') {
        throw new RpcError('INVALID_ARGUMENT', 'only a chief session can be renamed', {
          sessionId,
          roleId: session.roleId,
        });
      }
      // A pasted name must not smuggle a newline into a one-line rail: collapse whitespace first.
      const title = raw.replace(/\s+/g, ' ').trim();
      if (title.length > 60) {
        throw new RpcError('INVALID_ARGUMENT', 'a session name is at most 60 characters', { length: title.length });
      }
      const renamed = store.renameSession({ sessionId, title: title === '' ? null : title, expectedRevision });
      options.invalidate?.(sessionId, 'session', sessionId);
      return { sessionId, title: renamed.title, revision: renamed.revision };
    },
  });

  router.register('session.fork', {
    write: true,
    run: (params): unknown => {
      const project = requireProject(store, params);
      const sessionId = readString(params, 'sessionId');
      if (sessionId === undefined) {
        throw new RpcError('INVALID_ARGUMENT', 'sessionId is required');
      }
      const session = store.getSession(sessionId);
      if (session === undefined || session.projectId !== project.id) {
        throw new RpcError('NOT_FOUND', `session ${sessionId} does not exist in this project`, { sessionId });
      }
      if (session.roleId !== 'chief') {
        throw new RpcError('INVALID_ARGUMENT', 'only a chief session can be forked', {
          sessionId,
          roleId: session.roleId,
        });
      }
      // A fork copies one point in the conversation: an input in flight has no settled branch yet.
      const busy = store
        .listInputs(sessionId)
        .filter((input) => input.status === 'queued' || input.status === 'processing' || input.status === 'interrupted')
        .map((input) => input.inputId);
      if (busy.length > 0) {
        throw new RpcError('WORKSPACE_BUSY', 'the session still has unfinished work; let it settle before forking', {
          sessionId,
          inputs: busy,
        });
      }
      const binding = store.getSessionBinding(sessionId);
      if (binding === undefined || !binding.hasHistory) {
        throw new RpcError('INVALID_ARGUMENT', 'cannot fork an empty session', { sessionId });
      }
      if (!existsSync(binding.piFile)) {
        throw new RpcError('HISTORY_UNAVAILABLE', 'the bound history file is missing; there is nothing to fork', {
          sessionId,
          piFile: binding.piFile,
        });
      }
      const forkFile = options.forkSessionFile;
      if (forkFile === undefined) {
        throw new RpcError('INVALID_ARGUMENT', 'this server cannot fork sessions');
      }
      // A caller may name the copy (same whitespace/cap rule as `session.rename`); otherwise the
      // source's displayed name plus `(fork)`, keeping the marker inside the 60-code-point cap.
      const requested = (readString(params, 'title') ?? '').replace(/\s+/g, ' ').trim();
      const title =
        requested === '' ? forkTitle(forkBaseTitle(store, session)) : truncateTitle(requested, 60);
      const newSessionId = `s-${randomUUID().replace(/-/g, '').slice(0, 12)}`;
      let forked: { readonly piFile: string; readonly leafEntryId: string };
      try {
        // The file's current leaf is the fork point: a recorded binding entry can lag a compaction.
        forked = forkFile({ sourcePiFile: binding.piFile, cwd: session.cwd });
      } catch (error) {
        throw new RpcError(
          'INVALID_ARGUMENT',
          `the conversation could not be forked: ${error instanceof Error ? error.message : String(error)}`,
          { sessionId },
        );
      }
      try {
        store.createForkedChiefSession({
          id: newSessionId,
          projectId: project.id,
          cwd: session.cwd,
          title,
          piFile: forked.piFile,
          branchEntryId: forked.leafEntryId,
          configHash: binding.configHash,
          rulesHash: binding.rulesHash,
        });
      } catch (error) {
        // The rows are the record: a fork that could not be recorded must not leave a stray history.
        rmSync(forked.piFile, { force: true });
        throw error instanceof RpcError
          ? error
          : new RpcError('STORAGE_UNAVAILABLE', `the forked session could not be saved: ${String(error)}`, {
              sessionId: newSessionId,
            });
      }
      options.invalidate?.(newSessionId, 'session', newSessionId);
      return { sessionId: newSessionId, title, revision: 1 };
    },
  });

  router.register('session.recovery.resolve', {
    write: true,
    run: (params, context): unknown => {
      const project = requireProject(store, params);
      const sessionId = readString(params, 'sessionId');
      const inputId = readString(params, 'inputId');
      const expectedRevision = params['expectedRevision'];
      const resolution = params['resolution'];
      if (sessionId === undefined || inputId === undefined || typeof expectedRevision !== 'number') {
        throw new RpcError('INVALID_ARGUMENT', 'sessionId, inputId and expectedRevision are required');
      }
      if (resolution !== 'completed' && resolution !== 'failed' && resolution !== 'stopped') {
        throw new RpcError('INVALID_ARGUMENT', 'resolution must be completed, failed or stopped');
      }
      const session = store.getSession(sessionId);
      if (session === undefined || session.projectId !== project.id) {
        throw new RpcError('NOT_FOUND', `session ${sessionId} does not exist in this project`, { sessionId });
      }
      const evidenceRefs = params['evidenceRefs'];
      // No evidence, no closure: the input stays interrupted and the caller brings real verification.
      if (
        !Array.isArray(evidenceRefs) ||
        evidenceRefs.length === 0 ||
        evidenceRefs.some((entry) => typeof entry !== 'string' || entry.trim() === '')
      ) {
        throw new RpcError('PI_INPUT_UNCONFIRMED', 'resolution needs evidenceRefs describing what was verified', {
          inputId,
        });
      }
      const resolved = store.resolveInterruptedInput({
        sessionId,
        inputId,
        expectedRevision,
        resolution,
        evidenceRefs: evidenceRefs as string[],
        resolvedBy: context.actor,
      });
      // The session may now consume its remaining work.
      options.invalidate?.(sessionId, 'input', inputId);
      // Resolving the last interrupted member settles the step; no run outcome will report it.
      wakeSettledStep(store, store.getInput(inputId)?.taskId ?? null, options);
      options.notify();
      return {
        inputId: resolved.inputId,
        status: resolved.status,
        revision: resolved.revision,
        recovery: resolved.recovery,
      };
    },
  });

  router.register('interaction.respond', {
    write: true,
    run: (params, context): unknown => {
      const project = requireProject(store, params);
      const interactionId = readString(params, 'interactionId');
      const expectedRevision = params['expectedRevision'];
      if (interactionId === undefined || typeof expectedRevision !== 'number') {
        throw new RpcError('INVALID_ARGUMENT', 'interactionId and expectedRevision are required');
      }
      if (!Object.hasOwn(params, 'response')) {
        throw new RpcError('INVALID_ARGUMENT', 'response is required');
      }
      const interaction = store.getInteraction(interactionId);
      if (interaction === undefined || interaction.projectId !== project.id) {
        throw new RpcError('NOT_FOUND', `interaction ${interactionId} does not exist in this project`, {
          interactionId,
        });
      }
      const chiefSessionId = readString(params, 'chiefSessionId');
      // A page answers on the channel it watches: the interaction's own session, or the chief
      // of the Task that member question belongs to (M5: members present through the chief).
      const ownerTask = interaction.taskId === null ? undefined : store.getTask(interaction.taskId);
      const ownsIt = chiefSessionId === undefined
        || interaction.sessionId === chiefSessionId
        || ownerTask?.chiefSessionId === chiefSessionId;
      if (!ownsIt) {
        throw new RpcError('FORBIDDEN', 'this interaction belongs to another chief session', {
          interactionId,
          sessionId: interaction.sessionId,
        });
      }
      const saved = store.resolveInteraction({
        interactionId,
        expectedRevision,
        response: params['response'],
        answeredBy: context.actorId ?? context.actor,
        requestKey: context.requestId === '' ? `answer:${interactionId}` : context.requestId,
      });
      // The answer is durable before it is handed back to the model.
      options.resolveInteraction?.(interactionId, saved.response === null ? null : JSON.parse(saved.response));
      options.invalidate?.(interaction.sessionId, 'interaction', interactionId);
      // A member's question is presented on the chief's channel (M5), so the chief's pending
      // list must learn that it left: otherwise the answered card stays visible there.
      const taskChiefSessionId = interaction.taskId === null
        ? null
        : (store.getTask(interaction.taskId)?.chiefSessionId ?? null);
      if (taskChiefSessionId !== null && taskChiefSessionId !== interaction.sessionId) {
        options.invalidate?.(taskChiefSessionId, 'interaction', interactionId);
      }
      return {
        interactionId,
        state: saved.state,
        revision: saved.revision,
        response: saved.response === null ? null : (JSON.parse(saved.response) as unknown),
      };
    },
  });

  // Backlog writes. The file is the authority (BF-2..BF-3): these methods validate identity and
  // shape, call the one store that owns the file, and report what the file now says. A conflict
  // returns the current entry so the caller can merge without re-reading blindly.
  router.register('backlog.add', {
    write: true,
    run: async (params, context): Promise<unknown> => {
      const project = requireProject(store, params);
      const title = readString(params, 'title');
      if (title === undefined) {
        throw new RpcError('INVALID_ARGUMENT', 'title is required');
      }
      const specRefs = stringList(params, 'specRefs');
      const localMax = maxBacklogNumber(readBacklog(project.realPath).items);
      const id = store.allocateBacklogId(project.id, localMax);
      const item = await backlogCall(() =>
        addItem(project.realPath, {
          id,
          title,
          ...(readString(params, 'body') === undefined ? {} : { body: readString(params, 'body') as string }),
          ...(specRefs === undefined ? {} : { specRefs }),
          source: '界面',
          actorId: context.actorId ?? 'local',
        }),
      );
      notifyBacklog(options, project.id, item.id);
      return backlogWriteResult(item);
    },
  });

  router.register('backlog.update', {
    write: true,
    run: async (params, context): Promise<unknown> => {
      const project = requireProject(store, params);
      const id = readString(params, 'id');
      const expectedDigest = readString(params, 'expectedDigest');
      if (id === undefined || expectedDigest === undefined) {
        throw new RpcError('INVALID_ARGUMENT', 'id and expectedDigest are required');
      }
      const specRefs = stringList(params, 'specRefs');
      const item = await backlogCall(() =>
        updateItem(
          project.realPath,
          id,
          expectedDigest,
          {
            ...(readString(params, 'title') === undefined ? {} : { title: readString(params, 'title') as string }),
            ...(typeof params['body'] === 'string' ? { body: params['body'] as string } : {}),
            ...(specRefs === undefined ? {} : { specRefs }),
          },
          context.actorId ?? 'local',
        ),
      );
      notifyBacklog(options, project.id, item.id);
      return backlogWriteResult(item);
    },
  });

  router.register('backlog.close', {
    write: true,
    run: async (params, context): Promise<unknown> => {
      const project = requireProject(store, params);
      const id = readString(params, 'id');
      const state = readString(params, 'state');
      const note = readString(params, 'note');
      if (id === undefined || (state !== 'done' && state !== 'dropped') || note === undefined) {
        throw new RpcError('INVALID_ARGUMENT', 'id, state (done|dropped) and note are required');
      }
      const expectedDigest = readString(params, 'expectedDigest');
      const taskIds = stringList(params, 'taskIds');
      const item = await backlogCall(() =>
        closeItem(
          project.realPath,
          id,
          expectedDigest,
          { state, note, ...(taskIds === undefined ? {} : { taskIds }) },
          context.actorId ?? 'local',
        ),
      );
      notifyBacklog(options, project.id, item.id);
      return backlogWriteResult(item);
    },
  });

  router.register('backlog.reopen', {
    write: true,
    run: async (params, context): Promise<unknown> => {
      const project = requireProject(store, params);
      const id = readString(params, 'id');
      const expectedDigest = readString(params, 'expectedDigest');
      const note = readString(params, 'note');
      if (id === undefined || expectedDigest === undefined || note === undefined) {
        throw new RpcError('INVALID_ARGUMENT', 'id, expectedDigest and note are required');
      }
      const item = await backlogCall(() =>
        reopenItem(project.realPath, id, expectedDigest, note, context.actorId ?? 'local'),
      );
      notifyBacklog(options, project.id, item.id);
      return backlogWriteResult(item);
    },
  });
}

const FORK_TITLE_LIMIT = 60;
const FORK_SUFFIX = ' (fork)';

/**
 * One-line title under a UTF-16 length cap — the same unit `session.rename` and the rail's input
 * enforce, so a fork's name can always be edited later. Never splits a surrogate pair.
 */
function truncateTitle(title: string, limit = FORK_TITLE_LIMIT): string {
  if (title.length <= limit) return title;
  let out = '';
  for (const point of title) {
    if ((out + point).length > limit - 1) break;
    out += point;
  }
  return `${out}…`;
}

/** `${base} (fork)` with the base shortened so the marker survives the cap. */
function forkTitle(base: string): string {
  return `${truncateTitle(base, FORK_TITLE_LIMIT - FORK_SUFFIX.length)}${FORK_SUFFIX}`;
}

/**
 * The source conversation's displayed name: the stored name, else the first line of its first user
 * message — the same rule the rail shows, without its display truncation (the fork's own cap trims).
 */
function forkBaseTitle(store: Store, session: { readonly id: string; readonly title: string | null }): string {
  if (session.title !== null && session.title.trim() !== '') return session.title.trim();
  const first = store.listInputs(session.id).find((input) => input.kind === 'user');
  const text = first === undefined ? '' : (textOfPayload(first.payload) ?? '');
  const line = text
    .split('\n')
    .map((entry) => entry.trim())
    .find((entry) => entry !== '');
  return line === undefined || line === '' ? 'Chat' : line;
}

function stopResult(
  store: Store,
  sessionId: string,
  inputId: string,
  status: InputRow['status'],
  stopRequested: boolean,
  invalidate?: (sessionId: string, entity: 'input' | 'task' | 'session' | 'interaction' | 'backlog', id: string) => void,
): Record<string, unknown> {
  const input = store.getInput(inputId);
  const running = store.listInputs(sessionId).some((entry) => entry.status === 'processing');
  invalidate?.(sessionId, 'input', inputId);
  // The rail's running/idle grouping changes with any stop result, settled or still stopping.
  invalidate?.(sessionId, 'session', sessionId);
  return {
    inputId,
    // The row is the truth: the value from requestStop is the pre-abort status and would contradict
    // an activity that already says the run settled.
    status: input?.status ?? status,
    revision: input?.revision ?? 0,
    stopRequested,
    // Until the run really settles the session is stopping; the client must not assume it stopped.
    activity: running ? 'stopping' : 'idle',
  };
}

/**
 * After a transition that can leave the Task's current step settled with nobody waiting, give the
 * idle chief its one turn. The step-wake rules (dedupe, chief busy, Task not running) decide; this
 * only supplies the three transitions that produce no run outcome. Returns whether a notice was
 * queued, so the caller can wake the worker to claim it at once.
 */
function wakeSettledStep(store: Store, taskId: string | null, options: WriteMethodsOptions): boolean {
  if (taskId === null) return false;
  try {
    const woke = wakeForSettledStep(store, taskId);
    if (!woke.woken) return false;
    const chief = store.getTask(taskId)?.chiefSessionId;
    if (chief !== undefined) options.invalidate?.(chief, 'session', chief);
    return true;
  } catch {
    // The transition already happened. A lost notice is recovered by the startup scan, so a wake
    // failure must not turn a completed stop or resolve into an RPC error.
    return false;
  }
}

/** Map the backlog store's failures onto the public error contract, keeping the actionable facts. */
async function backlogCall<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof BacklogConflictError) {
      throw new RpcError('VERSION_CONFLICT', error.message, { current: error.item });
    }
    if (error instanceof BacklogProblemError) {
      throw new RpcError('INVALID_ARGUMENT', error.message, {
        backlogId: error.id,
        issues: error.issues,
      });
    }
    if (error instanceof BacklogNotFoundError) {
      throw new RpcError('NOT_FOUND', error.message, { backlogId: error.id });
    }
    throw new RpcError('INVALID_ARGUMENT', error instanceof Error ? error.message : String(error));
  }
}

function backlogWriteResult(item: BacklogItem): Record<string, unknown> {
  return { item };
}

/**
 * The backlog is project-scoped, but subscriptions are per session: tell every session of the
 * project so an open project page or conversation view re-reads it.
 */
function notifyBacklog(
  options: WriteMethodsOptions,
  projectId: string,
  backlogId: string,
): void {
  for (const session of options.store.listSessions()) {
    if (session.projectId === projectId) {
      options.invalidate?.(session.id, 'backlog', backlogId);
    }
  }
}

function stringList(params: Record<string, unknown>, key: string): string[] | undefined {
  const value = params[key];
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) {
    throw new RpcError('INVALID_ARGUMENT', `${key} must be a list of strings`, { [key]: value });
  }
  return value as string[];
}

function requireProject(store: Store, params: Record<string, unknown>) {
  const projectId = readString(params, 'projectId');
  if (projectId === undefined) {
    throw new RpcError('INVALID_ARGUMENT', 'projectId is required');
  }
  const project = store.getProject(projectId);
  if (project === undefined) {
    throw new RpcError('NOT_FOUND', `project ${projectId} does not exist`, { projectId });
  }
  return project;
}

function readString(params: Record<string, unknown>, key: string): string | undefined {
  const value = params[key];
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

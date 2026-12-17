/**
 * Startup reconciliation for Task worktrees (A2b). It only repairs facts the host can prove from
 * SQLite and Git: a landing that already reached the base branch, an active workspace that vanished,
 * empty directories under the Kaiming worktree root, and sandbox temp roots of dead processes.
 * It never deletes non-empty worktrees or user files.
 */
import { existsSync, readdirSync, realpathSync, rmdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Store, TaskRow } from '../store/store.ts';
import {
  branchTip,
  defaultWorktreeRoot,
  isAncestor,
  pruneWorktrees,
  worktreeRegistered,
} from './worktree.ts';

function canonicalPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

export interface ReconcileResult {
  readonly landingsMerged: number;
  readonly landingsBranchKept: number;
  readonly branchMergesRecovered: number;
  readonly terminalWorkspacesRemoved: number;
  readonly terminalBranchesCleared: number;
  readonly activeMissing: number;
  readonly orphanDirectories: number;
  readonly deadTempRoots: number;
}

function projectOf(store: Store, task: TaskRow) {
  return store.getProject(task.projectId);
}

function recoverLandings(store: Store, log?: (line: string) => void): { merged: number; kept: number } {
  let merged = 0;
  let kept = 0;
  for (const task of store.listLandingTasks()) {
    // Terminal rows are repaired by reconcileTerminalWorkspaces, never resurrected as paused.
    if (task.status === 'completed' || task.status === 'cancelled') continue;
    const project = projectOf(store, task);
    if (project === undefined) continue;
    const landed = task.landedCommit;
    const base = task.baseBranch;
    const alreadyMerged =
      landed !== null &&
      base !== null &&
      landed !== task.baseCommit &&
      isAncestor(project.realPath, landed, base);
    try {
      if (alreadyMerged) {
        store.markLandingMerged(task.id, 'landing recovered after restart; call task(op=end) to close');
        merged += 1;
        log?.(`recovered landing ${task.id} as merged`);
      } else {
        store.markLandingBranchKept(
          task.id,
          'landing did not reach the base branch before the process restarted',
        );
        kept += 1;
        log?.(`recovered landing ${task.id} as branch_kept`);
      }
    } catch (error) {
      log?.(`could not recover landing ${task.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { merged, kept };
}

/**
 * A completed branch_kept Task whose branch is already an ancestor of its base was merged, but the
 * host may have crashed between `git merge` and the SQLite update. This is a proof, not a guess.
 */
function recoverMergedBranches(store: Store, log?: (line: string) => void): number {
  let merged = 0;
  for (const project of store.listProjectSummaries()) {
    for (const task of store.listTasks(project.id)) {
      if (task.workspaceState !== 'branch_kept') continue;
      // Cancelled work is never recovered as merged: it may have no commit beyond the base.
      if (task.status !== 'completed') continue;
      const branch = task.branchName;
      const base = task.baseBranch;
      if (branch === null || base === null) continue;
      const tip = branchTip(project.realPath, branch);
      if (tip === undefined || tip === task.baseCommit) continue;
      if (!isAncestor(project.realPath, tip, base)) continue;
      try {
        store.markWorkspaceMerged(task.id, 'merge recovered after restart');
        merged += 1;
        log?.(`recovered completed Task ${task.id} as merged`);
      } catch (error) {
        log?.(`could not recover merged branch ${task.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  return merged;
}

function worktreePresent(task: TaskRow): boolean {
  const path = task.workspacePath;
  const root = task.worktreeRoot;
  return (path !== null && existsSync(path)) || (root !== null && existsSync(root));
}

/**
 * Repair terminal rows that can no longer point at a deliverable workspace. This is deliberately
 * conservative: a missing branch is evidence of absence, never evidence that the branch was merged;
 * existing directories and branches are left for explicit host cleanup.
 */
function reconcileTerminalWorkspaces(
  store: Store,
  log?: (line: string) => void,
): { removed: number; branchesCleared: number } {
  let removed = 0;
  let branchesCleared = 0;
  for (const project of store.listProjectSummaries()) {
    for (const task of store.listTasks(project.id)) {
      if (task.status !== 'completed' && task.status !== 'cancelled') continue;
      const present = worktreePresent(task);
      const branch = task.branchName;
      const branchPresent = branch !== null && branchTip(project.realPath, branch) !== undefined;
      if (task.workspaceState === 'active' || task.workspaceState === 'landing') {
        if (present || branchPresent) continue;
        try {
          store.markWorkspaceRemoved(task.id, task.revision, {
            branchRemoved: branch !== null,
          });
          removed += 1;
          log?.(`recovered terminal Task ${task.id} as removed: worktree and branch are gone`);
        } catch (error) {
          log?.(`could not reconcile terminal Task ${task.id}: ${error instanceof Error ? error.message : String(error)}`);
        }
        continue;
      }
      if (task.workspaceState !== 'branch_kept') continue;
      if (branch === null) {
        if (present) continue;
        try {
          store.markWorkspaceRemoved(task.id, task.revision);
          removed += 1;
          log?.(`recovered terminal Task ${task.id} as removed: branch record and worktree are gone`);
        } catch (error) {
          log?.(`could not reconcile branch_kept Task ${task.id}: ${error instanceof Error ? error.message : String(error)}`);
        }
        continue;
      }
      if (branchPresent) {
        if (!present) {
          log?.(`terminal branch_kept Task ${task.id} keeps branch ${branch} but its worktree is missing`);
        }
        continue;
      }
      try {
        if (present) {
          store.markWorkspaceBranchRemoved(task.id, task.revision, {
            preserveReason: task.blockReason !== null,
          });
          branchesCleared += 1;
          log?.(`cleared missing branch reference for terminal Task ${task.id}; worktree remains for explicit cleanup`);
        } else {
          store.markWorkspaceRemoved(task.id, task.revision, { branchRemoved: true });
          removed += 1;
          log?.(`recovered terminal Task ${task.id} as removed: retained branch and worktree are gone`);
        }
      } catch (error) {
        log?.(`could not reconcile branch_kept Task ${task.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  return { removed, branchesCleared };
}

function pauseMissingWorktrees(store: Store, log?: (line: string) => void): number {
  let missing = 0;
  for (const project of store.listProjectSummaries()) {
    for (const task of store.listTasks(project.id)) {
      if (task.workspaceState !== 'active' && task.workspaceState !== 'landing') continue;
      if (task.status === 'completed' || task.status === 'cancelled') continue;
      const path = task.workspacePath;
      const root = task.worktreeRoot ?? path;
      const gone =
        path === null ||
        !existsSync(path) ||
        (root !== null && !worktreeRegistered(project.realPath, root));
      if (!gone) continue;
      try {
        store.pauseTaskForMissingWorkspace(
          task.id,
          `the Task worktree is missing (${path ?? 'no recorded path'}); restore it or cancel/recover the Task`,
        );
        missing += 1;
        log?.(`paused Task ${task.id}: worktree is missing`);
      } catch (error) {
        log?.(`could not pause Task ${task.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  return missing;
}

function cleanOrphans(store: Store, root: string, log?: (line: string) => void): number {
  let removed = 0;
  let projects: string[];
  try {
    projects = readdirSync(root);
  } catch {
    return 0;
  }
  for (const projectId of projects) {
    const projectDir = join(root, projectId);
    let taskNames: string[];
    try {
      if (!statSync(projectDir).isDirectory()) continue;
      taskNames = readdirSync(projectDir);
    } catch {
      continue;
    }
    const project = store.listProjectSummaries().find((entry) => entry.id === projectId);
    const known = new Set(
      project === undefined
        ? []
        : store
            .listTasks(project.id)
            .map((task) => task.worktreeRoot)
            .filter((path): path is string => path !== null)
            .map(canonicalPath),
    );
    for (const taskName of taskNames) {
      const path = join(projectDir, taskName);
      if (known.has(canonicalPath(path))) continue;
      try {
        if (readdirSync(path).length === 0) {
          rmdirSync(path);
          removed += 1;
          log?.(`removed empty orphan worktree directory ${path}`);
        } else {
          log?.(`left non-empty orphan directory ${path} for review`);
        }
      } catch {
        // Not an empty directory or not removable: report nothing as cleaned.
      }
    }
    try {
      if (readdirSync(projectDir).length === 0) rmdirSync(projectDir);
    } catch {
      // A sibling Task may still exist.
    }
    if (project !== undefined) pruneWorktrees(project.realPath);
  }
  return removed;
}

function cleanDeadTempRoots(log?: (line: string) => void): number {
  const parent = join(tmpdir(), 'kaiming');
  let names: string[];
  try {
    names = readdirSync(parent);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of names) {
    if (!/^p-\d+$/.test(name)) continue;
    const pid = Number(name.slice(2));
    if (!Number.isFinite(pid) || pid === process.pid) continue;
    let alive = true;
    try {
      process.kill(pid, 0);
    } catch (error) {
      alive = (error as NodeJS.ErrnoException).code !== 'ESRCH';
    }
    if (alive) continue;
    try {
      rmSync(join(parent, name), { recursive: true, force: true });
      removed += 1;
      log?.(`removed sandbox temp root of dead process ${pid}`);
    } catch {
      // A live/new process may have recreated it.
    }
  }
  return removed;
}

export function reconcileWorkspaces(
  store: Store,
  options: { readonly worktreeRoot?: string; readonly log?: (line: string) => void } = {},
): ReconcileResult {
  const landings = recoverLandings(store, options.log);
  const branchMergesRecovered = recoverMergedBranches(store, options.log);
  const terminal = reconcileTerminalWorkspaces(store, options.log);
  const activeMissing = pauseMissingWorktrees(store, options.log);
  const orphanDirectories = cleanOrphans(store, options.worktreeRoot ?? defaultWorktreeRoot(), options.log);
  const deadTempRoots = cleanDeadTempRoots(options.log);
  return {
    landingsMerged: landings.merged,
    landingsBranchKept: landings.kept,
    branchMergesRecovered,
    terminalWorkspacesRemoved: terminal.removed,
    terminalBranchesCleared: terminal.branchesCleared,
    activeMissing,
    orphanDirectories,
    deadTempRoots,
  };
}

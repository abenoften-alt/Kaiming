/**
 * The per-process sandbox temp root is reusable across the multi-turn sessions of one workbench.
 * Removing a Session's directory while its cached Pi instance still points at it would break the
 * next bash call, so every exact cleanup disposes the instance first. The sweep is a last resort for
 * idle directories that outlived their Task/Session; execution also recreates a missing temp dir.
 */
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Store } from '../store/store.ts';
import type { SandboxRuntime } from './os-sandbox.ts';


export interface TempRegistry {
  dispose(sessionId: string): void;
}

export interface SweepResult {
  readonly removedSessions: number;
  readonly removedTasks: number;
  readonly skipped: number;
}

const TEMP_ID = /^[st]-[A-Za-z0-9_-]+$/;
const DEFAULT_IDLE_MS = 24 * 60 * 60 * 1000;

function tempPath(sandbox: SandboxRuntime, id: string): string | null {
  if (!TEMP_ID.test(id) || basename(id) !== id) return null;
  return join(sandbox.tempRoot, id);
}

export function removeSessionTemp(sandbox: SandboxRuntime, sessionId: string): boolean {
  const path = tempPath(sandbox, sessionId);
  if (path === null) return false;
  if (!existsSync(path)) return false;
  try {
    rmSync(path, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

export function removeTaskTemp(sandbox: SandboxRuntime, taskId: string): boolean {
  const path = tempPath(sandbox, taskId);
  if (path === null) return false;
  if (!existsSync(path)) return false;
  try {
    rmSync(path, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

/** Dispose the cached Pi instance before deleting the directory its bash operations point at. */
export function disposeAndRemoveSession(
  registry: TempRegistry,
  sandbox: SandboxRuntime,
  sessionId: string,
): boolean {
  try {
    registry.dispose(sessionId);
  } catch {
    // The instance may already be gone; deleting its temp dir is still safe.
  }
  return removeSessionTemp(sandbox, sessionId);
}

/** Remove a terminal Task's member directories and the Task-owned worktree-setup directory. */
export function cleanupTaskTemp(
  store: Store,
  registry: TempRegistry,
  sandbox: SandboxRuntime,
  taskId: string,
): boolean {
  let removed = false;
  for (const member of store.listTaskSessions(taskId)) {
    removed = disposeAndRemoveSession(registry, sandbox, member.sessionId) || removed;
  }
  return removeTaskTemp(sandbox, taskId) || removed;
}

function inputBusy(store: Store, sessionId: string): boolean {
  return store
    .listInputs(sessionId)
    .some((input) => input.status === 'processing' || input.status === 'queued');
}

function taskBusy(store: Store, taskId: string): boolean {
  return store.listTaskSessions(taskId).some((member) => inputBusy(store, member.sessionId));
}

function ageOf(timestamp: string | undefined, fallbackPath: string, now: number): number {
  const recorded = timestamp === undefined ? Number.NaN : Date.parse(timestamp);
  if (Number.isFinite(recorded)) return now - recorded;
  try {
    return now - statSync(fallbackPath).mtimeMs;
  } catch {
    return 0;
  }
}

function latestTimestamp(left: string | undefined, right: string | undefined): string | undefined {
  const leftMs = left === undefined ? Number.NaN : Date.parse(left);
  const rightMs = right === undefined ? Number.NaN : Date.parse(right);
  if (!Number.isFinite(leftMs)) return right;
  if (!Number.isFinite(rightMs)) return left;
  return leftMs >= rightMs ? left : right;
}

/** Conversation activity lives on its inputs; sessions.updatedAt alone only tracks binding edits. */
function sessionActivity(store: Store, sessionId: string, updatedAt: string | undefined): string | undefined {
  let latest = updatedAt;
  for (const input of store.listInputs(sessionId)) {
    latest = latestTimestamp(latest, input.updatedAt);
  }
  return latest;
}

function taskActivity(store: Store, taskId: string, updatedAt: string | undefined): string | undefined {
  let latest = updatedAt;
  for (const member of store.listTaskSessions(taskId)) {
    latest = latestTimestamp(
      latest,
      sessionActivity(store, member.sessionId, store.getSession(member.sessionId)?.updatedAt),
    );
  }
  return latest;
}

/**
 * Scan only the directories in one temp root (no DB table scan). A directory is removed only when
 * it is not processing/queued and its owning Session/Task has been idle longer than `idleMs`.
 * Unknown `s-*`/`t-*` directories use their filesystem mtime.
 */
export function sweepTempRoots(params: {
  readonly store: Store;
  readonly registry: TempRegistry;
  readonly sandbox: SandboxRuntime;
  readonly now?: number;
  readonly idleMs?: number;
}): SweepResult {
  const now = params.now ?? Date.now();
  const idleMs = params.idleMs ?? DEFAULT_IDLE_MS;
  let names: string[];
  try {
    names = readdirSync(params.sandbox.tempRoot);
  } catch {
    return { removedSessions: 0, removedTasks: 0, skipped: 0 };
  }
  let removedSessions = 0;
  let removedTasks = 0;
  let skipped = 0;
  for (const name of names) {
    if (!TEMP_ID.test(name) || basename(name) !== name) continue;
    const path = join(params.sandbox.tempRoot, name);
    try {
      if (!statSync(path).isDirectory()) continue;
    } catch {
      continue;
    }
    if (name.startsWith('s-')) {
      const session = params.store.getSession(name);
      if (session !== undefined && inputBusy(params.store, name)) {
        skipped += 1;
        continue;
      }
      if (ageOf(sessionActivity(params.store, name, session?.updatedAt), path, now) < idleMs) {
        skipped += 1;
        continue;
      }
      if (disposeAndRemoveSession(params.registry, params.sandbox, name)) removedSessions += 1;
      continue;
    }
    const task = params.store.getTask(name);
    if (task !== undefined && taskBusy(params.store, name)) {
      skipped += 1;
      continue;
    }
    if (ageOf(taskActivity(params.store, name, task?.updatedAt), path, now) < idleMs) {
      skipped += 1;
      continue;
    }
    if (cleanupTaskTemp(params.store, params.registry, params.sandbox, name)) removedTasks += 1;
  }
  return { removedSessions, removedTasks, skipped };
}

import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SandboxRuntime } from '../src/runtime/os-sandbox.ts';
import {
  disposeAndRemoveSession,
  removeSessionTemp,
  sweepTempRoots,
  type TempRegistry,
} from '../src/runtime/temp-cleanup.ts';
import { InputRunner } from '../src/runtime/runner.ts';
import type { Store } from '../src/store/store.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function root(): string {
  const path = mkdtempSync(join(tmpdir(), 'kaiming-temp-cleanup-'));
  dirs.push(path);
  return path;
}

function sandbox(tempRoot: string): SandboxRuntime {
  return { tempRoot } as SandboxRuntime;
}

interface FakeRows {
  readonly sessions?: Record<string, { updatedAt: string }>;
  readonly tasks?: Record<string, { updatedAt: string }>;
  readonly inputs?: Record<string, Array<{ status: string; updatedAt?: string }>>;
  readonly members?: Record<string, string[]>;
}

function fakeStore(rows: FakeRows): Store {
  return {
    getSession: (id: string) =>
      rows.sessions?.[id] === undefined ? undefined : ({ id, updatedAt: rows.sessions[id].updatedAt } as never),
    getTask: (id: string) =>
      rows.tasks?.[id] === undefined ? undefined : ({ id, updatedAt: rows.tasks[id].updatedAt } as never),
    listInputs: (id: string) => rows.inputs?.[id] ?? [],
    listTaskSessions: (id: string) =>
      (rows.members?.[id] ?? []).map((sessionId) => ({ taskId: id, sessionId })),
  } as unknown as Store;
}

describe('tempRoot cleanup', () => {
  it('removes exactly one session directory and rejects path-like ids', () => {
    const base = root();
    const target = join(base, 's-old');
    mkdirSync(target, { recursive: true });
    expect(removeSessionTemp(sandbox(base), 's-old')).toBe(true);
    const kept = join(base, 's-keep');
    mkdirSync(kept, { recursive: true });
    expect(() => removeSessionTemp(sandbox(base), 's-keep/evil')).not.toThrow();
    expect(removeSessionTemp(sandbox(base), 's-keep/evil')).toBe(false);
    expect(existsSync(kept)).toBe(true);
  });

  it('disposes before removing and skips busy, fresh or recently active sessions', () => {
    const base = root();
    const old = join(base, 's-old');
    const busy = join(base, 's-busy');
    const fresh = join(base, 's-fresh');
    const recent = join(base, 's-recent');
    const taskOld = join(base, 't-old');
    const taskBusy = join(base, 't-busy');
    const cache = join(base, 'cache');
    for (const path of [old, busy, fresh, recent, taskOld, taskBusy, cache]) mkdirSync(path, { recursive: true });
    const now = Date.parse('2026-12-06T00:00:00.000Z');
    const oldAt = '2026-12-04T00:00:00.000Z';
    const freshAt = '2026-12-05T23:30:00.000Z';
    const order: string[] = [];
    const registry: TempRegistry = {
      dispose: (sessionId) => {
        order.push(sessionId);
      },
    };
    const store = fakeStore({
      sessions: {
        's-old': { updatedAt: oldAt },
        's-busy': { updatedAt: oldAt },
        's-fresh': { updatedAt: freshAt },
        's-recent': { updatedAt: oldAt },
      },
      tasks: {
        't-old': { updatedAt: oldAt },
        't-busy': { updatedAt: oldAt },
      },
      inputs: {
        's-busy': [{ status: 'processing' }],
        's-old': [{ status: 'completed' }],
        's-recent': [{ status: 'completed', updatedAt: freshAt }],
      },
      members: {
        't-old': ['s-member'],
        't-busy': ['s-busy'],
      },
    });
    const result = sweepTempRoots({ store, registry, sandbox: sandbox(base), now });
    expect(result).toEqual({ removedSessions: 1, removedTasks: 1, skipped: 4 });
    expect([...order].sort()).toEqual(['s-member', 's-old']);
    expect(removeSessionTemp(sandbox(base), 's-old')).toBe(false);
    expect(removeSessionTemp(sandbox(base), 's-busy')).toBe(true);
    expect(removeSessionTemp(sandbox(base), 's-fresh')).toBe(true);
    expect(removeSessionTemp(sandbox(base), 's-recent')).toBe(true);
    expect(removeSessionTemp(sandbox(base), 't-old')).toBe(false);
    expect(removeSessionTemp(sandbox(base), 't-busy')).toBe(true);
    expect(existsSync(cache)).toBe(true);
  });

  it('uses mtime for orphan directories and leaves unrelated entries alone', () => {
    const base = root();
    const orphan = join(base, 's-orphan');
    const freshOrphan = join(base, 't-fresh');
    const unrelated = join(base, 'probe-1');
    mkdirSync(orphan, { recursive: true });
    mkdirSync(freshOrphan, { recursive: true });
    mkdirSync(unrelated, { recursive: true });
    const now = Date.now();
    const old = new Date(now - 2 * 60 * 60 * 1000);
    utimesSync(orphan, old, old);
    const result = sweepTempRoots({
      registry: { dispose: () => undefined },
      store: fakeStore({}),
      sandbox: sandbox(base),
      now,
      idleMs: 60 * 60 * 1000,
    });
    expect(result.removedSessions).toBe(1);
    expect(result.removedTasks).toBe(0);
    expect(removeSessionTemp(sandbox(base), 's-orphan')).toBe(false);
    expect(existsSync(freshOrphan)).toBe(true);
    expect(existsSync(unrelated)).toBe(true);
    expect(removeSessionTemp(sandbox(base), 't-fresh')).toBe(true);
    expect(removeSessionTemp(sandbox(base), 'probe-1')).toBe(false);
  });

  it('disposeAndRemoveSession still removes the directory when dispose throws', () => {
    const base = root();
    mkdirSync(join(base, 's-x'), { recursive: true });
    expect(
      disposeAndRemoveSession(
        {
          dispose: () => {
            throw new Error('already gone');
          },
        },
        sandbox(base),
        's-x',
      ),
    ).toBe(true);
  });

  it('cleans a Task whose cancel is already final without entering the member loop', async () => {
    const base = root();
    mkdirSync(join(base, 's-x'), { recursive: true });
    mkdirSync(join(base, 't-x'), { recursive: true });
    const disposed: string[] = [];
    const store = {
      controlTask: () => ({ status: 'cancelled' }) as never,
      listTaskSessions: () => [{ taskId: 't-x', sessionId: 's-x' }],
    } as unknown as Store;
    const runner = new InputRunner({
      store,
      registry: { dispose: (sessionId: string) => disposed.push(sessionId) } as never,
      factory: {} as never,
      resolveConfig: () => ({}) as never,
      sandbox: sandbox(base),
      interactions: {} as never,
    });
    await runner.controlTask({ taskId: 't-x', command: 'cancel' });
    expect(disposed).toEqual(['s-x']);
    expect(existsSync(join(base, 's-x'))).toBe(false);
    expect(existsSync(join(base, 't-x'))).toBe(false);
  });
});

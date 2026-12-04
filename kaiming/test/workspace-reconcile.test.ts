import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Store } from '../src/store/store.ts';
import { reconcileWorkspaces } from '../src/runtime/workspace-reconcile.ts';

const dirs: string[] = [];
const stores: Store[] = [];

afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    'git',
    ['-C', cwd, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim();
}

function repo(root: string): { project: string; base: string; tip: string; branch: string } {
  const project = join(root, 'project');
  mkdirSync(project);
  git(project, 'init', '--quiet');
  writeFileSync(join(project, 'base.txt'), 'base\n');
  git(project, 'add', '--all');
  git(project, 'commit', '--quiet', '-m', 'base');
  const base = git(project, 'rev-parse', 'HEAD');
  const branch = git(project, 'symbolic-ref', '--short', 'HEAD');
  writeFileSync(join(project, 'tip.txt'), 'tip\n');
  git(project, 'add', '--all');
  git(project, 'commit', '--quiet', '-m', 'tip');
  return { project, base, tip: git(project, 'rev-parse', 'HEAD'), branch };
}

function setup(root: string, project: string): Store {
  const store = new Store({ path: join(root, 'state.db'), serverEpoch: 1 });
  stores.push(store);
  store.createProject({ id: 'p-1', realPath: project });
  store.createSession({ id: 'c-1', projectId: 'p-1', roleId: 'chief', cwd: project });
  return store;
}

function task(store: Store, params: Record<string, unknown>): string {
  const created = store.createTask({
    id: 't-1',
    projectId: 'p-1',
    chiefSessionId: 'c-1',
    ownerEpoch: 1,
    type: 'write',
    requiresTest: false,
    goal: 'goal',
    scope: 'scope',
    acceptanceRefs: [],
    basisRefs: [],
    planRef: { storage: 'server', path: '/tmp/plan.md', sha256: 'x' },
    authorizationRefs: [],
    sourceInputId: 'i-1',
    ...params,
  } as Parameters<Store['createTask']>[0]);
  return created.id;
}

describe('workspace reconcile', () => {
  it('pauses an active Task whose worktree is gone', () => {
    const root = mkdtempSync(join(tmpdir(), 'kaiming-reconcile-'));
    dirs.push(root);
    const { project } = repo(root);
    const store = setup(root, project);
    const id = task(store, {
      workspaceState: 'active',
      workspacePath: join(root, 'missing'),
      worktreeRoot: join(root, 'missing'),
      branchName: 'kaiming/t-1',
      baseCommit: 'abc',
      baseBranch: 'main',
    });

    const result = reconcileWorkspaces(store, { worktreeRoot: join(root, 'worktrees') });

    expect(result.activeMissing).toBe(1);
    expect(store.getTask(id)?.status).toBe('paused');
    expect(store.getTask(id)?.blockReason).toContain('missing');
  });

  it('uses a retained worktree for a non-terminal branch_kept Task', () => {
    const root = mkdtempSync(join(tmpdir(), 'kaiming-reconcile-branch-'));
    dirs.push(root);
    const { project, base, tip, branch } = repo(root);
    const store = setup(root, project);
    const path = join(root, 'worktree');
    mkdirSync(path);
    const id = task(store, {
      workspaceState: 'active',
      workspacePath: path,
      worktreeRoot: path,
      branchName: 'kaiming/t-1',
      baseCommit: base,
      baseBranch: branch,
    });
    store.beginLanding(id, tip);
    store.markLandingBranchKept(id, 'reviewed branch moved');

    const kept = store.getTask(id);
    if (kept === undefined) throw new Error('Task missing');
    expect(kept.workspaceState).toBe('branch_kept');
    expect(store.resolveTaskCwd(kept)).toBe(path);
  });

  it('recovers a landing whose commit is already on the base branch without completing it', () => {
    const root = mkdtempSync(join(tmpdir(), 'kaiming-reconcile-landing-'));
    dirs.push(root);
    const { project, base, tip, branch } = repo(root);
    const store = setup(root, project);
    const id = task(store, {
      workspaceState: 'active',
      workspacePath: join(root, 'worktree'),
      worktreeRoot: join(root, 'worktree'),
      branchName: 'kaiming/t-1',
      baseCommit: base,
      baseBranch: branch,
    });
    store.beginLanding(id, tip);

    const result = reconcileWorkspaces(store, { worktreeRoot: join(root, 'worktrees') });

    expect(result.landingsMerged).toBe(1);
    expect(store.getTask(id)?.workspaceState).toBe('merged');
    expect(store.getTask(id)?.status).toBe('paused');
    expect(store.getTask(id)?.blockReason).toContain('task(op=end)');
  });

  it('removes only empty orphan directories', () => {
    const root = mkdtempSync(join(tmpdir(), 'kaiming-reconcile-orphan-'));
    dirs.push(root);
    const { project } = repo(root);
    const store = setup(root, project);
    const worktrees = join(root, 'worktrees');
    mkdirSync(join(worktrees, 'p-1', 'empty'), { recursive: true });
    mkdirSync(join(worktrees, 'p-1', 'occupied'), { recursive: true });
    writeFileSync(join(worktrees, 'p-1', 'occupied', 'keep.txt'), 'keep\n');

    const result = reconcileWorkspaces(store, { worktreeRoot: worktrees });

    expect(result.orphanDirectories).toBe(1);
    expect(existsSync(join(worktrees, 'p-1', 'empty'))).toBe(false);
    expect(existsSync(join(worktrees, 'p-1', 'occupied', 'keep.txt'))).toBe(true);
  });
});

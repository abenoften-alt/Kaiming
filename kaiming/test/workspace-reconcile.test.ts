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

  it('does not resurrect a cancelled landing; terminal reconcile removes it', () => {
    const root = mkdtempSync(join(tmpdir(), 'kaiming-reconcile-terminal-landing-'));
    dirs.push(root);
    const { project, base, tip, branch } = repo(root);
    const store = setup(root, project);
    const id = task(store, {
      workspaceState: 'active',
      workspacePath: join(root, 'gone-worktree'),
      worktreeRoot: join(root, 'gone-worktree'),
      branchName: 'kaiming/t-gone',
      baseCommit: base,
      baseBranch: branch,
    });
    store.beginLanding(id, tip);
    const landing = store.getTask(id);
    if (landing === undefined) throw new Error('Task missing');
    store.controlTask({ taskId: id, expectedRevision: landing.revision, command: 'cancel' });

    const result = reconcileWorkspaces(store, { worktreeRoot: join(root, 'worktrees') });
    const after = store.getTask(id);

    expect(result.landingsMerged).toBe(0);
    expect(result.landingsBranchKept).toBe(0);
    expect(result.terminalWorkspacesRemoved).toBe(1);
    expect(after?.status).toBe('cancelled');
    expect(after?.workspaceState).toBe('removed');
  });

  it('removes a terminal Task with a stale worktree registration and deleted directory', () => {
    const root = mkdtempSync(join(tmpdir(), 'kaiming-reconcile-stale-registration-'));
    dirs.push(root);
    const { project, base, branch } = repo(root);
    const stale = join(root, 'stale-worktree');
    git(project, 'worktree', 'add', '--detach', stale);
    rmSync(stale, { recursive: true, force: true });
    const store = setup(root, project);
    const id = task(store, {
      workspaceState: 'active',
      workspacePath: stale,
      worktreeRoot: stale,
      branchName: 'kaiming/t-stale',
      baseCommit: base,
      baseBranch: branch,
    });
    const before = store.getTask(id);
    if (before === undefined) throw new Error('Task missing');
    store.controlTask({ taskId: id, expectedRevision: before.revision, command: 'cancel' });

    const result = reconcileWorkspaces(store, { worktreeRoot: join(root, 'worktrees') });

    expect(result.terminalWorkspacesRemoved).toBe(1);
    expect(store.getTask(id)?.workspaceState).toBe('removed');
  });



  it('recovers a completed retained branch whose non-zero tip is already on the base', () => {
    const root = mkdtempSync(join(tmpdir(), 'kaiming-reconcile-positive-'));
    dirs.push(root);
    const { project, base, tip, branch } = repo(root);
    const kept = 'kaiming/t-kept';
    git(project, 'branch', kept, tip);
    const store = setup(root, project);
    const id = task(store, {
      workspaceState: 'branch_kept',
      workspacePath: null,
      worktreeRoot: null,
      branchName: kept,
      baseCommit: base,
      baseBranch: branch,
      type: 'read',
      workKind: 'investigate',
      requiresTest: false,
      initialPhase: 'analyze',
    });
    store.createTaskSessions({
      taskId: id,
      members: [{
        sessionId: 's-investigator',
        taskId: id,
        roleId: 'investigator',
        phase: 'analyze',
        label: 'investigate',
        instructions: 'inspect',
        refs: [],
        dependencies: [],
        expectedKind: 'investigation',
        writeScope: [],
        inputId: 'i-investigation',
        inputPayload: { content: [{ type: 'text', text: 'inspect' }] },
      }],
    });
    const claimed = store.claimNextInput('s-investigator');
    if (claimed.kind === 'claimed') {
      store.finishInput({
        inputId: claimed.input.inputId,
        expectedRevision: claimed.input.revision,
        status: 'completed',
      });
    }
    store.recordResult({
      resultId: 'r-investigation',
      taskId: id,
      sessionId: 's-investigator',
      inputId: 'i-investigation',
      roleId: 'investigator',
      kind: 'investigation',
      summary: 'done',
      bodyRef: { storage: 'server', path: '/tmp/report.md', sha256: 'x' },
      basisRefs: [],
      checks: [],
    });
    const ended = store.endTask({
      taskId: id,
      completionResultId: 'r-investigation',
      workspaceState: 'branch_kept',
    });
    if (!ended.ok) throw new Error(`Task did not complete: ${ended.gaps.join('; ')}`);

    const result = reconcileWorkspaces(store, { worktreeRoot: join(root, 'worktrees') });

    expect(result.branchMergesRecovered).toBe(1);
    expect(store.getTask(id)?.workspaceState).toBe('merged');
  });

  it('does not recover a cancelled zero-commit branch as merged', () => {
    const root = mkdtempSync(join(tmpdir(), 'kaiming-reconcile-cancelled-'));
    dirs.push(root);
    const { project, base, branch } = repo(root);
    const zeroBranch = 'kaiming/t-zero';
    git(project, 'branch', zeroBranch, base);
    const store = setup(root, project);
    const id = task(store, {
      workspaceState: 'branch_kept',
      workspacePath: null,
      worktreeRoot: null,
      branchName: zeroBranch,
      baseCommit: base,
      baseBranch: branch,
    });
    const created = store.getTask(id);
    if (created === undefined) throw new Error('Task missing');
    store.controlTask({ taskId: id, expectedRevision: created.revision, command: 'cancel' });

    const result = reconcileWorkspaces(store, { worktreeRoot: join(root, 'worktrees') });

    expect(result.branchMergesRecovered).toBe(0);
    expect(store.getTask(id)?.workspaceState).toBe('branch_kept');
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

  it('repairs a cancelled Task whose worktree and branch are both gone', () => {
    const root = mkdtempSync(join(tmpdir(), 'kaiming-reconcile-terminal-'));
    dirs.push(root);
    const { project, branch, base } = repo(root);
    const store = setup(root, project);
    const id = task(store, {
      workspaceState: 'active',
      workspacePath: join(root, 'missing-worktree'),
      worktreeRoot: join(root, 'missing-worktree'),
      branchName: 'kaiming/t-missing',
      baseCommit: base,
      baseBranch: branch,
    });
    const before = store.getTask(id);
    if (before === undefined) throw new Error('Task missing');
    store.controlTask({ taskId: id, expectedRevision: before.revision, command: 'cancel' });

    const result = reconcileWorkspaces(store, { worktreeRoot: join(root, 'worktrees') });

    expect(result.terminalWorkspacesRemoved).toBe(1);
    expect(store.getTask(id)?.workspaceState).toBe('removed');
    expect(store.getTask(id)?.branchName).toBeNull();
    expect(store.getTask(id)?.workspacePath).toContain('missing-worktree');
  });

  it('clears a missing branch from a terminal branch_kept Task without claiming it merged', () => {
    const root = mkdtempSync(join(tmpdir(), 'kaiming-reconcile-terminal-kept-'));
    dirs.push(root);
    const { project, branch, base } = repo(root);
    const store = setup(root, project);
    const id = task(store, {
      workspaceState: 'branch_kept',
      workspacePath: null,
      worktreeRoot: null,
      branchName: 'kaiming/t-deleted',
      baseCommit: base,
      baseBranch: branch,
    });
    const before = store.getTask(id);
    if (before === undefined) throw new Error('Task missing');
    store.controlTask({ taskId: id, expectedRevision: before.revision, command: 'cancel' });
    store.markWorkspaceCleanupPending(id, 'stale pre-reconcile reason');

    const result = reconcileWorkspaces(store, { worktreeRoot: join(root, 'worktrees') });

    expect(result.terminalWorkspacesRemoved).toBe(1);
    expect(store.getTask(id)?.workspaceState).toBe('removed');
    expect(store.getTask(id)?.branchName).toBeNull();
    expect(store.getTask(id)?.blockReason).toBeNull();
  });

  it('keeps an existing terminal worktree when only its branch record is missing', () => {
    const root = mkdtempSync(join(tmpdir(), 'kaiming-reconcile-kept-worktree-'));
    dirs.push(root);
    const { project, branch, base } = repo(root);
    const store = setup(root, project);
    const path = join(root, 'retained-worktree');
    mkdirSync(path);
    const id = task(store, {
      workspaceState: 'branch_kept',
      workspacePath: path,
      worktreeRoot: path,
      branchName: 'kaiming/t-deleted-but-dir-exists',
      baseCommit: base,
      baseBranch: branch,
    });
    const before = store.getTask(id);
    if (before === undefined) throw new Error('Task missing');
    store.controlTask({ taskId: id, expectedRevision: before.revision, command: 'cancel' });

    const result = reconcileWorkspaces(store, { worktreeRoot: join(root, 'worktrees') });

    expect(result.terminalBranchesCleared).toBe(1);
    expect(store.getTask(id)?.workspaceState).toBe('branch_kept');
    expect(store.getTask(id)?.branchName).toBeNull();
    expect(existsSync(path)).toBe(true);
  });
});

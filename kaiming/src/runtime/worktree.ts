/**
 * P3-2 Task-level Git worktrees. The host owns the filesystem/Git operations; tools work in the
 * returned workspace directory. Nothing here trusts a model-supplied path.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmdirSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  executeSandboxedSync,
  sandboxPolicyFor,
  type SandboxRuntime,
} from './os-sandbox.ts';

export class WorktreeError extends Error {
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'WorktreeError';
    this.code = code;
    this.details = details;
  }
}

export interface WorktreeLayout {
  readonly projectRoot: string;
  readonly repoRoot: string;
  readonly relativeProjectPath: string;
  readonly worktreeRoot: string;
  readonly workspacePath: string;
  readonly branchName: string;
  readonly baseBranch: string;
  readonly baseCommit: string;
}

export interface CreateWorktreeParams {
  readonly projectRoot: string;
  readonly projectId: string;
  readonly taskId: string;
  readonly root?: string;
  /** Host data/credential directories a worktree must never be placed inside. */
  readonly privateDirs?: readonly string[];
}

const SAFE_ID = /^[A-Za-z0-9._-]+$/;

export function defaultWorktreeRoot(value = process.env['KAIMING_WORKTREE_ROOT']): string {
  const candidate = value ?? join(homedir(), '.kaiming-worktrees');
  if (!isAbsolute(candidate)) {
    throw new WorktreeError('INVALID_ARGUMENT', 'the worktree root must be absolute', { root: candidate });
  }
  return resolve(candidate);
}

function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 15_000,
  }).trim();
}

function gitTry(cwd: string, args: readonly string[]): string | undefined {
  try {
    return git(cwd, args);
  } catch {
    return undefined;
  }
}

/** Host-owned mutations never execute project hooks. */
function gitNoHooks(cwd: string, args: readonly string[]): string {
  const hooks = mkdtempSync(join(tmpdir(), 'kaiming-nohooks-'));
  try {
    return execFileSync('git', ['-C', cwd, '-c', `core.hooksPath=${hooks}`, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 30_000,
    }).trim();
  } finally {
    rmSync(hooks, { recursive: true, force: true });
  }
}

export function repoRootOf(projectRoot: string): string {
  return canonical(git(projectRoot, ['rev-parse', '--show-toplevel']));
}

/** Serialise host-side Git mutations per repository (single process, cheap and explicit). */
const activeRepoLocks = new Set<string>();
export function withRepoLock<T>(repoRoot: string, action: () => T): T {
  const key = canonical(repoRoot);
  if (activeRepoLocks.has(key)) {
    throw new WorktreeError('WORKSPACE_BUSY', 'another landing or worktree operation is running', {
      repoRoot: key,
    });
  }
  activeRepoLocks.add(key);
  try {
    return action();
  } finally {
    activeRepoLocks.delete(key);
  }
}

export function branchTip(projectRoot: string, branchName: string): string | undefined {
  return gitTry(projectRoot, ['rev-parse', '--verify', `refs/heads/${branchName}^{commit}`]);
}

export function branchExists(projectRoot: string, branchName: string): boolean {
  return branchTip(projectRoot, branchName) !== undefined;
}

/** Delete a branch after verifying it is merged into the known base (HEAD-relative -d is not enough). */
export function removeBranch(
  projectRoot: string,
  branchName: string,
  options: { readonly force?: boolean; readonly mergedInto?: string } = {},
): boolean {
  if (!branchExists(projectRoot, branchName)) return false;
  if (options.mergedInto !== undefined) {
    if (!isAncestor(projectRoot, branchName, options.mergedInto)) return false;
    // -D forces past HEAD's ancestry check; it still refuses a branch checked out in a worktree.
    gitNoHooks(projectRoot, ['branch', '-D', branchName]);
    return true;
  }
  gitNoHooks(projectRoot, ['branch', options.force === true ? '-D' : '-d', branchName]);
  return true;
}
export function isAncestor(projectRoot: string, commit: string, branchName: string): boolean {
  try {
    git(projectRoot, ['merge-base', '--is-ancestor', commit, branchName]);
    return true;
  } catch {
    return false;
  }
}

export function pruneWorktrees(projectRoot: string): void {
  gitTry(projectRoot, ['worktree', 'prune']);
}

/** True when the path is a registered worktree of this repository. */
export function worktreeRegistered(projectRoot: string, worktreeRoot: string): boolean {
  const target = canonical(worktreeRoot);
  const listing = gitTry(projectRoot, ['worktree', 'list', '--porcelain']);
  if (listing === undefined) return false;
  return listing.split('\n').some((line) => line.startsWith('worktree ') && canonical(line.slice(9)) === target);
}

export function worktreeHead(worktreeRoot: string): string | undefined {
  return gitTry(worktreeRoot, ['rev-parse', 'HEAD']);
}

export function worktreeBranch(worktreeRoot: string): string | undefined {
  return gitTry(worktreeRoot, ['symbolic-ref', '--short', 'HEAD']);
}

export function worktreeDirty(worktreeRoot: string): boolean {
  return gitTry(worktreeRoot, ['status', '--porcelain']) !== '';
}

/**
 * Preflight for a launch that may create a second write Task: the project must have a resolvable
 * Git repository and HEAD, and be on a named branch. It does not create or modify anything.
 */
export function assertWorktreeBase(projectRoot: string): void {
  try {
    git(projectRoot, ['rev-parse', '--show-toplevel']);
    git(projectRoot, ['rev-parse', 'HEAD']);
    git(projectRoot, ['symbolic-ref', '--short', 'HEAD']);
  } catch (error) {
    throw new WorktreeError('WORKSPACE_UNSUPPORTED', 'the project is not a usable Git repository for a worktree', {
      projectRoot,
      detail: error instanceof Error ? error.message : String(error),
    });
  }
}

function canonical(path: string): string {
  let current = resolve(path);
  const suffix: string[] = [];
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) break;
    suffix.unshift(current.slice(parent.length + 1));
    current = parent;
  }
  try {
    return join(realpathSync(current), ...suffix);
  } catch {
    return resolve(path);
  }
}
function within(path: string, root: string): boolean {
  const base = root.endsWith(sep) ? root : `${root}${sep}`;
  return path === root || path.startsWith(base);
}

function safeSegment(value: string, label: string): string {
  if (!SAFE_ID.test(value) || value === '.' || value === '..') {
    throw new WorktreeError('INVALID_ARGUMENT', `${label} is not a safe path segment`, { [label]: value });
  }
  return value;
}

/** Validate a target before any git/filesystem mutation. */
export function validateWorktreeTarget(params: {
  readonly target: string;
  readonly projectRoot: string;
  readonly repoRoot: string;
  readonly privateDirs?: readonly string[];
}): string {
  const target = canonical(params.target);
  const project = canonical(params.projectRoot);
  const repo = canonical(params.repoRoot);
  const denied = [
    project,
    join(repo, '.git'),
    ...(params.privateDirs ?? []).map(canonical),
  ];
  for (const path of denied) {
    if (within(target, path)) {
      throw new WorktreeError('WORKSPACE_UNSUPPORTED', 'the worktree target is inside a protected path', {
        target,
        protectedPath: path,
      });
    }
  }
  return target;
}

export function createWorktree(params: CreateWorktreeParams): WorktreeLayout {
  const projectRoot = canonical(params.projectRoot);
  if (!existsSync(projectRoot) || !statSync(projectRoot).isDirectory()) {
    throw new WorktreeError('WORKSPACE_UNSUPPORTED', 'the project directory is not available', { projectRoot });
  }
  let repoRoot: string;
  let baseCommit: string;
  let baseBranch = '';
  try {
    repoRoot = canonical(git(projectRoot, ['rev-parse', '--show-toplevel']));
    baseCommit = git(projectRoot, ['rev-parse', 'HEAD']);
    baseBranch = git(projectRoot, ['symbolic-ref', '--short', 'HEAD']);
  } catch (error) {
    throw new WorktreeError('WORKSPACE_UNSUPPORTED', 'the project is not a Git repository with a commit', {
      detail: error instanceof Error ? error.message : String(error),
    });
  }
  const suppliedRoot = params.root ?? defaultWorktreeRoot();
  if (!isAbsolute(suppliedRoot)) {
    throw new WorktreeError('INVALID_ARGUMENT', 'the worktree root must be absolute', { root: suppliedRoot });
  }
  const root = resolve(suppliedRoot);
  const projectId = safeSegment(params.projectId, 'projectId');
  const taskId = safeSegment(params.taskId, 'taskId');
  const target = validateWorktreeTarget({
    target: join(root, projectId, taskId),
    projectRoot,
    repoRoot,
    ...(params.privateDirs !== undefined ? { privateDirs: params.privateDirs } : {}),
  });
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
  if (existsSync(target)) {
    throw new WorktreeError('WORKSPACE_UNSUPPORTED', 'the worktree target already exists', { target });
  }
  const branchName = `kaiming/${taskId}`;
  try {
    gitNoHooks(projectRoot, ['worktree', 'add', '-b', branchName, target, baseCommit]);
  } catch (error) {
    throw new WorktreeError('WORKSPACE_UNSUPPORTED', 'the worktree could not be created', {
      target,
      detail: error instanceof Error ? error.message : String(error),
    });
  }
  const rel = relative(repoRoot, projectRoot);
  const relativeProjectPath = rel === '' ? '.' : rel;
  const workspacePath = relativeProjectPath === '.' ? target : join(target, relativeProjectPath);
  return {
    projectRoot,
    repoRoot,
    relativeProjectPath,
    worktreeRoot: target,
    workspacePath,
    branchName,
    baseBranch,
    baseCommit,
  };
}

export function removeWorktree(params: {
  readonly projectRoot: string;
  readonly worktreeRoot: string;
  readonly branchName: string;
  readonly deleteBranch?: boolean;
  readonly force?: boolean;
  /** The branch the caller verified as merged; deletion is forced with `git branch -D` after ancestry proof. */
  readonly mergedInto?: string;
}): void {
  const projectRoot = canonical(params.projectRoot);
  const target = canonical(params.worktreeRoot);
  if (
    params.deleteBranch === true &&
    params.mergedInto !== undefined &&
    branchExists(projectRoot, params.branchName) &&
    !isAncestor(projectRoot, params.branchName, params.mergedInto)
  ) {
    throw new WorktreeError('WORKSPACE_REMOVE_FAILED', 'the branch is not merged into the base branch', {
      branch: params.branchName,
      baseBranch: params.mergedInto,
    });
  }
  if (existsSync(target) || worktreeRegistered(projectRoot, target)) {
    try {
      gitNoHooks(projectRoot, [
        'worktree',
        'remove',
        ...(params.force === true ? ['--force'] : []),
        target,
      ]);
    } catch (error) {
      throw new WorktreeError('WORKSPACE_REMOVE_FAILED', 'the worktree could not be removed', {
        target,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
  gitTry(projectRoot, ['worktree', 'prune']);
  try {
    rmdirSync(dirname(target));
  } catch {
    // The project directory may still hold sibling worktrees.
  }
  if (params.deleteBranch === true && branchExists(projectRoot, params.branchName)) {
    try {
      if (
        params.mergedInto !== undefined &&
        !isAncestor(projectRoot, params.branchName, params.mergedInto)
      ) {
        throw new WorktreeError('WORKSPACE_REMOVE_FAILED', 'the branch is not merged into the base branch', {
          branch: params.branchName,
          baseBranch: params.mergedInto,
        });
      }
      removeBranch(projectRoot, params.branchName, {
        force: params.force === true,
        ...(params.mergedInto !== undefined ? { mergedInto: params.mergedInto } : {}),
      });
    } catch (error) {
      if (error instanceof WorktreeError) throw error;
      throw new WorktreeError('WORKSPACE_REMOVE_FAILED', 'the worktree branch could not be removed', {
        branch: params.branchName,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

export type LandingOutcome = { readonly outcome: 'merged' | 'branch_kept'; readonly detail: string };

/**
 * Honest landing check. ff-only is the only automatic merge: the reviewed tree is byte-identical
 * to the main tree. A moved or dirty main checkout keeps the branch for the user; never rebase.
 */
export function landWorktree(params: {
  readonly projectRoot: string;
  readonly worktreeRoot: string;
  readonly branchName: string;
  readonly baseBranch: string;
  readonly baseCommit: string;
  /** The exact branch tip recorded before landing; a moved branch keeps the worktree. */
  readonly expectedCommit?: string;
}): LandingOutcome {
  const projectRoot = canonical(params.projectRoot);
  try {
    if (!existsSync(params.worktreeRoot) || !worktreeRegistered(projectRoot, params.worktreeRoot)) {
      return { outcome: 'branch_kept', detail: 'the worktree is missing or not registered' };
    }
    const actualBranch = worktreeBranch(params.worktreeRoot);
    if (actualBranch !== params.branchName) {
      return {
        outcome: 'branch_kept',
        detail: `the worktree is on ${actualBranch ?? 'a detached HEAD'}, not ${params.branchName}`,
      };
    }
    const tip = branchTip(projectRoot, params.branchName);
    if (tip === undefined) {
      return { outcome: 'branch_kept', detail: 'the reviewed branch no longer exists' };
    }
    if (params.expectedCommit !== undefined && tip !== params.expectedCommit) {
      return { outcome: 'branch_kept', detail: 'the reviewed branch moved after landing began' };
    }
    if (worktreeHead(params.worktreeRoot) !== tip) {
      return { outcome: 'branch_kept', detail: 'the worktree HEAD is not the reviewed branch tip' };
    }
    if (worktreeDirty(params.worktreeRoot)) {
      return { outcome: 'branch_kept', detail: 'the worktree has uncommitted changes' };
    }
    const head = gitTry(projectRoot, ['rev-parse', 'HEAD']);
    const dirty = gitTry(projectRoot, ['status', '--porcelain']);
    const currentBranch = gitTry(projectRoot, ['symbolic-ref', '--short', 'HEAD']);
    if (currentBranch === undefined) {
      return { outcome: 'branch_kept', detail: 'the main checkout is detached' };
    }
    if (currentBranch !== params.baseBranch) {
      return { outcome: 'branch_kept', detail: 'the main checkout switched branches' };
    }
    if (head !== params.baseCommit) {
      return { outcome: 'branch_kept', detail: 'main moved after the worktree was created' };
    }
    if (dirty !== '') {
      return { outcome: 'branch_kept', detail: 'the main checkout has uncommitted changes' };
    }
    try {
      gitNoHooks(projectRoot, ['merge', '--ff-only', params.branchName]);
    } catch (error) {
      return {
        outcome: 'branch_kept',
        detail: `the reviewed branch could not fast-forward main: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    if (gitTry(projectRoot, ['rev-parse', 'HEAD']) !== tip) {
      return { outcome: 'branch_kept', detail: 'main did not reach the reviewed branch tip' };
    }
    return { outcome: 'merged', detail: 'main fast-forwarded to the reviewed branch' };
  } catch (error) {
    return {
      outcome: 'branch_kept',
      detail: `the landing check failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/** Read a committed project file from a retained branch; used by the branch_kept fallback. */
export function gitShowFile(params: {
  readonly projectRoot: string;
  readonly branchName: string;
  readonly repoRelativePath: string;
}): string | undefined {
  try {
    return execFileSync(
      'git',
      ['-C', canonical(params.projectRoot), 'show', `${params.branchName}:${params.repoRelativePath}`],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000 },
    );
  } catch {
    return undefined;
  }
}

/** Optional project hook, always inside the OS sandbox with only the main checkout path exposed. */
export function runWorktreeSetup(params: {
  readonly layout: WorktreeLayout;
  readonly taskId: string;
  readonly mainWorktree: string;
  readonly sandbox?: SandboxRuntime;
}): void {
  const script = join(params.layout.workspacePath, '.dev', 'worktree-setup.sh');
  if (!existsSync(script)) return;
  if (params.sandbox === undefined || !params.sandbox.status.active) {
    throw new WorktreeError('WORKSPACE_UNSUPPORTED', 'worktree setup requires an active OS sandbox', {
      script,
    });
  }
  const basePolicy = sandboxPolicyFor('developer', params.layout.workspacePath, params.sandbox, params.taskId);
  const policy = {
    ...basePolicy,
    envAllowlist: [...new Set([...(basePolicy.envAllowlist ?? []), 'KAIMING_MAIN_WORKTREE'])],
  };
  const quoted = `'${script.replace(/'/g, `'\\''`)}'`;
  const result = executeSandboxedSync({
    policy,
    command: `bash ${quoted}`,
    cwd: params.layout.workspacePath,
    env: { ...process.env, KAIMING_MAIN_WORKTREE: params.mainWorktree },
    timeoutSeconds: 600,
  });
  if (result.exitCode !== 0) {
    throw new WorktreeError('WORKSPACE_UNSUPPORTED', 'the worktree setup script failed', {
      script,
      exitCode: result.exitCode,
      stderr: result.stderr.slice(0, 4000),
    });
  }
}

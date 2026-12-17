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
import { parseBacklog, type BacklogIssue } from './backlog-store.ts';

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


export interface MergePreview {
  readonly branchName: string;
  readonly baseBranch: string;
  readonly baseCommit: string;
  readonly branchTip: string;
  readonly mainHead: string;
  readonly mainBranch: string | null;
  readonly mainDetached: boolean;
  readonly mainTrackedClean: boolean;
  readonly mainAheadCount: number;
  readonly branchAheadCount: number;
  readonly emptyBranch: boolean;
  readonly alreadyMerged: boolean;
  readonly canCleanMerge: boolean;
  readonly conflictFiles: readonly string[];
  readonly bothModifiedFiles: readonly string[];
  readonly worktreeDirty: boolean | null;
  readonly backlogIssues: readonly { readonly line: number; readonly excerpt: string; readonly reason: string; readonly id?: string }[];
}

export interface MergeWorktreeOutcome {
  readonly outcome: 'merged' | 'already_merged';
  readonly head: string;
  readonly branchTip: string;
}

function objectsDirOf(projectRoot: string): string {
  const raw = git(projectRoot, ['rev-parse', '--git-path', 'objects']);
  return isAbsolute(raw) ? raw : resolve(projectRoot, raw);
}

function namesBetween(projectRoot: string, from: string, to: string): string[] {
  const value = gitTry(projectRoot, ['diff', '--name-only', `${from}..${to}`]);
  return value === undefined || value === '' ? [] : value.split('\n').filter((path) => path !== '');
}

function countBetween(projectRoot: string, from: string, to: string): number {
  const value = gitTry(projectRoot, ['rev-list', '--count', `${from}..${to}`]);
  return value === undefined || !/^\d+$/.test(value) ? 0 : Number(value);
}

function trackedStatus(projectRoot: string): string | undefined {
  return gitTry(projectRoot, ['status', '--porcelain', '--untracked-files=no']);
}

function fileAt(projectRoot: string, revision: string, path: string, env: NodeJS.ProcessEnv): string | undefined {
  try {
    return execFileSync('git', ['-C', projectRoot, 'show', `${revision}:${path}`], {
      encoding: 'utf8',
      env,
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 15_000,
    });
  } catch {
    return undefined;
  }
}

function issueKey(issue: { readonly id?: string; readonly reason: string }): string {
  return `${issue.id ?? ''}|${issue.reason}`;
}

/**
 * Read-only merge preview. It never writes the repository: merge-tree writes objects into a
 * throwaway directory, and every read uses fixed git arguments. A clean result still needs a
 * clean tracked main checkout before it can be merged.
 */
export function mergePreview(params: {
  readonly projectRoot: string;
  readonly branchName: string;
  readonly baseBranch: string;
  readonly baseCommit: string;
  readonly workspaceRelPath?: string | null;
  readonly worktreeRoot?: string | null;
}): MergePreview {
  const projectRoot = canonical(params.projectRoot);
  const tip = branchTip(projectRoot, params.branchName);
  if (tip === undefined) {
    throw new WorktreeError('NOT_FOUND', 'the branch no longer exists', { branch: params.branchName });
  }
  const mainHead = git(projectRoot, ['rev-parse', 'HEAD']);
  const mainBranch = gitTry(projectRoot, ['symbolic-ref', '--short', 'HEAD']) ?? null;
  const status = trackedStatus(projectRoot);
  const objects = objectsDirOf(projectRoot);
  const temp = mkdtempSync(join(tmpdir(), 'kaiming-merge-tree-'));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_OBJECT_DIRECTORY: temp,
    GIT_ALTERNATE_OBJECT_DIRECTORIES: objects,
  };
  try {
    let stdout = '';
    let statusCode = 0;
    try {
      stdout = execFileSync(
        'git',
        ['-C', projectRoot, 'merge-tree', '--write-tree', '--name-only', mainHead, tip],
        { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000 },
      ).trim();
    } catch (error) {
      const failure = error as { status?: number; stdout?: string | Buffer };
      statusCode = typeof failure.status === 'number' ? failure.status : 1;
      stdout = String(failure.stdout ?? '').trim();
      if (statusCode !== 1) {
        throw new WorktreeError('WORKSPACE_MERGE_FAILED', 'merge-tree could not inspect the branch', {
          detail: error instanceof Error ? error.message : String(error),
        });
      }
    }
    const lines = stdout.split('\n').map((line) => line.trim()).filter((line) => line !== '');
    const treeOid = lines.shift() ?? '';
    if (!/^[0-9a-f]{40}$/i.test(treeOid)) {
      throw new WorktreeError('WORKSPACE_MERGE_FAILED', 'merge-tree did not return a tree id', {
        output: stdout.slice(0, 200),
      });
    }
    // `--name-only` prints conflicted paths, plus human messages on some Git versions.
    const conflictFiles =
      statusCode === 1
        ? lines.filter(
            (line) =>
              !/^(Auto-merging|CONFLICT|error:|warning:|Merge conflict)/i.test(line) &&
              !/^[0-9a-f]{40}$/i.test(line),
          )
        : [];
    const mainNames = namesBetween(projectRoot, params.baseCommit, mainHead);
    const branchSet = new Set(namesBetween(projectRoot, params.baseCommit, tip));
    const bothModifiedFiles = mainNames.filter((path) => branchSet.has(path));
    const relative = params.workspaceRelPath ?? '.';
    const backlogPath = relative === '.' || relative === ''
      ? '.dev/backlog.md'
      : `${relative.replace(/\\/g, '/')}/.dev/backlog.md`;
    const baseBacklog = fileAt(projectRoot, params.baseBranch, backlogPath, env);
    const mergedBacklog = fileAt(projectRoot, treeOid, backlogPath, env);
    const baseIssues = baseBacklog === undefined ? [] : parseBacklog(baseBacklog, '').issues;
    const mergedIssues = mergedBacklog === undefined ? [] : parseBacklog(mergedBacklog, '').issues;
    const baseCounts = new Map<string, number>();
    for (const issue of baseIssues) {
      const key = issueKey(issue);
      baseCounts.set(key, (baseCounts.get(key) ?? 0) + 1);
    }
    const remaining = new Map<string, number>();
    for (const issue of mergedIssues) {
      const key = issueKey(issue);
      remaining.set(key, (remaining.get(key) ?? 0) + 1);
    }
    for (const [key, count] of baseCounts) {
      remaining.set(key, (remaining.get(key) ?? 0) - count);
    }
    const backlogIssues: BacklogIssue[] = [];
    for (const issue of mergedIssues) {
      const key = issueKey(issue);
      const left = remaining.get(key) ?? 0;
      if (left <= 0) continue;
      remaining.set(key, left - 1);
      backlogIssues.push(issue);
    }
    const dirty =
      params.worktreeRoot !== undefined &&
      params.worktreeRoot !== null &&
      existsSync(params.worktreeRoot)
        ? trackedStatus(params.worktreeRoot) !== ''
        : null;
    return {
      branchName: params.branchName,
      baseBranch: params.baseBranch,
      baseCommit: params.baseCommit,
      branchTip: tip,
      mainHead,
      mainBranch,
      mainDetached: mainBranch === null,
      mainTrackedClean: status === '',
      mainAheadCount: countBetween(projectRoot, params.baseCommit, mainHead),
      branchAheadCount: countBetween(projectRoot, params.baseCommit, tip),
      emptyBranch: tip === params.baseCommit,
      alreadyMerged: tip !== params.baseCommit && isAncestor(projectRoot, tip, params.baseBranch),
      canCleanMerge: statusCode === 0 && tip !== params.baseCommit && backlogIssues.length === 0,
      conflictFiles,
      bothModifiedFiles,
      worktreeDirty: dirty,
      backlogIssues,
    };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

/**
 * Host-owned `merge --no-ff`. It preserves every original commit id, never rebases, and aborts on
 * conflict instead of leaving the main checkout half-merged. Untracked files are allowed unless
 * the merge itself would overwrite them; Git then refuses and the abort path runs.
 */
export function mergeWorktree(params: {
  readonly projectRoot: string;
  readonly branchName: string;
  readonly baseBranch: string;
  readonly baseCommit: string;
  readonly expectedTip: string;
  /** The main HEAD the preview was built from; a moved main invalidates the preview. */
  readonly expectedMainHead?: string;
  readonly worktreeRoot?: string | null;
  readonly message?: string;
  /** Fast-forward only the reviewed branch when main has not moved from baseCommit. */
  readonly ffOnly?: boolean;
}): MergeWorktreeOutcome {
  const projectRoot = canonical(params.projectRoot);
  const tip = branchTip(projectRoot, params.branchName);
  if (tip === undefined) {
    throw new WorktreeError('NOT_FOUND', 'the branch no longer exists', { branch: params.branchName });
  }
  if (tip !== params.expectedTip) {
    throw new WorktreeError('WORKSPACE_BUSY', 'the branch moved after the merge preview', {
      expectedTip: params.expectedTip,
      actualTip: tip,
    });
  }
  const mainBranch = gitTry(projectRoot, ['symbolic-ref', '--short', 'HEAD']);
  if (mainBranch === undefined) {
    throw new WorktreeError('WORKSPACE_BUSY', 'the main checkout is detached');
  }
  if (mainBranch !== params.baseBranch) {
    throw new WorktreeError('WORKSPACE_BUSY', 'the main checkout is not on the base branch', {
      baseBranch: params.baseBranch,
      actual: mainBranch,
    });
  }
  const mainHead = git(projectRoot, ['rev-parse', 'HEAD']);
  if (params.expectedMainHead !== undefined && mainHead !== params.expectedMainHead) {
    throw new WorktreeError('WORKSPACE_BUSY', 'main moved after the merge preview', {
      expectedMainHead: params.expectedMainHead,
      actualMainHead: mainHead,
    });
  }
  if (tip === params.baseCommit) {
    throw new WorktreeError('WORKSPACE_BUSY', 'the branch has no commit beyond the base');
  }
  if (isAncestor(projectRoot, tip, params.baseBranch)) {
    return { outcome: 'already_merged', head: mainHead, branchTip: tip };
  }
  if (params.ffOnly === true && mainHead !== params.baseCommit) {
    throw new WorktreeError('WORKSPACE_BUSY', 'main moved after the branch was created; re-review the combined tree', {
      baseCommit: params.baseCommit,
      actualMainHead: mainHead,
    });
  }
  if (params.worktreeRoot !== undefined && params.worktreeRoot !== null) {
    const hasWorktree =
      existsSync(params.worktreeRoot) && worktreeRegistered(projectRoot, params.worktreeRoot);
    // A reclaimed directory is a branch-only merge: the branch tip is still the reviewed fact.
    // A present worktree must still be on the branch, at the tip, and tracked-clean.
    if (hasWorktree) {
      if (worktreeBranch(params.worktreeRoot) !== params.branchName) {
        throw new WorktreeError('WORKSPACE_BUSY', 'the reviewed worktree is not on the Task branch', {
          branch: params.branchName,
          actual: worktreeBranch(params.worktreeRoot) ?? null,
        });
      }
      if (worktreeHead(params.worktreeRoot) !== tip) {
        throw new WorktreeError('WORKSPACE_BUSY', 'the reviewed worktree HEAD is not the branch tip');
      }
      if (trackedStatus(params.worktreeRoot) !== '') {
        throw new WorktreeError('WORKSPACE_BUSY', 'the reviewed worktree has uncommitted changes');
      }
    }
  }
  if (trackedStatus(projectRoot) !== '') {
    throw new WorktreeError('WORKSPACE_BUSY', 'the main checkout has tracked uncommitted changes');
  }
  const message = params.message ?? `Merge ${params.branchName}`;
  try {
    gitNoHooks(projectRoot, [
      '-c',
      'commit.gpgsign=false',
      'merge',
      ...(params.ffOnly === true ? ['--ff-only'] : ['--no-ff', '--no-edit', '-m', message]),
      params.branchName,
    ]);
  } catch (error) {
    try {
      gitNoHooks(projectRoot, ['merge', '--abort']);
    } catch {
      // The merge may not have started; the original error is the useful one.
    }
    throw new WorktreeError('WORKSPACE_MERGE_FAILED', 'the branch could not be merged cleanly', {
      detail: error instanceof Error ? error.message : String(error),
    });
  }
  const head = git(projectRoot, ['rev-parse', 'HEAD']);
  if (params.ffOnly === true && head !== tip) {
    throw new WorktreeError('WORKSPACE_MERGE_FAILED', 'the fast-forward did not reach the reviewed branch tip', {
      branchTip: tip,
      head,
    });
  }
  if (!isAncestor(projectRoot, tip, head)) {
    throw new WorktreeError('WORKSPACE_MERGE_FAILED', 'the merge commit does not contain the branch tip', {
      branchTip: tip,
      head,
    });
  }
  return { outcome: 'merged', head, branchTip: tip };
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

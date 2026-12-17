/**
 * The Task tool: one entry point for the whole Task lifecycle.
 *
 * The host fixes identity: the session, its project, the input currently running and the work
 * directories all come from the caller's context, resolved *at execution time* (a Pi session is reused
 * across inputs, so a snapshot would attribute the work to the wrong input). The model passes what it
 * knows — goal, work, members — and never a version, digest or candidate id: one chief session owns
 * the Task and its tool calls are executed one at a time, so there is no second writer to guard
 * against.
 */

import { type ToolDefinition } from '@earendil-works/pi-coding-agent';
import {
  StoreError,
  OPEN_TASK_STATUSES,
  VERIFICATION_PROFILES,
  WORK_KINDS,
  isVerificationProfile,
  type ArtifactRef,
  type Store,
  type TaskPhase,
  type TaskRow,
  type VerificationProfile,
  type WorkKind,
} from '../store/store.ts';
import { commitPlan, digestOfText, planRefFor, planTarget } from '../runtime/plan-store.ts';
import { readArtifact } from '../runtime/artifact-reader.ts';
import {
  acceptanceChanged,
  acceptanceGap,
  declaredVerificationProfile,
  scopeCheckFor,
  scopeCheckText,
} from '../runtime/plan-contract.ts';
import { readBacklog } from '../runtime/backlog-store.ts';
import { resolveAuthorizationRefs } from '../runtime/authorization.ts';
import { dispatchOp, type DelegationHost } from './delegation-tools.ts';
import { asRecord, enrich, fail, messageOf, ok, readString, readStringArray, type ToolOutcome } from './tool-kit.ts';
import { dispatchRefusalFacts, guidanceFor } from './guidance.ts';
import { designCompletionGaps } from '../runtime/design-completion.ts';
import { knowledgeBudgetWarnings } from '../runtime/knowledge-budget.ts';
import { cleanupTerminalWorkspace } from '../runtime/workspace-cleanup.ts';
import { mergeRetainedBranch } from '../runtime/workspace-merge.ts';
import { titleOfPayload } from '../runtime/input-text.ts';
import {
  branchTip,
  isAncestor,
  landWorktree,
  removeWorktree,
  repoRootOf,
  withRepoLock,
  WorktreeError,
} from '../runtime/worktree.ts';
import { createTaskWithWorkspace } from './task-creation.ts';
import { deliveryCommitGaps, recordCommitGaps } from './completion-git.ts';
import type { SandboxRuntime } from '../runtime/os-sandbox.ts';


export interface TaskToolContext {
  readonly store: Store;
  readonly sessionId: string;
  readonly projectId: string;
  readonly cwd: string;
  readonly roleId: string;
  /** The input this session is running right now; resolved per tool call, not per session instance. */
  readonly inputId: string;
  /** Host work area for read Tasks (`work/<taskId>/plan.md`). */
  readonly serverWorkDir: string;
  /** Host-controlled worktree root; defaults to KAIMING_WORKTREE_ROOT or ~/.kaiming-worktrees. */
  readonly worktreeRoot?: string;
  /** Host data/credential paths a worktree must never be created inside. */
  readonly privateDirs?: readonly string[];
  readonly sandbox?: SandboxRuntime;
  /** Host cleanup for a terminal Task: dispose member instances, then remove their temp dirs. */
  readonly cleanupTask?: (taskId: string) => void;
  /** Host control hook: stops the Task's own work before the final status is written. */
  readonly controlTask?: (params: {
    taskId: string;
    command: 'pause' | 'resume' | 'cancel';
  }) => Promise<TaskRow>;
  /** Chief only: run and wait for the current step's members. */
  readonly host?: DelegationHost;
  /**
   * Called after an op that changed the Task (or its members): the host pushes the change to the
   * browser instead of letting the UI poll for it. Never called for a refusal.
   */
  readonly onTaskChange?: (targetSessionId: string, taskId: string) => void;
  readonly currentTaskId?: string;
}

/** Reads the live context: identity must reflect the current input and the current Task. */
export type TaskToolContextResolver = () => TaskToolContext;

/**
 * A domain tool needs no Pi call context: the host fixes identity through the resolver. Keeping that
 * seam explicit lets the tools be called directly in tests and adapted to Pi in one place.
 */
export interface DomainTool {
  readonly name: string;
  readonly label: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
  execute(toolCallId: string, params: unknown): Promise<ToolOutcome>;
}

/** One adapter, so every domain tool reaches Pi with the same wiring. */
export function asToolDefinitions(tools: readonly DomainTool[]): ToolDefinition[] {
  return tools.map((tool) => ({
    name: tool.name,
    label: tool.label,
    description: tool.description,
    parameters: tool.parameters,
    // Tool-level sequential execution is a contract requirement: one tool call at a time per message.
    executionMode: 'sequential',
    async execute(toolCallId, params) {
      const outcome = await tool.execute(toolCallId, params);
      // Pi's result carries text and images in one array; a tool's own outcome keeps them apart so a
      // text-only tool (and every test over it) never has to think about images.
      const content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }> = [
        ...outcome.content,
      ];
      for (const image of outcome.images ?? []) {
        content.push({ type: 'image', data: image.data, mimeType: image.mimeType });
      }
      return { content, details: outcome.details, isError: outcome.isError };
    },
  }));
}

const PHASES: readonly TaskPhase[] = ['clarify', 'analyze', 'design', 'plan', 'develop', 'review', 'test', 'settle'];

const CHIEF_OPS = ['create', 'update', 'dispatch', 'control', 'end', 'get', 'list', 'adopt', 'recover', 'merge', 'cleanup'] as const;
const SPECIALIST_OPS = ['get'] as const;

function taskSummaryJson(task: TaskRow): Record<string, unknown> {
  return {
    taskId: task.id,
    type: task.type,
    workKind: task.workKind,
    flowVersion: task.flowVersion,
    reworkCount: task.reworkCount,
    phase: task.phase,
    status: task.status,
    requiresTest: task.requiresTest,
    verificationProfile: task.verificationProfile,
    goal: task.goal,
    scope: task.scope,
    acceptanceRefs: task.acceptanceRefs,
    basisRefs: task.basisRefs,
    planRef: task.planRef,
    requirementId: task.requirementId,
    backlogIds: task.backlogIds,
    currentSessionIds: task.currentSessionIds,
    summary: task.summary,
    nextStep: task.nextStep,
    blockReason: task.blockReason,
    completionResultId: task.completionResultId,
    workspaceState: task.workspaceState,
    worktreeRoot: task.worktreeRoot,
    workspacePath: task.workspacePath,
    workspaceRelPath: task.workspaceRelPath,
    branchName: task.branchName,
    landedCommit: task.landedCommit,
    baseCommit: task.baseCommit,
    baseBranch: task.baseBranch,
  };
}

/** Loads the Task only when it belongs to this session's project; foreign ids are simply not found. */
function loadOwnedTask(
  context: TaskToolContext,
  taskId: string,
): { readonly task: TaskRow } | { readonly refusal: ToolOutcome } {
  const task = context.store.getTask(taskId);
  if (task === undefined || task.projectId !== context.projectId) {
    return { refusal: fail('NOT_FOUND', `Task ${taskId} is not in this project`) };
  }
  return { task };
}

/** The chief's tool: every operation. A specialist gets the same tool with only `get` (G1). */
export function createTaskTool(contextOf: TaskToolContextResolver, options: { readonly chief: boolean }): DomainTool {
  const ops = options.chief ? CHIEF_OPS : SPECIALIST_OPS;
  return {
    name: 'task',
    label: 'task',
    description: options.chief
      ? [
          'Create and run one Task: create, update (phase/summary/plan), dispatch (start or continue the current step professional Sessions, then wait), control (pause/resume/cancel), end, get, list the project open Tasks, adopt, recover, merge a retained branch, cleanup a terminal workspace.',
          'No version or digest is passed: the host records what it observed.',
          'The overall Plan is yours; each member decides its internal plan. Wait for the whole step before judging it.',
          'A dispatch timeout is a status snapshot, not a stop. If members are still running, call dispatch again with no sessions in the same turn; do not end the turn with a status update.',
        ].join('\n')
      : 'Read the Task you belong to (op=get): goal, scope, plan, this step members and their reports.',
    parameters: {
      type: 'object',
      properties: {
        op: { type: 'string', enum: [...ops] },
        taskId: { type: 'string', description: 'the Task to act on; defaults to the session current Task' },
        // create
        type: { type: 'string', enum: ['read', 'write'] },
        workKind: {
          type: 'string',
          enum: [...WORK_KINDS],
          description: 'completion chain: design/implement/document (write) or investigate (read)',
        },
        goal: { type: 'string' },
        scope: { type: 'string' },
        planMarkdown: { type: 'string' },
        acceptanceRefs: { type: 'array', items: { type: 'string' } },
        basisRefs: { type: 'array', items: { type: 'string' } },
        authorizationRef: {
          type: 'object',
          properties: { inputId: { type: 'string' }, interactionId: { type: 'string' } },
          additionalProperties: false,
        },
        requiresTest: { type: 'boolean' },
        verificationProfile: {
          type: 'string',
          enum: [...VERIFICATION_PROFILES],
          description: 'required for implement: visual excludes Test; focused/broad require it',
        },

        backlogIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'backlog items this Task implements (0..n); each may belong to only one open Task',
        },
        isolatedWorkspace: {
          type: 'boolean',
          description: 'force a dedicated Git worktree; unsupported projects are refused',
        },
        // update
        phase: { type: 'string', enum: [...PHASES] },
        summary: { type: 'string' },
        nextStep: { type: 'string' },
        blockReason: { type: 'string' },
        status: { type: 'string', enum: ['active', 'waiting'] },
        changes: {
          type: 'object',
          properties: {
            goal: { type: 'string' },
            scope: { type: 'string' },
            acceptanceRefs: { type: 'array', items: { type: 'string' } },
            basisRefs: { type: 'array', items: { type: 'string' } },
            planMarkdown: { type: 'string' },
            requiresTest: { type: 'boolean' },
            verificationProfile: { type: 'string', enum: [...VERIFICATION_PROFILES] },
          },
          additionalProperties: false,
        },
        // dispatch
        sessions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              roleId: { type: 'string', description: 'create a new professional Session with this role' },
              sessionId: { type: 'string', description: 'continue a settled member of the current step' },
              specialization: { type: 'string' },
              label: { type: 'string' },
              instructions: { type: 'string' },
              refs: { type: 'array', items: { type: 'string' } },
              dependsOnResultIds: { type: 'array', items: { type: 'string' } },
              expectedKind: { type: 'string' },
              writeScope: {
                type: 'array',
                items: { type: 'string' },
                description: 'project-relative paths or globs this member writes; overlapping scopes are reported',
              },
              workspaceRef: { type: 'string' },
            },
            additionalProperties: false,
          },
        },
        waitTimeoutMs: { type: 'number' },
        // control / end / get / adopt / recover
        command: { type: 'string', enum: ['pause', 'resume', 'cancel'] },
        completionResultId: { type: 'string' },
        includeResultBodies: { type: 'boolean' },
        chiefSessionId: { type: 'string', description: 'adopt: the chief session that takes the Task over' },
        sessionId: {
          type: 'string',
          description: 'recover: the member session whose interrupted input is being closed',
        },
        evidenceRefs: { type: 'array', items: { type: 'string' } },
        resolution: { type: 'string', enum: ['completed', 'failed', 'stopped'] },
      },
      required: ['op'],
      additionalProperties: false,
    },
    async execute(_toolCallId, rawParams) {
      const context = contextOf();
      const params = asRecord(rawParams);
      if (params === undefined) {
        return fail('INVALID_ARGUMENT', 'params must be an object');
      }
      const op = readString(params, 'op');
      if (op === undefined || !(ops as readonly string[]).includes(op)) {
        return fail('INVALID_ARGUMENT', `op must be one of ${ops.join(', ')}`, { op: op ?? null });
      }
      const session = context.store.getSession(context.sessionId);
      const currentTaskId = session?.currentTaskId ?? context.currentTaskId;
      const taskId = readString(params, 'taskId') ?? (op === 'create' ? undefined : currentTaskId);
      const outcome = await runOp(op, taskId, context, params, options.chief);
      // A change the user can see must be announced once, not polled for: every op that writes the
      // Task (or its members) publishes an invalidate, a read or a refusal does not.
      if (!outcome.isError && MUTATING_OPS.has(op) && context.onTaskChange !== undefined) {
        const changed = outcome.details['taskId'];
        const changedId = typeof changed === 'string' ? changed : taskId;
        if (changedId !== undefined) {
          const targetSessionId =
            op === 'merge' || op === 'cleanup'
              ? context.store.getTask(changedId)?.chiefSessionId ?? context.sessionId
              : context.sessionId;
          context.onTaskChange(targetSessionId, changedId);
        }
      }
      return outcome;
    },
  };
}

/** One op, after the tool has resolved identity: split out so the announce step has one place. */
async function runOp(
  op: string,
  taskId: string | undefined,
  context: TaskToolContext,
  params: Record<string, unknown>,
  chief: boolean,
): Promise<ToolOutcome> {
      const currentTaskId = context.store.getSession(context.sessionId)?.currentTaskId ?? context.currentTaskId;
      if (op === 'list') {
        return chief ? listOp(context) : fail('FORBIDDEN', 'only a chief session lists project Tasks');
      }
      if (op === 'create') {
        return createOp(context, params);
      }
      if (taskId === undefined) {
        return fail('NOT_FOUND', 'this session has no current Task yet', {
          nextActions: [
            {
              action: 'task(op=create, type=..., goal=..., scope=..., planMarkdown=..., authorizationRef=...)',
              op: 'create',
              reason: 'a Task is created first; every other op needs one',
            },
          ],
        });
      }
      // A specialist may read its own Task only; the chief may act on Tasks of its own project.
      if (!chief && taskId !== currentTaskId) {
        return fail('NOT_FOUND', `Task ${taskId} is not this session's Task`);
      }
      const owned = loadOwnedTask(context, taskId);
      if ('refusal' in owned) {
        return owned.refusal;
      }
      const task = owned.task;
      // Every op except get changes the Task, and only its owning chief may do that. Merge and
      // cleanup are host-owned terminal operations: any chief in the same project may finish a
      // completed/cancelled Task left by an earlier chief session.
      const terminalHostOp = op === 'merge' || op === 'cleanup';
      if (op !== 'get' && !terminalHostOp && task.chiefSessionId !== context.sessionId) {
        return fail('FORBIDDEN', `Task ${taskId} is coordinated by another session`);
      }
      switch (op) {
        case 'update':
          return updateOp(context, task, params);
        case 'dispatch':
          if (context.host === undefined) {
            return fail('FORBIDDEN', 'only a chief session dispatches members');
          }
          return dispatchOp({ ...context, host: context.host }, taskId, params);
        case 'control':
          return controlOp(context, task, params);
        case 'end':
          return endOp(context, task, params);
        case 'adopt':
          return adoptOp(context, task, params);
        case 'recover':
          return recoverOp(context, task, params);
        case 'merge':
          return mergeOp(context, task);
        case 'cleanup':
          return cleanupOp(context, task);
        default:
          return getOp(context, task, params, chief);
      }
}

/**
 * Read-only project overview: the chief needs other sessions' open Task scopes before deciding
 * whether another target is safe to launch. Reports and version tokens stay out of this list.
 */
function listOp(context: TaskToolContext): ToolOutcome {
  const sessions = new Map(
    context.store.listSessionSummaries(context.projectId).map((session) => [session.id, session]),
  );
  const chiefTitle = (sessionId: string): string | null => {
    const session = sessions.get(sessionId);
    if (session === undefined) return null;
    return session.storedTitle ?? titleOfPayload(session.derivedTitle);
  };
  const tasks = context.store
    .listTasks(context.projectId)
    .filter((task) => OPEN_TASK_STATUSES.includes(task.status))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id))
    .map((task) => ({
      taskId: task.id,
      type: task.type,
      workKind: task.workKind,
      phase: task.phase,
      status: task.status,
      goal: task.goal,
      scope: task.scope,
      backlogIds: task.backlogIds,
      verificationProfile: task.verificationProfile,
      workspaceState: task.workspaceState,
      branchName: task.branchName,
      chiefSessionId: task.chiefSessionId,
      chiefTitle: chiefTitle(task.chiefSessionId),
      updatedAt: task.updatedAt,
    }));
  return ok(
    `${String(tasks.length)} open Task${tasks.length === 1 ? '' : 's'} in this project`,
    { tasks },
  );
}

/** Ops that write the Task or its membership: the ones a browser view must be told about. */
const MUTATING_OPS: ReadonlySet<string> = new Set(['create', 'update', 'dispatch', 'control', 'end', 'adopt', 'recover', 'merge', 'cleanup']);

/** Specialists may only read their own Task (G1). */
export function createTaskGetTool(contextOf: TaskToolContextResolver): DomainTool {
  return createTaskTool(contextOf, { chief: false });
}

function openInPlaceOccupant(
  store: Store,
  projectId: string,
  excludeTaskId: string,
): { readonly taskId: string; readonly status: TaskRow['status']; readonly workspacePath: string | null } | undefined {
  const occupant = store.listTasks(projectId).find(
    (task) =>
      task.id !== excludeTaskId &&
      task.type === 'write' &&
      task.workspaceState === 'in_place' &&
      OPEN_TASK_STATUSES.includes(task.status),
  );
  return occupant === undefined
    ? undefined
    : { taskId: occupant.id, status: occupant.status, workspacePath: occupant.workspacePath };
}

function createOp(context: TaskToolContext, params: Record<string, unknown>): Promise<ToolOutcome> | ToolOutcome {
  const type = readString(params, 'type');
  if (type !== 'read' && type !== 'write') {
    return fail('INVALID_ARGUMENT', 'type must be read or write');
  }
  const rawKind = readString(params, 'workKind');
  if (rawKind !== undefined && !(WORK_KINDS as readonly string[]).includes(rawKind)) {
    return fail('INVALID_ARGUMENT', `workKind must be one of ${WORK_KINDS.join(', ')}`, { workKind: rawKind });
  }
  if (type === 'write' && rawKind === undefined) {
    return fail('INVALID_ARGUMENT', 'a write Task needs workKind (design, implement or document)', {
      missing: 'workKind',
      example: 'workKind: "implement"',
    });
  }
  const workKind: WorkKind = (rawKind as WorkKind | undefined) ?? 'investigate';
  if (type === 'read' && workKind !== 'investigate') {
    return fail('INVALID_ARGUMENT', 'a read Task must use workKind=investigate', { workKind });
  }
  if (type === 'write' && workKind === 'investigate') {
    return fail('INVALID_ARGUMENT', 'workKind=investigate is only for read Tasks', { workKind });
  }
  const goal = readString(params, 'goal');
  const scope = readString(params, 'scope');
  const planMarkdown = readString(params, 'planMarkdown');
  if (
    goal === undefined ||
    goal.trim() === '' ||
    scope === undefined ||
    scope.trim() === '' ||
    planMarkdown === undefined ||
    planMarkdown.trim() === ''
  ) {
    return fail('INVALID_ARGUMENT', 'goal, scope and planMarkdown are required non-empty strings');
  }
  if (type === 'write') {
    const gap = acceptanceGap(planMarkdown);
    if (gap !== undefined) {
      return fail('INVALID_ARGUMENT', `${gap}; add it before the Task is created`, {
        missing: 'acceptance',
        example: '## 验收\n- 登录页按钮文案为“进入”，点击行为不变。',
      });
    }
  }
  // The cited decision must be a real one in this project; only its identity/state is verified.
  // A chief creating a Task is running a user's own message, so that message is the decision: it is
  // the only input this run has, and making the model echo an id it was never given would only
  // invite a guess. A delegated instruction is not a user input, so a member cannot stand in.
  const authorization = resolveAuthorizationRefs(
    context.store,
    context.projectId,
    params['authorizationRef'] ?? { inputId: context.inputId },
  );
  if (!authorization.ok) {
    return fail('INVALID_ARGUMENT', `authorizationRef: ${authorization.message}`);
  }
  const rawTest = params['requiresTest'];
  if (rawTest !== undefined && typeof rawTest !== 'boolean') {
    return fail('INVALID_ARGUMENT', 'requiresTest must be a boolean when given');
  }
  if (workKind === 'implement' && typeof rawTest !== 'boolean') {
    return fail(
      'INVALID_ARGUMENT',
      'an implement Task must state requiresTest (true for behaviour code, false for visual work)',
    );
  }
  if (workKind !== 'implement' && rawTest === true) {
    return fail('INVALID_ARGUMENT', `a ${workKind} Task cannot declare requiresTest=true`);
  }
  const requiresTest = workKind === 'implement' ? (rawTest as boolean) : false;
  const rawProfile = params['verificationProfile'];
  if (rawProfile !== undefined && !isVerificationProfile(rawProfile)) {
    return fail('INVALID_ARGUMENT', `verificationProfile must be one of ${VERIFICATION_PROFILES.join(', ')}`, {
      verificationProfile: rawProfile,
    });
  }
  const verificationProfile = rawProfile as VerificationProfile | undefined;
  if (workKind === 'implement') {
    if (verificationProfile === undefined) {
      return fail(
        'INVALID_ARGUMENT',
        'an implement Task must state verificationProfile (visual, focused or broad)',
        { missing: 'verificationProfile' },
      );
    }
    if (requiresTest !== (verificationProfile !== 'visual')) {
      return fail(
        'INVALID_ARGUMENT',
        verificationProfile === 'visual'
          ? 'visual requires requiresTest=false'
          : `${verificationProfile} requires requiresTest=true`,
        { verificationProfile, requiresTest },
      );
    }
    const declared = declaredVerificationProfile(planMarkdown);
    if (declared !== undefined && declared !== verificationProfile) {
      return fail(
        'INVALID_ARGUMENT',
        `the Plan declares verification profile ${declared} but verificationProfile is ${verificationProfile}; make them agree`,
        { declared, verificationProfile },
      );
    }
  } else if (verificationProfile !== undefined) {
    return fail('INVALID_ARGUMENT', `a ${workKind} Task does not declare a verification profile`);
  }
  const acceptanceRefs = readStringArray(params, 'acceptanceRefs') ?? [];
  const basisRefs = readStringArray(params, 'basisRefs') ?? [];

  const backlogIds = readStringArray(params, 'backlogIds') ?? [];
  if (backlogIds.length > 0) {
    if (type === 'read') {
      return fail('INVALID_ARGUMENT', 'a read Task cannot implement backlog items; leave backlogIds empty');
    }
    const read = readBacklog(context.cwd);
    for (const id of backlogIds) {
      const item = read.items.find((entry) => entry.id === id);
      const problems = read.issues.filter((issue) => issue.id === id);
      if (item === undefined) {
        if (problems.length > 0) {
          return fail('INVALID_ARGUMENT', `backlog item ${id} has a format problem`, {
            backlogId: id,
            issues: problems,
          });
        }
        return fail('NOT_FOUND', `backlog item ${id} does not exist`, { backlogId: id });
      }
      if (problems.length > 0) {
        return fail('INVALID_ARGUMENT', `backlog item ${id} has a format problem`, {
          backlogId: id,
          issues: problems,
        });
      }
      if (item.state !== 'open') {
        return fail('INVALID_ARGUMENT', `backlog item ${id} is ${item.state}; only open items can be implemented`, {
          backlogId: id,
          state: item.state,
        });
      }
      for (const producerId of item.taskIds) {
        const producer = context.store.getTask(producerId);
        if (
          producer !== undefined &&
          OPEN_TASK_STATUSES.includes(producer.status) &&
          producer.workKind === 'design'
        ) {
          return fail(
            'DESIGN_NOT_READY',
            `backlog item ${id} is still produced by an unfinished design Task; confirm and settle the design first`,
            { backlogId: id, designTaskId: producer.id, designStatus: producer.status },
          );
        }
      }
    }
  }
  const rawIsolated = params['isolatedWorkspace'];
  if (rawIsolated !== undefined && typeof rawIsolated !== 'boolean') {
    return fail('INVALID_ARGUMENT', 'isolatedWorkspace must be a boolean when given');
  }
  const explicitIsolation = rawIsolated === true;
  if (type === 'read' && explicitIsolation) {
    return fail('INVALID_ARGUMENT', 'a read Task cannot request an isolated worktree');
  }
  const currentTaskId = context.store.getSession(context.sessionId)?.currentTaskId;
  if (currentTaskId != null) {
    return fail('WORKSPACE_BUSY', 'this chief session already has an open Task', { taskId: currentTaskId });
  }
  try {
    const created = createTaskWithWorkspace({
      store: context.store,
      projectId: context.projectId,
      chiefSessionId: context.sessionId,
      inputId: context.inputId,
      cwd: context.cwd,
      serverWorkDir: context.serverWorkDir,
      ...(context.worktreeRoot !== undefined ? { worktreeRoot: context.worktreeRoot } : {}),
      ...(context.privateDirs !== undefined ? { privateDirs: context.privateDirs } : {}),
      ...(context.sandbox !== undefined ? { sandbox: context.sandbox } : {}),
      type,
      workKind,
      requiresTest,
      verificationProfile: verificationProfile ?? null,
      goal,
      scope,
      acceptanceRefs,
      basisRefs,
      backlogIds,
      authorizationRefs: authorization.refs,
      planMarkdown,
      explicitIsolation,
    });
    const task = created.task;
    const occupiedBy = task.worktreeRoot === null ? undefined : openInPlaceOccupant(context.store, context.projectId, task.id);
    return ok(
      `Task ${task.id} created (${workKind}, requiresTest=${task.requiresTest}, profile=${task.verificationProfile ?? 'none'}); plan at ${created.target.path}`,
      {
        taskId: task.id,
        workKind: task.workKind,
        phase: task.phase,
        currentSessionIds: task.currentSessionIds,
        planRef: task.planRef,
        planState: created.planState,
        scopeCheck: scopeCheckFor(created.taskCwd, planMarkdown, task.dirtyBaseline),
        ...(occupiedBy !== undefined ? { workspaceOccupiedBy: occupiedBy } : {}),
        ...(created.warnings.length > 0 ? { warnings: created.warnings } : {}),
        ...guidanceFor(context.store, task),
      },
    );
  } catch (error) {
    const code =
      error instanceof StoreError || error instanceof WorktreeError ? error.code : 'STORAGE_UNAVAILABLE';
    return fail(code, messageOf(error), {
      ...(error instanceof WorktreeError ? error.details : error instanceof StoreError ? error.details : {}),
    });
  }
}

function updateOp(context: TaskToolContext, existing: TaskRow, params: Record<string, unknown>): ToolOutcome {
  const taskId = existing.id;
  const phase = readString(params, 'phase');
  if (phase !== undefined && !PHASES.includes(phase as TaskPhase)) {
    return fail('INVALID_ARGUMENT', `unknown phase ${phase}`);
  }
  const status = readString(params, 'status');
  if (status !== undefined && status !== 'active' && status !== 'waiting') {
    return fail('INVALID_ARGUMENT', 'status must be active or waiting');
  }
  const changes = asRecord(params['changes']);
  const planMarkdown = changes === undefined ? undefined : readString(changes, 'planMarkdown');
  let planRef: ArtifactRef | undefined;
  let planTargetValue: ReturnType<typeof planTarget> | undefined;
  let planState = 'unchanged';
  let acceptanceChangedFlag: boolean | undefined;
  if (planMarkdown !== undefined && existing.type === 'write') {
    const gap = acceptanceGap(planMarkdown);
    if (gap !== undefined) {
      return fail('INVALID_ARGUMENT', `${gap}; a revised Plan keeps the acceptance section`, {
        missing: 'acceptance',
      });
    }
  }
  if (planMarkdown !== undefined) {
    // The chief is the only writer of the Plan, but a person can edit the file. Never overwrite a
    // version nobody saw: compare the file with what the Task recorded and with what is being written.
    const recorded = existing.planRef?.sha256;
    const onDisk = existing.planRef === null ? undefined : readArtifact(context.store, existing, existing.planRef);
    const diskDigest = onDisk !== undefined && onDisk.text !== '' ? digestOfText(onDisk.text) : recorded;
    const requested = digestOfText(planMarkdown);
    if (diskDigest !== undefined && diskDigest !== recorded && diskDigest !== requested) {
      return fail('VERSION_CONFLICT', 'the Plan file changed since it was recorded; read it before revising', {
        currentText: onDisk?.text ?? null,
      });
    }
    acceptanceChangedFlag = acceptanceChanged(onDisk?.text ?? '', planMarkdown);
    planTargetValue = planTarget({
      taskId,
      type: existing.type,
      projectCwd: context.store.resolveTaskCwd(existing),
      serverWorkDir: context.serverWorkDir,
    });
    planRef = planRefFor(planTargetValue, planMarkdown);
  }
  let profileChange: VerificationProfile | undefined;
  if (changes !== undefined && changes['verificationProfile'] !== undefined) {
    const value = changes['verificationProfile'];
    if (!isVerificationProfile(value)) {
      return fail('INVALID_ARGUMENT', `verificationProfile must be one of ${VERIFICATION_PROFILES.join(', ')}`);
    }
    if (existing.workKind !== 'implement') {
      return fail('INVALID_ARGUMENT', `a ${existing.workKind} Task does not declare a verification profile`);
    }
    profileChange = value;
  }
  const requiresTestChange =
    changes !== undefined && typeof changes['requiresTest'] === 'boolean'
      ? (changes['requiresTest'] as boolean)
      : undefined;
  if (existing.workKind === 'implement' && (profileChange !== undefined || requiresTestChange !== undefined)) {
    const planText = planMarkdown ?? (existing.planRef === null ? '' : readArtifact(context.store, existing, existing.planRef).text);
    const declared = declaredVerificationProfile(planText);
    const nextProfile = profileChange ?? existing.verificationProfile ?? declared;
    if (nextProfile === undefined) {
      return fail(
        'INVALID_ARGUMENT',
        'this Task predates the structured verification profile; state verificationProfile with the change',
        { missing: 'verificationProfile' },
      );
    }
    const nextRequiresTest = requiresTestChange ?? existing.requiresTest;
    if (nextRequiresTest !== (nextProfile !== 'visual')) {
      return fail(
        'INVALID_ARGUMENT',
        nextProfile === 'visual' ? 'visual requires requiresTest=false' : `${nextProfile} requires requiresTest=true`,
        { verificationProfile: nextProfile, requiresTest: nextRequiresTest },
      );
    }
    if (declared !== undefined && declared !== nextProfile) {
      return fail(
        'INVALID_ARGUMENT',
        `the Plan declares verification profile ${declared} but the Task would use ${nextProfile}; make them agree`,
        { declared, verificationProfile: nextProfile },
      );
    }
  } else if (planMarkdown !== undefined && existing.workKind === 'implement') {
    const declared = declaredVerificationProfile(planMarkdown);
    if (existing.verificationProfile !== null) {
      if (declared !== undefined && declared !== existing.verificationProfile) {
        return fail(
          'INVALID_ARGUMENT',
          `the Plan declares verification profile ${declared} but the Task's verificationProfile is ${existing.verificationProfile}; update both together`,
          { declared, verificationProfile: existing.verificationProfile },
        );
      }
    } else if (declared !== undefined) {
      // A legacy row has no stored pairing to check: a new declaration must come with the structured
      // profile, or `broad` could sit on requiresTest=false with no Test phase.
      return fail(
        'INVALID_ARGUMENT',
        'this Task predates the structured verification profile; state verificationProfile with the revised Plan',
        { missing: 'verificationProfile' },
      );
    }
  }
  try {
    const task = context.store.updateTask({
      taskId,
      ...(phase !== undefined ? { phase: phase as TaskPhase } : {}),
      ...(readString(params, 'summary') !== undefined ? { summary: readString(params, 'summary') as string } : {}),
      ...(readString(params, 'nextStep') !== undefined ? { nextStep: readString(params, 'nextStep') as string } : {}),
      ...(readString(params, 'blockReason') !== undefined
        ? { blockReason: readString(params, 'blockReason') as string }
        : {}),
      ...(status !== undefined ? { status: status as 'active' | 'waiting' } : {}),
      ...(planRef !== undefined ? { planRef } : {}),
      ...(changes !== undefined && readString(changes, 'goal') !== undefined
        ? { goal: readString(changes, 'goal') as string }
        : {}),
      ...(changes !== undefined && readString(changes, 'scope') !== undefined
        ? { scope: readString(changes, 'scope') as string }
        : {}),
      ...(changes !== undefined && readStringArray(changes, 'acceptanceRefs') !== undefined
        ? { acceptanceRefs: readStringArray(changes, 'acceptanceRefs') as string[] }
        : {}),
      ...(changes !== undefined && readStringArray(changes, 'basisRefs') !== undefined
        ? { basisRefs: readStringArray(changes, 'basisRefs') as string[] }
        : {}),
      ...(changes !== undefined && typeof changes['requiresTest'] === 'boolean'
        ? { requiresTest: changes['requiresTest'] as boolean }
        : {}),
      ...(profileChange !== undefined ? { verificationProfile: profileChange } : {}),
    });
    if (planMarkdown !== undefined && planTargetValue !== undefined) {
      try {
        commitPlan({
          store: context.store,
          requestKey: `${context.inputId}:plan:${taskId}`,
          target: planTargetValue,
          markdown: planMarkdown,
        });
        planState = 'saved';
      } catch (error) {
        planState = 'pending';
        return ok(
          `Task ${task.id} updated to ${task.phase} but its Plan file is not saved yet (${messageOf(error)})`,
          {
            taskId: task.id,
            phase: task.phase,
            currentSessionIds: task.currentSessionIds,
            planRef: task.planRef,
            planState,
            ...(acceptanceChangedFlag === true ? { acceptanceChanged: true } : {}),
          },
        );
      }
    }
    const guidance = guidanceFor(context.store, task);
    return ok(
      `Task ${task.id} updated: phase=${task.phase}${
        acceptanceChangedFlag === true
          ? '; acceptance changed — if this exceeds the original authorization, ask the user (D-08); completed Review/Test do not cover the new acceptance'
          : ''
      }`,
      {
        taskId: task.id,
        phase: task.phase,
        status: task.status,
        currentSessionIds: task.currentSessionIds,
        planRef: task.planRef,
        planState,
        ...(acceptanceChangedFlag === true ? { acceptanceChanged: true } : {}),
        scopeCheck: scopeCheckFor(
          context.store.resolveTaskCwd(task),
          planMarkdown ?? (task.planRef === null ? '' : readArtifact(context.store, task, task.planRef).text),
          task.dirtyBaseline,
        ),
        ...guidance,
      },
    );
  } catch (error) {
    const code = error instanceof StoreError ? error.code : 'STORAGE_UNAVAILABLE';
    // A refused phase change names the members still holding the step, so the caller can act on it.
    const refusal = fail(code, messageOf(error), {
      taskId,
      ...(error instanceof StoreError ? error.details : {}),
    });
    const current = context.store.getTask(taskId);
    return current === undefined ? refusal : enrich(refusal, dispatchRefusalFacts(context.store, current));
  }
}

async function controlOp(context: TaskToolContext, task: TaskRow, params: Record<string, unknown>): Promise<ToolOutcome> {
  const command = readString(params, 'command');
  if (command !== 'pause' && command !== 'resume' && command !== 'cancel') {
    return fail('INVALID_ARGUMENT', 'control needs command (pause/resume/cancel)');
  }
  try {
    // Control is a host operation: the Task can only reach its final status after its own work has
    // actually stopped, which the host knows.
    const updated =
      context.controlTask === undefined
        ? context.store.controlTask({ taskId: task.id, command })
        : await context.controlTask({ taskId: task.id, command });
    return ok(`Task ${task.id} is now ${updated.status}`, {
      taskId: task.id,
      status: updated.status,
      currentSessionIds: updated.currentSessionIds,
      ...guidanceFor(context.store, updated),
    });
  } catch (error) {
    const code = error instanceof StoreError ? error.code : 'STORAGE_UNAVAILABLE';
    return fail(code, messageOf(error), {
      taskId: task.id,
      ...(error instanceof StoreError ? error.details : {}),
    });
  }
}

function endOp(context: TaskToolContext, task: TaskRow, params: Record<string, unknown>): ToolOutcome {
  const completionResultId = readString(params, 'completionResultId');
  if (completionResultId === undefined) {
    return fail('INVALID_ARGUMENT', 'end needs completionResultId (the settlement, investigation or recovery report)');
  }
  let knowledgeWarnings: readonly string[] = [];
  try {
    const project = context.store.getProject(task.projectId);
    if (project === undefined) {
      return fail('NOT_FOUND', 'the Task project no longer exists', { taskId: task.id });
    }
    // The commit is the model's action, so the host only observes it - and asks the store for the
    // rest of the gaps so one refusal lists everything. Nothing is closed on this path.
    const uncommitted = deliveryCommitGaps(context.store, task);
    const records = recordCommitGaps(context.store, task);
    const taskCwd = context.store.resolveTaskCwd(task);
    knowledgeWarnings = knowledgeBudgetWarnings(taskCwd);
    const designGaps = designCompletionGaps(context.store, taskCwd, task);
    const completionGaps = context.store.taskCompletionGaps(task.id, completionResultId);
    const gaps = [...completionGaps, ...designGaps, ...uncommitted, ...records];
    if (gaps.length > 0) {
      return fail('COMPLETION_INCOMPLETE', `the Task is not complete yet; missing: ${gaps.join('; ')}`, {
        gaps,
        nextActions: guidanceFor(context.store, task).nextActions,
        ...(knowledgeWarnings.length > 0 ? { warnings: knowledgeWarnings } : {}),
      });
    }
    let workspaceState: 'merged' | 'branch_kept' | undefined;
    let landingDetail: string | undefined;
    const projectRoot = project.realPath;
    const finish = (): ToolOutcome => {
      const result = context.store.endTask({
        taskId: task.id,
        completionResultId,
        ...(workspaceState !== undefined ? { workspaceState } : {}),
      });
      if (!result.ok) {
        return fail('COMPLETION_INCOMPLETE', `the Task is not complete yet; missing: ${result.gaps.join('; ')}`, {
          gaps: result.gaps,
          nextActions: guidanceFor(context.store, task).nextActions,
          ...(knowledgeWarnings.length > 0 ? { warnings: knowledgeWarnings } : {}),
        });
      }
      const finalState = workspaceState ?? result.task.workspaceState;
      let cleanup: 'removed' | 'kept' = 'kept';
      let cleanupError: string | undefined;
      if (finalState === 'merged' && task.worktreeRoot !== null && task.branchName !== null) {
        try {
          removeWorktree({
            projectRoot,
            worktreeRoot: task.worktreeRoot,
            branchName: task.branchName,
            deleteBranch: true,
            ...(task.baseBranch !== null ? { mergedInto: task.baseBranch } : {}),
          });
          cleanup = 'removed';
          try {
            context.store.markWorkspaceBranchRemoved(task.id, result.task.revision);
          } catch {
            // The branch is gone; the next terminal cleanup can repair the audit row.
          }
        } catch (error) {
          cleanup = 'kept';
          cleanupError = messageOf(error);
          try {
            context.store.markWorkspaceCleanupPending(task.id, cleanupError);
          } catch {
            // The completed record is still truthful; the residual remains visible to A2b.
          }
        }
      }
      try {
        context.cleanupTask?.(task.id);
      } catch {
        // Temp cleanup is best-effort; the completed Task must not be turned into a failure.
      }
      return ok(`Task ${task.id} completed`, {
        taskId: task.id,
        status: result.task.status,
        workspaceState: finalState,
        cleanup,
        ...(landingDetail !== undefined
          ? {
              landingDetail,
              branchName: task.branchName,
              baseBranch: task.baseBranch,
              baseCommit: task.baseCommit,
            }
          : {}),
        ...(cleanupError !== undefined ? { cleanupError } : {}),
        ...(knowledgeWarnings.length > 0 ? { warnings: knowledgeWarnings } : {}),
        nextActions: guidanceFor(context.store, result.task).nextActions,
      });
    };
    if (task.workspaceState === 'active') {
      if (task.worktreeRoot === null || task.branchName === null || task.baseBranch === null || task.baseCommit === null) {
        return fail('COMPLETION_INCOMPLETE', 'the active Task has no worktree landing information', {
          taskId: task.id,
          ...(knowledgeWarnings.length > 0 ? { warnings: knowledgeWarnings } : {}),
        });
      }
      const tip = branchTip(projectRoot, task.branchName);
      if (tip === undefined || tip === task.baseCommit) {
        landingDetail =
          tip === undefined
            ? 'the reviewed branch no longer exists'
            : 'the reviewed branch has no commit beyond the base';
        workspaceState = 'branch_kept';
        return finish();
      }
      return withRepoLock(repoRootOf(projectRoot), () => {
        context.store.beginLanding(task.id, tip);
        const outcome = landWorktree({
          projectRoot,
          worktreeRoot: task.worktreeRoot as string,
          branchName: task.branchName as string,
          baseCommit: task.baseCommit as string,
          baseBranch: task.baseBranch as string,
          expectedCommit: tip,
        });
        if (outcome.outcome === 'merged') {
          workspaceState = 'merged';
          return finish();
        }
        context.store.markLandingBranchKept(task.id, outcome.detail);
        landingDetail = outcome.detail;
        workspaceState = 'branch_kept';
        return finish();
      });
    }
    if (task.workspaceState === 'landing') {
      if (
        task.landedCommit === null ||
        task.baseBranch === null ||
        task.landedCommit === task.baseCommit
      ) {
        const detail = 'the landing had no commit to fast-forward';
        context.store.markLandingBranchKept(task.id, detail);
        landingDetail = detail;
        workspaceState = 'branch_kept';
      } else if (isAncestor(projectRoot, task.landedCommit, task.baseBranch)) {
        context.store.markLandingMerged(task.id, 'landing recovered; call task(op=end) to close');
        workspaceState = 'merged';
      } else {
        const detail = 'the recorded landing commit is not on the base branch';
        context.store.markLandingBranchKept(task.id, detail);
        landingDetail = detail;
        workspaceState = 'branch_kept';
      }
      return finish();
    }
    if (task.workspaceState === 'branch_kept') {
      landingDetail = task.blockReason ?? 'the Task retained its branch';
    }
    if (task.workspaceState === 'merged' || task.workspaceState === 'branch_kept') {
      workspaceState = task.workspaceState;
    }
    return finish();
  } catch (error) {
    const code = error instanceof StoreError ? error.code : 'STORAGE_UNAVAILABLE';
    return fail(code, messageOf(error), {
      taskId: task.id,
      ...(error instanceof StoreError ? error.details : {}),
      ...(knowledgeWarnings.length > 0 ? { warnings: knowledgeWarnings } : {}),
    });
  }
}

function workspaceProject(context: TaskToolContext, task: TaskRow) {
  return context.store.getProject(task.projectId);
}

function mergeOp(context: TaskToolContext, task: TaskRow): ToolOutcome {
  const project = workspaceProject(context, task);
  if (project === undefined) {
    return fail('NOT_FOUND', 'the Task project no longer exists', { taskId: task.id });
  }
  try {
    const result = mergeRetainedBranch({
      store: context.store,
      project,
      taskId: task.id,
      expectedRevision: task.revision,
      requireBaseHead: true,
    });
    return ok(`Task ${task.id} merged into ${task.baseBranch ?? 'main'}`, {
      ...result,
      nextActions: [],
    });
  } catch (error) {
    if (error instanceof WorktreeError) {
      return fail(error.code, error.message, error.details);
    }
    if (error instanceof StoreError) {
      return fail(error.code, error.message, error.details);
    }
    return fail('STORAGE_UNAVAILABLE', messageOf(error), { taskId: task.id });
  }
}

function cleanupOp(context: TaskToolContext, task: TaskRow): ToolOutcome {
  const project = workspaceProject(context, task);
  if (project === undefined) {
    return fail('NOT_FOUND', 'the Task project no longer exists', { taskId: task.id });
  }
  try {
    const result = cleanupTerminalWorkspace({
      store: context.store,
      project,
      taskId: task.id,
      expectedRevision: task.revision,
    });
    return ok(`Task ${task.id} terminal workspace cleaned up`, {
      ...result,
      nextActions: [],
    });
  } catch (error) {
    if (error instanceof WorktreeError) {
      return fail(error.code, error.message, error.details);
    }
    if (error instanceof StoreError) {
      return fail(error.code, error.message, error.details);
    }
    return fail('STORAGE_UNAVAILABLE', messageOf(error), { taskId: task.id });
  }
}

function adoptOp(context: TaskToolContext, task: TaskRow, params: Record<string, unknown>): ToolOutcome {
  const chiefSessionId = readString(params, 'chiefSessionId');
  if (chiefSessionId === undefined) {
    return fail('INVALID_ARGUMENT', 'adopt needs chiefSessionId');
  }
  try {
    const adopted = context.store.adoptTask({ taskId: task.id, chiefSessionId });
    return ok(`Task ${task.id} now belongs to ${adopted.chiefSessionId}`, {
      taskId: task.id,
      chiefSessionId: adopted.chiefSessionId,
      status: adopted.status,
      ...guidanceFor(context.store, adopted),
    });
  } catch (error) {
    const code = error instanceof StoreError ? error.code : 'STORAGE_UNAVAILABLE';
    return fail(code, messageOf(error), { taskId: task.id });
  }
}

/**
 * recover (recovery contract): close a KNOWN interrupted input with real verification.
 *
 * Without this the interrupted member input blocks its step forever: claim refuses the session
 * (RECOVERY_REQUIRED) and the chief has no path to the recovery service. It never starts a model or
 * replays work: the interrupted input of the named member is located, the evidence must belong to
 * this Task, and only then is the verdict recorded.
 */
function recoverOp(context: TaskToolContext, task: TaskRow, params: Record<string, unknown>): ToolOutcome {
  const sessionId = readString(params, 'sessionId');
  const resolution = readString(params, 'resolution');
  const evidenceRefs = readStringArray(params, 'evidenceRefs');
  if (sessionId === undefined || evidenceRefs === undefined) {
    return fail('INVALID_ARGUMENT', 'recover needs sessionId and evidenceRefs');
  }
  if (resolution !== 'completed' && resolution !== 'failed' && resolution !== 'stopped') {
    return fail('INVALID_ARGUMENT', 'resolution must be completed, failed or stopped');
  }
  const member = context.store.getTaskSession(sessionId);
  if (member === undefined || member.taskId !== task.id) {
    return fail('NOT_FOUND', `session ${sessionId} is not a member of Task ${task.id}`, { sessionId });
  }
  if (member.currentInputId === null) {
    return fail('NOT_FOUND', `session ${sessionId} has no input to recover`, { sessionId });
  }
  const inputId = member.currentInputId;
  const taskResults = new Set(context.store.listTaskResults(task.id).map((result) => result.resultId));
  const foreign = evidenceRefs.filter((ref) => !taskResults.has(ref) && !ref.startsWith('file:'));
  if (foreign.length > 0) {
    return fail('INVALID_ARGUMENT', "evidenceRefs must cite this Task's results or file: references", {
      unknown: foreign,
      knownResults: [...taskResults],
    });
  }
  const input = context.store.getInput(inputId);
  if (input === undefined) {
    return fail('NOT_FOUND', `input ${inputId} does not exist`, { inputId });
  }
  if (input.status !== 'interrupted') {
    return fail('INVALID_ARGUMENT', `input ${inputId} is ${input.status}, not interrupted`, { inputId });
  }
  try {
    const resolved = context.store.resolveInterruptedInput({
      sessionId,
      inputId,
      expectedRevision: input.revision,
      resolution,
      evidenceRefs,
      resolvedBy: `${context.sessionId}:recover`,
    });
    return ok(`Input ${resolved.inputId} closed as ${resolved.status}; the step can continue.`, {
      inputId: resolved.inputId,
      status: resolved.status,
      taskId: task.id,
      ...guidanceFor(context.store, task),
    });
  } catch (error) {
    const code = error instanceof StoreError ? error.code : 'STORAGE_UNAVAILABLE';
    return fail(code, messageOf(error), { inputId });
  }
}

function getOp(
  context: TaskToolContext,
  task: TaskRow,
  params: Record<string, unknown>,
  chief: boolean,
): ToolOutcome {
  const plan = task.planRef === null ? { text: '', current: false } : readArtifact(context.store, task, task.planRef);
  const withBodies = params['includeResultBodies'] === true;
  const results = context.store.listTaskResults(task.id).map((result) => ({
    resultId: result.resultId,
    kind: result.kind,
    verdict: result.verdict,
    summary: result.summary,
    sessionId: result.sessionId,
    delivery: result.deliveryState === null ? null : { digest: result.deliveryState.digest, files: result.deliveryState.paths.length },
    bodyRef: result.bodyRef,
    checks: result.checks,
    ...(withBodies ? { body: readArtifact(context.store, task, result.bodyRef).text } : {}),
  }));
  const members = context.store.listTaskSessions(task.id).map((member) => {
    const input = member.currentInputId === null ? undefined : context.store.getInput(member.currentInputId);
    const reportIds =
      member.currentInputId === null ? [] : context.store.resultsForInputs([member.currentInputId]).map((result) => result.resultId);
    return {
      sessionId: member.sessionId,
      roleId: member.roleId,
      label: member.label,
      phase: member.phase,
      expectedKind: member.expectedKind,
      writeScope: member.writeScope,
      currentInputId: member.currentInputId,
      inputState: input?.status ?? null,
      errorCode: input?.errorCode ?? null,
      reportMissing:
        reportIds.length === 0 &&
        (input?.status === 'completed' || input?.status === 'failed' || input?.status === 'stopped'),
    };
  });
  const backlogHints: string[] = [];
  if (task.backlogIds.length > 0) {
    const backlog = readBacklog(context.cwd);
    for (const id of task.backlogIds) {
      const item = backlog.items.find((entry) => entry.id === id);
      if (item === undefined) {
        backlogHints.push(`关联的待办不存在：${id}`);
      } else if (backlog.issues.some((issue) => issue.id === id)) {
        backlogHints.push(`关联的待办需要修复：${id}`);
      }
    }
  }
  const taskCwd = context.store.resolveTaskCwd(task);
  const scopeCheck = scopeCheckFor(taskCwd, plan.text, task.dirtyBaseline);
  const knowledgeWarnings = knowledgeBudgetWarnings(taskCwd);
  const occupiedBy = task.worktreeRoot === null ? undefined : openInPlaceOccupant(context.store, task.projectId, task.id);
  return ok(`Task ${task.id}: ${task.phase} (${task.status})`, {
    task: taskSummaryJson(task),
    planText: plan.text,
    planCurrent: plan.current,
    scopeCheck,
    scopeCheckText: scopeCheckText(scopeCheck),
    ...(knowledgeWarnings.length > 0 ? { warnings: knowledgeWarnings } : {}),
    ...(occupiedBy !== undefined ? { workspaceOccupiedBy: occupiedBy } : {}),
    ...(backlogHints.length > 0 ? { backlogHints } : {}),
    members,
    results,
    missing: task.planRef !== null && !plan.current ? ['plan file is missing or changed'] : [],
    // A Task that is not running holds project writes: say so here instead of letting the model find
    // out from a tool that is simply not there.
    ...(task.status === 'paused' || task.status === 'pausing' || task.status === 'cancelling'
      ? {
          context: {
            writeHold: 'paused',
            note: 'The Task is not running: project writes (write/edit/bash/backlog/project) are withheld here until it is resumed; reading, talking and Task control still work.',
          },
        }
      : {}),
    ...guidanceFor(context.store, task, { chief }),
  });
}

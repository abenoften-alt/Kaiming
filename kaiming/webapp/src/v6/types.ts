/** Types used by the v6 UI. Shapes come from the workbench RPC contract, not from the old UI. */

export type Activity = 'idle' | 'queued' | 'processing' | 'stopping';
export type StateKind = 'run' | 'decide' | 'wait' | 'paused' | 'block' | 'done' | 'idle' | 'plan';

export interface ProjectRow {
  projectId: string;
  realPath: string;
  revision: number;
  directoryExists: boolean;
  problem?: string | null;
  sessionCount?: number;
  taskCount?: number;
  lastActivityAt?: string | null;
  runningSessions?: number;
  pendingDecisions?: number;
  worktreeCount?: number;
  residualCount?: number;
  updatedAt?: string | null;
}

export interface ProjectSummary {
  projectId: string;
  realPath: string;
  revision: number;
  directoryExists: boolean;
  problem?: string | null;
  initializationRef?: unknown;
  entries?: ReadonlyArray<{ path: string; present: boolean }>;
  sessions?: ReadonlyArray<{ sessionId: string; roleId: string }>;
}

export interface RuntimeStatus {
  specialists: { used: number; max: number };
  sandbox: SandboxStatus | null;
}

export interface SandboxStatus {
  mode: 'auto' | 'strict' | 'off';
  backend: 'sandbox-exec' | 'bwrap' | 'none';
  active: boolean;
  reason?: string | null;
}

export interface SessionTask {
  taskId: string;
  goal: string;
  phase: string;
  status: string;
  workspaceState: string;
  branchName: string | null;
}

export interface SessionRow {
  sessionId: string;
  roleId: string;
  revision: number;
  title: string | null;
  channel: string | null;
  archivedAt: string | null;
  activity: Activity;
  lastActivityAt: string | null;
  currentTaskId: string | null;
  task: SessionTask | null;
  queuedInputs: number;
}

export interface SessionView {
  sessionId: string;
  projectId: string;
  roleId: string;
  specialization: string | null;
  currentTaskId: string | null;
  revision: number;
  cwd: string | null;
  activity: Activity;
  stopping: boolean;
  blocked: { code: string; detail: string } | null;
  sandbox: SandboxStatus | null;
  currentInputId: string | null;
  config: SessionConfig | null;
  queuedInputs: number;
  waitingReason: string | null;
  task: { taskId: string; type: string; phase: string; status: string } | null;
  lastActivityAt: string | null;
}

export interface SessionConfig {
  providerId?: string | null;
  modelId?: string | null;
  source?: string | null;
}

export interface ContextUsage {
  tokens: number | null;
  contextWindow: number;
  percent: number | null;
  autoCompaction: boolean | null;
  live: boolean;
}

export interface PendingInteraction {
  interactionId: string;
  method: string;
  title: string;
  message: string | null;
  options: string[] | null;
  placeholder: string | null;
  inputId: string | null;
  taskId: string | null;
  sourceSessionId: string | null;
  chiefSessionId?: string | null;
  revision: number;
  createdAt: string;
}

export interface SnapshotInput {
  inputId: string;
  kind: string;
  status: string;
  revision: number;
  errorCode: string | null;
  text?: string | null;
  imageCount?: number;
  documentCount?: number;
}

export interface TranscriptMessage {
  entryId: string;
  role: string;
  content: unknown;
  inputId: string | null;
  timestamp: string | number;
  toolCallId?: string;
  toolName?: string;
  isError?: boolean;
  streaming?: boolean;
}

export interface PreparedSnapshot {
  sessionId: string;
  projectId: string;
  roleId: string;
  activity: Activity;
  currentInputId: string | null;
  inputs: SnapshotInput[];
  task: { taskId: string; type: string; phase: string; status: string; revision: number } | null;
  config: SessionConfig | null;
  sandbox: SandboxStatus | null;
  context: ContextUsage | null;
  compacting: boolean;
  blocked: { code: string; detail: string } | null;
  lastInputError: { inputId: string; status: string; code: string; message: string } | null;
  interactions: PendingInteraction[];
  messages: TranscriptMessage[];
  historyLeaf: string | null;
  hasEarlier: boolean;
  historyProblems: string[];
}

export interface StreamFrame {
  type?: string;
  seq?: number;
  sessionId?: string;
  inputId?: string;
  status?: string;
  error?: { code: string; message: string };
  event?: { type?: string; [key: string]: unknown };
  context?: ContextUsage;
  entity?: string;
  id?: string;
  code?: string;
  detail?: string;
}

export interface TaskSummary {
  taskId: string;
  type: 'read' | 'write';
  workKind?: string | null;
  flowVersion?: number;
  reworkCount: number;
  phase: string;
  status: string;
  revision: number;
  chiefSessionId: string | null;
  requirementId?: string | null;
  backlogIds: string[];
  goal: string;
  scope: string[];
  requiresTest: boolean;
  verificationProfile: string | null;
  summary: string | null;
  nextStep: string | null;
  blockReason: string | null;
  completionResultId: string | null;
  sourceInputId: string | null;
  workspaceState: string;
  worktreeRoot: string | null;
  workspacePath: string | null;
  branchName: string | null;
  phaseMembers: string[];
  createdAt: string;
  updatedAt: string;
}

export interface TaskMember {
  sessionId: string;
  roleId: string;
  phase: string;
  label: string | null;
  expectedKind: string | null;
  writeScope: string | null;
  currentInputId: string | null;
  executionStartedAt: string | null;
  executionEndedAt: string | null;
  activity: Activity;
  liveInputId: string | null;
  queuedInputs: number;
  lastInputStatus: string | null;
  errorCode: string | null;
  reportMissing: boolean;
}

export interface TaskResult {
  resultId: string;
  kind: string;
  verdict: string;
  summary: string;
  sessionId: string;
  delivery: { digest: string; files: number } | null;
  createdAt: string;
  version: string;
}

export type WorktreeTaskUse = Pick<WorktreeRow, 'taskId' | 'goal' | 'phase' | 'status'>;

export interface TaskDetail {
  task: TaskSummary;
  plan: { markdown: string; current: string } | null;
  scopeCheck: { declared: string[] | null; outOfScope: string[] } | null;
  members: TaskMember[];
  results: TaskResult[];
}
export interface ReportDetail {
  result: TaskResult;
  text: string;
  truncated: boolean;
  version: string;
  path: string;
  relativePath: string | null;
}

export interface InteractionRow extends PendingInteraction {}

export interface BacklogView {
  id: string;
  title: string;
  state: 'open' | 'done' | 'dropped';
  ready: boolean;
  specRefs: string[];
  taskIds: string[];
  source: string;
  createdBy: string;
  closedBy?: string | null;
  createdAt: string;
  updatedAt: string;
  closedAt?: string | null;
  note?: string | null;
  external: boolean;
  body: string;
  line?: number | null;
  digest: string;
  openTasks: TaskSummary[];
  producerTasks: TaskSummary[];
  relatedTasks: TaskSummary[];
  splitInto: string[];
  lastClosedTask?: { taskId: string; status: string } | null;
  problems?: unknown[];
  warnings?: unknown[];
}

export interface WorktreeRow {
  taskId: string;
  goal: string;
  status: string;
  phase: string;
  revision: number;
  branchName: string | null;
  workspaceState: string;
  sessionIds: string[];
  path: string | null;
  exists: boolean;
  ahead: number;
  behind: number;
  dirtyFiles: number;
  dirtyPaths: string[];
  changedPaths: string[];
  expected: 'rebase' | 'keep_branch' | 'fast_forward' | 'manual_merge' | string;
  removable: boolean;
}

export interface WorktreesView {
  projectId: string;
  git: boolean;
  main: {
    path: string;
    branch: string | null;
    dirtyFiles: number;
    dirtyPaths: string[];
    changedPaths: string[];
    tasks: WorktreeTaskUse[];
  };
  worktrees: WorktreeRow[];
  residual: WorktreeRow[];
  overlaps: { path: string; taskIds: string[] }[];
  worktreeCount: number;
  residualCount: number;
  reclaimedCount: number;
}

export interface FileEntry {
  name: string;
  path: string;
  type: 'directory' | 'file' | 'symlink' | 'other';
  size: number | null;
  updatedAt: string;
}

export interface ConfigProviderModel {
  id: string;
  name?: string | null;
  upstream?: string | null;
  reasoning?: boolean;
  baseModel?: string | null;
  thinkingLevelMap?: unknown;
  contextWindow?: number | null;
  maxTokens?: number | null;
  thinkingLevels?: string[];
}

export interface ConfigProvider {
  providerId: string;
  name: string;
  baseUrl: string;
  api: string;
  models: ConfigProviderModel[];
  credentialRef?: string | null;
  revision: number;
  credentialConfigured: boolean;
}

export interface ConfigGet {
  roleId: string;
  projectId?: string | null;
  overrides: { role?: unknown; project?: unknown; projectRole?: unknown };
  effective: { providerId: string; modelId: string; thinkingLevel: string | null; [key: string]: unknown };
  providers: ConfigProvider[];
  credentials: { mode: 'reference'; inResponse: false };
}

export interface CatalogModel {
  modelId: string;
  name: string | null;
  api: string;
  reasoning: boolean;
  thinkingLevels: string[];
  contextWindow: number | null;
  maxTokens: number | null;
}

export interface UsageReport {
  requests?: number;
  inputTokens?: number | null;
  outputTokens?: number | null;
  cacheReadTokens?: number | null;
  cacheWriteTokens?: number | null;
  reasoningTokens?: number | null;
  totalTokens?: number | null;
  costUsd?: number | null;
  byRole?: UsageRow[];
  byModel?: UsageRow[];
  [key: string]: unknown;
}

export interface UsageRow {
  name: string;
  requests?: number | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
  costUsd?: number | null;
}

export interface UploadedAttachment {
  readonly id: string;
  readonly url: string;
  readonly kind: 'image' | 'document';
  readonly name: string;
  readonly mimeType: string;
  readonly bytes: number;
  readonly extractedChars?: number;
  readonly truncated?: boolean;
}

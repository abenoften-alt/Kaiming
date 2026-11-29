import type {
  BacklogView,
  ConfigGet,
  FileEntry,
  InteractionRow,
  PreparedSnapshot,
  ProjectRow,
  ProjectSummary,
  ReportDetail,
  RuntimeStatus,
  SessionRow,
  SessionView,
  TaskDetail,
  TaskSummary,
  TranscriptMessage,
  UploadedAttachment,
  WorktreesView,
} from './types';

/** v6 owns its transport. It deliberately shares nothing with the classic UI. */
export class RpcError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: unknown = null,
    readonly status = 400,
  ) {
    super(message);
    this.name = 'RpcError';
  }
}

let sequence = 0;

export function requestId(prefix = 'v6'): string {
  sequence += 1;
  return `${prefix}-${Date.now().toString(36)}-${sequence}-${Math.random().toString(16).slice(2, 8)}`;
}

const CSRF_KEY = 'kaiming.v6.csrf';

export class Api {
  csrfToken: string | null = null;
  onUnauthorized: (() => void) | null = null;

  constructor() {
    try {
      this.csrfToken = localStorage.getItem(CSRF_KEY);
    } catch {
      this.csrfToken = null;
    }
  }

  async login(password: string): Promise<void> {
    const body = await this.raw('auth.login', { password }, false);
    const result = body.result as { csrfToken?: string } | undefined;
    const token = result?.csrfToken;
    if (typeof token !== 'string') throw new RpcError('BAD_RESPONSE', 'login did not return a token', null, 502);
    this.csrfToken = token;
    try {
      localStorage.setItem(CSRF_KEY, token);
    } catch {
      // A private mode may reject persistence; the cookie still keeps this tab authenticated.
    }
  }

  async logout(): Promise<void> {
    await this.call('auth.logout', {}, { requestId: requestId('logout') });
    this.csrfToken = null;
    try {
      localStorage.removeItem(CSRF_KEY);
    } catch {
      // Ignore.
    }
  }

  async call<T>(method: string, params: Record<string, unknown> = {}, options: { requestId?: string } = {}): Promise<T> {
    const body = await this.raw(method, params, true, options.requestId);
    return body.result as T;
  }

  private async raw(
    method: string,
    params: Record<string, unknown>,
    authenticated: boolean,
    explicitId?: string,
  ): Promise<{ result: unknown }> {
    const id = explicitId ?? requestId();
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (authenticated && this.csrfToken !== null) headers['x-kaiming-csrf'] = this.csrfToken;
    const response = await fetch('/api/v1/rpc', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({ requestId: id, method, params }),
    });
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new RpcError('BAD_RESPONSE', `the server returned a non-JSON body (${response.status})`, null, response.status);
    }
    const envelope = payload as { result?: unknown; error?: { code?: string; message?: string; details?: unknown } };
    if (envelope.error !== undefined) {
      const error = envelope.error;
      if (error.code === 'UNAUTHORIZED') this.onUnauthorized?.();
      throw new RpcError(error.code ?? 'BAD_RESPONSE', error.message ?? 'request failed', error.details ?? null, response.status);
    }
    if (!response.ok) throw new RpcError('BAD_RESPONSE', `request failed (${response.status})`, null, response.status);
    return { result: envelope.result };
  }

  async upload(file: File): Promise<UploadedAttachment> {
    const headers: Record<string, string> = {
      'content-type': file.type === '' ? 'application/octet-stream' : file.type,
      'x-kaiming-filename': encodeURIComponent(file.name),
    };
    if (this.csrfToken !== null) headers['x-kaiming-csrf'] = this.csrfToken;
    const response = await fetch('/api/v1/uploads', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: file,
    });
    const payload = (await response.json()) as { result?: UploadedAttachment; error?: { code: string; message: string; details?: unknown } };
    if (payload.error !== undefined) {
      if (payload.error.code === 'UNAUTHORIZED') this.onUnauthorized?.();
      throw new RpcError(payload.error.code, payload.error.message, payload.error.details ?? null, response.status);
    }
    if (payload.result === undefined) throw new RpcError('BAD_RESPONSE', 'upload did not return an attachment', null, response.status);
    return payload.result;
  }
}

/* Typed read/write wrappers. Every shape is owned here and derived from the server contract. */
export const methods = {
  projectList: (api: Api, params: { limit?: number; cursor?: string } = {}) =>
    api.call<{ projects: ProjectRow[]; nextCursor: string | null }>('project.list', params),
  projectOpen: (api: Api, path: string) =>
    api.call<{ project: ProjectSummary; opened: 'existing' | 'registered' }>('project.open', { path }, { requestId: requestId('open') }),
  projectGet: (api: Api, projectId: string) => api.call<{ project: ProjectSummary }>('project.get', { projectId }),
  fsBrowse: (api: Api, path?: string) => api.call<{ path: string; parent: string | null; directories: string[] }>('fs.browse', path === undefined ? {} : { path }),
  runtimeStatus: (api: Api) => api.call<RuntimeStatus>('runtime.status', {}),
  worktrees: (api: Api, projectId: string) => api.call<WorktreesView>('project.worktrees', { projectId }),

  sessionList: (api: Api, projectId: string, params: { limit?: number; cursor?: string } = {}) =>
    api.call<{ sessions: SessionRow[]; nextCursor: string | null }>('session.list', { projectId, ...params }),
  sessionCreate: (api: Api, input: { projectId: string }) =>
    api.call<{ session: SessionView }>('session.create', input, { requestId: requestId('session') }),
  sessionGet: (api: Api, projectId: string, sessionId: string) =>
    api.call<{ session: SessionView }>('session.get', { projectId, sessionId }),
  sessionRename: (api: Api, input: { projectId: string; sessionId: string; expectedRevision: number; title: string }) =>
    api.call<{ sessionId: string; title: string | null; revision: number }>('session.rename', input, { requestId: requestId('rename') }),
  sessionArchive: (api: Api, input: { projectId: string; sessionId: string; expectedRevision: number; archived: boolean }) =>
    api.call<SessionRow>('session.archive', input, { requestId: requestId('archive') }),
  sessionFork: (api: Api, input: { projectId: string; sessionId: string; title?: string }) =>
    api.call<{ sessionId: string; title: string | null; revision: number }>('session.fork', input, { requestId: requestId('fork') }),
  sessionCleanup: (api: Api, input: { projectId: string; sessionId: string; expectedRevision: number }) =>
    api.call<{ sessionId: string; deleted: boolean }>('session.cleanup', input, { requestId: requestId('cleanup') }),

  messagesList: (api: Api, input: { projectId: string; sessionId: string; limit?: number; cursor?: string; before?: string }) =>
    api.call<{
      messages: Array<TranscriptMessage & { inputStatus?: string }>;
      nextCursor: string | null;
      previousCursor: string | null;
      boundary: string | null;
      problems: string[];
    }>('session.messages.list', input),
  submitInput: (
    api: Api,
    input: {
      projectId: string;
      sessionId: string;
      content: ReadonlyArray<{ type: 'text'; text: string } | { type: 'image'; attachmentId: string } | { type: 'document'; attachmentId: string; name?: string }>;
      taskId?: string;
    },
  ) =>
    api.call<{ inputId: string; status: string; revision: number; waitingForTask?: boolean }>(
      'session.input.submit',
      { ...input, content: [...input.content] },
      { requestId: requestId('input') },
    ),
  stopInput: (api: Api, input: { projectId: string; sessionId: string; inputId: string }) =>
    api.call<{ inputId: string; status: string; revision: number; stopRequested: boolean; activity: string }>(
      'session.input.stop',
      input,
      { requestId: requestId('stop') },
    ),
  recoveryInspect: (api: Api, input: { projectId: string; sessionId: string }) =>
    api.call<{ interruptedInputs: unknown[]; pendingInputs: { inputId: string; status: string }[]; taskId: string | null }>(
      'session.recovery.inspect',
      input,
    ),

  prepareStream: (api: Api, input: { projectId: string; sessionId: string }) =>
    api.call<{
      subscriptionId: string;
      streamPath: string;
      epoch: string;
      boundary: number;
      snapshot: PreparedSnapshot;
    }>('session.stream.prepare', input),

  taskList: (api: Api, projectId: string, params: { limit?: number; cursor?: string } = {}) =>
    api.call<{ tasks: TaskSummary[]; nextCursor: string | null }>('task.list', { projectId, ...params }),
  taskGet: (api: Api, input: { projectId: string; taskId: string; includePlan?: boolean }) =>
    api.call<TaskDetail>('task.get', input),
  taskControl: (api: Api, input: { projectId: string; taskId: string; expectedRevision: number; command: 'pause' | 'resume' | 'cancel' }) =>
    api.call<{ taskId: string; command: string; status: string; revision: number }>('task.control', input, { requestId: requestId('task-control') }),
  taskReport: (api: Api, input: { projectId: string; taskId: string; resultId: string }) =>
    api.call<ReportDetail>('task.report.get', input),
  taskWorkspaceRemove: (api: Api, input: { projectId: string; taskId: string; expectedRevision: number }) =>
    api.call<{ taskId: string; workspaceState: string; branchName: string | null; revision: number }>(
      'task.workspace.remove',
      input,
      { requestId: requestId('workspace-remove') },
    ),

  interactionList: (api: Api, params: { projectId: string; sessionId?: string }) =>
    api.call<{ interactions: InteractionRow[] }>('interaction.list', params),
  interactionRespond: (api: Api, input: { projectId: string; interactionId: string; expectedRevision: number; response: unknown; chiefSessionId?: string }) =>
    api.call<{ interactionId: string; state: string; revision: number; response: unknown }>(
      'interaction.respond',
      input,
      { requestId: requestId('answer') },
    ),

  backlogList: (api: Api, input: { projectId: string; state?: 'open' | 'done' | 'dropped' | 'all'; query?: string; limit?: number }) =>
    api.call<{ items: BacklogView[]; issues: unknown[]; warnings: unknown[]; nextCursor: string | null }>('backlog.list', input),
  backlogGet: (api: Api, input: { projectId: string; id: string }) => api.call<BacklogView>('backlog.get', input),
  backlogAdd: (api: Api, input: { projectId: string; title: string; body?: string; specRefs?: string[] }) =>
    api.call<{ item: BacklogView }>('backlog.add', input, { requestId: requestId('backlog-add') }),
  backlogUpdate: (api: Api, input: { projectId: string; id: string; expectedDigest: string; title?: string; body?: string; specRefs?: string[] }) =>
    api.call<{ item: BacklogView }>('backlog.update', input, { requestId: requestId('backlog-update') }),
  backlogClose: (api: Api, input: { projectId: string; id: string; state: 'done' | 'dropped'; note: string; expectedDigest?: string; taskIds?: string[] }) =>
    api.call<{ item: BacklogView }>('backlog.close', input, { requestId: requestId('backlog-close') }),
  backlogReopen: (api: Api, input: { projectId: string; id: string; expectedDigest: string; note: string }) =>
    api.call<{ item: BacklogView }>('backlog.reopen', input, { requestId: requestId('backlog-reopen') }),

  filesList: (api: Api, input: { projectId: string; path?: string; taskId?: string; limit?: number; cursor?: string }) =>
    api.call<{ path: string; entries: FileEntry[]; nextCursor: string | null }>('project.files.list', input),
  filesRead: (api: Api, input: { projectId: string; path: string; taskId?: string }) =>
    api.call<{
      path: string;
      version: string;
      size: number;
      updatedAt: string;
      truncated: boolean;
      binary: boolean;
      mimeType: string;
      text: string | null;
    }>('project.files.read', input),

  configGet: (api: Api, input: { roleId?: string; projectId?: string } = {}) => api.call<ConfigGet>('config.get', input),
  configCatalog: (api: Api) =>
    api.call<{ providers: { providerId: string; models: { modelId: string; name: string | null; api: string; reasoning: boolean; thinkingLevels: string[]; contextWindow: number | null; maxTokens: number | null }[] }[]; count: number }>(
      'config.catalog',
      {},
    ),
  configSave: (api: Api, input: Record<string, unknown>) => api.call<unknown>('config.save', input, { requestId: requestId('config-save') }),
  configClear: (api: Api, input: Record<string, unknown>) => api.call<unknown>('config.clear', input, { requestId: requestId('config-clear') }),
  configTest: (api: Api, input: Record<string, unknown> = {}) => api.call<unknown>('config.test', input),
  compactionGet: (api: Api) => api.call<{ config: { auto: boolean; thresholdPercent: number; revision: number } }>('compaction.get', {}),
  compactionSave: (api: Api, input: { auto: boolean; thresholdPercent: number; expectedRevision: number }) =>
    api.call<{ config: { auto: boolean; thresholdPercent: number; revision: number } }>('compaction.save', input, { requestId: requestId('compaction-save') }),
  usageReport: (api: Api, projectId?: string) => api.call<unknown>('usage.report', projectId === undefined ? {} : { projectId }),
};

export type StreamEvent = { seq?: number; type?: string; event?: { type?: string; [key: string]: unknown } | undefined } & Record<string, unknown>;

/** Open one prepared SSE subscription. v6 handles resync by asking the caller to prepare again. */
export class SessionStream {
  private stopped = false;
  private resyncRequested = false;
  private controller: AbortController | null = null;

  constructor(
    private readonly api: Api,
    private readonly projectId: string,
    private readonly sessionId: string,
    private readonly handlers: {
      onFrame: (frame: StreamEvent) => void;
      onSnapshot: (snapshot: import('./types').PreparedSnapshot) => void;
      onResync: () => void;
      onError: (error: unknown) => void;
    },
  ) {}

  async start(): Promise<void> {
    this.stopped = false;
    try {
      const prepared = await methods.prepareStream(this.api, { projectId: this.projectId, sessionId: this.sessionId });
      if (this.stopped) return;
      this.handlers.onSnapshot(prepared.snapshot);
      void this.connect(prepared.streamPath);
    } catch (error) {
      this.handlers.onError(error);
    }
  }

  private async connect(streamPath: string): Promise<void> {
    this.resyncRequested = false;
    this.controller = new AbortController();
    try {
      const response = await fetch(streamPath, { headers: { accept: 'text/event-stream' }, credentials: 'same-origin', signal: this.controller.signal });
      if (response.status !== 200) {
        this.handlers.onResync();
        return;
      }
      const reader = response.body?.getReader();
      if (reader === undefined) {
        this.handlers.onResync();
        return;
      }
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() ?? '';
        for (const part of parts) this.emit(part);
      }
      if (buffer.trim() !== '') this.emit(buffer);
    } catch (error) {
      if (!this.stopped) this.handlers.onError(error);
    }
    if (this.stopped || this.resyncRequested) return;
    this.handlers.onResync();
  }

  private emit(block: string): void {
    const lines = block.split('\n');
    const data = lines.filter((line) => line.startsWith('data: ')).map((line) => line.slice(6)).join('\n');
    if (lines.some((line) => line === 'event: resync')) {
      this.resyncRequested = true;
      this.handlers.onResync();
      return;
    }
    if (data === '') return;
    try {
      this.handlers.onFrame(JSON.parse(data) as StreamEvent);
    } catch (error) {
      this.handlers.onError(error);
    }
  }

  stop(): void {
    this.stopped = true;
    this.controller?.abort();
    this.controller = null;
  }
}

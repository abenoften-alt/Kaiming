/**
 * A small client of the workbench's public JSON-RPC. It deliberately uses the browser's login
 * exchange (cookie + CSRF), not the `/mcp` bearer route: the bridge is a local client, and adding a
 * second authentication path or a CSRF exception would widen the server contract for no reason.
 */
import { randomUUID } from 'node:crypto';
import type {
  BridgeRpc,
  InteractionView,
  ProjectSummary,
  TaskView,
} from './types.ts';

interface FetchInit {
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: string;
  readonly signal?: AbortSignal;
}

type FetchLike = (input: string, init: FetchInit) => Promise<Response>;

interface RpcErrorBody {
  readonly code?: unknown;
  readonly message?: unknown;
  readonly details?: unknown;
}

interface RpcBody {
  readonly result?: unknown;
  readonly error?: RpcErrorBody;
}

export class BridgeRpcError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: Record<string, unknown> | null;

  constructor(code: string, message: string, status: number, details: Record<string, unknown> | null) {
    super(message);
    this.name = 'BridgeRpcError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export class RpcClient implements BridgeRpc {
  private cookie: string | null = null;
  private csrf: string | null = null;
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;

  constructor(options: {
    readonly baseUrl: string;
    readonly accessPassword: string;
    readonly fetchImpl?: FetchLike;
    readonly log?: (line: string) => void;
  }) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.password = options.accessPassword;
    this.log = options.log ?? (() => undefined);
    this.fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  }

  private readonly password: string;
  private readonly log: (line: string) => void;

  async login(): Promise<void> {
    const response = await this.http('auth.login', { password: this.password }, undefined, false, false);
    if (response.body.error !== undefined) {
      throw errorFrom(response.status, response.body.error);
    }
    const cookie = readCookie(response.response);
    const csrf = (response.body.result as { csrfToken?: unknown } | undefined)?.csrfToken;
    if (cookie === null || typeof csrf !== 'string' || csrf === '') {
      throw new BridgeRpcError('AUTH_FAILURE', 'auth.login returned no session cookie or CSRF token', response.status, null);
    }
    this.cookie = cookie;
    this.csrf = csrf;
  }

  async listProjects(): Promise<ProjectSummary[]> {
    const out: ProjectSummary[] = [];
    let cursor: string | null = null;
    for (;;) {
      const params: Record<string, unknown> = { limit: 200 };
      if (cursor !== null) params['cursor'] = cursor;
      const page = await this.call<{ projects?: unknown[]; nextCursor?: unknown }>('project.list', params, false);
      const rows = Array.isArray(page.projects) ? page.projects : [];
      for (const row of rows) {
        if (typeof row !== 'object' || row === null) continue;
        const entry = row as Record<string, unknown>;
        if (
          typeof entry['projectId'] !== 'string' ||
          typeof entry['realPath'] !== 'string' ||
          typeof entry['pendingDecisions'] !== 'number' ||
          typeof entry['runningSessions'] !== 'number'
        ) {
          continue;
        }
        out.push({
          projectId: entry['projectId'],
          realPath: entry['realPath'],
          pendingDecisions: entry['pendingDecisions'],
          runningSessions: entry['runningSessions'],
        });
      }
      cursor = typeof page.nextCursor === 'string' ? page.nextCursor : null;
      if (cursor === null) return out;
    }
  }

  async listInteractions(projectId: string): Promise<InteractionView[]> {
    const page = await this.call<{ interactions?: unknown[] }>('interaction.list', { projectId }, false);
    const rows = Array.isArray(page.interactions) ? page.interactions : [];
    const out: InteractionView[] = [];
    for (const row of rows) {
      if (typeof row !== 'object' || row === null) continue;
      const entry = row as Record<string, unknown>;
      if (
        typeof entry['interactionId'] !== 'string' ||
        typeof entry['method'] !== 'string' ||
        typeof entry['title'] !== 'string' ||
        typeof entry['sourceSessionId'] !== 'string' ||
        typeof entry['revision'] !== 'number'
      ) {
        continue;
      }
      out.push({
        interactionId: entry['interactionId'],
        method: entry['method'],
        title: entry['title'],
        message: typeof entry['message'] === 'string' ? entry['message'] : null,
        options: Array.isArray(entry['options']) && entry['options'].every((item) => typeof item === 'string')
          ? entry['options']
          : null,
        placeholder: typeof entry['placeholder'] === 'string' ? entry['placeholder'] : null,
        inputId: typeof entry['inputId'] === 'string' ? entry['inputId'] : '',
        taskId: typeof entry['taskId'] === 'string' ? entry['taskId'] : null,
        sourceSessionId: entry['sourceSessionId'],
        chiefSessionId: typeof entry['chiefSessionId'] === 'string' ? entry['chiefSessionId'] : entry['sourceSessionId'],
        revision: entry['revision'],
        createdAt: typeof entry['createdAt'] === 'string' ? entry['createdAt'] : '',
      });
    }
    return out;
  }

  async taskGoal(projectId: string, taskId: string): Promise<string | null> {
    try {
      const result = await this.call<{ task?: { goal?: unknown } }>('task.get', { projectId, taskId }, false);
      return typeof result.task?.goal === 'string' ? result.task.goal : null;
    } catch (error) {
      if (error instanceof BridgeRpcError && (error.code === 'NOT_FOUND' || error.code === 'INVALID_ARGUMENT')) return null;
      throw error;
    }
  }

  async sourceRole(projectId: string, sessionId: string): Promise<string | null> {
    try {
      const result = await this.call<{ session?: { roleId?: unknown } }>('session.get', { projectId, sessionId }, false);
      return typeof result.session?.roleId === 'string' ? result.session.roleId : null;
    } catch (error) {
      if (error instanceof BridgeRpcError && (error.code === 'NOT_FOUND' || error.code === 'INVALID_ARGUMENT')) return null;
      throw error;
    }
  }

  async listTasks(projectId: string): Promise<TaskView[]> {
    const out: TaskView[] = [];
    let cursor: string | null = null;
    for (;;) {
      const params: Record<string, unknown> = { projectId, limit: 200 };
      if (cursor !== null) params['cursor'] = cursor;
      const page = await this.call<{ tasks?: unknown[]; nextCursor?: unknown }>('task.list', params, false);
      const rows = Array.isArray(page.tasks) ? page.tasks : [];
      for (const row of rows) {
        if (typeof row !== 'object' || row === null) continue;
        const entry = row as Record<string, unknown>;
        if (
          typeof entry['taskId'] !== 'string' ||
          typeof entry['goal'] !== 'string' ||
          typeof entry['phase'] !== 'string' ||
          typeof entry['status'] !== 'string'
        ) {
          continue;
        }
        out.push({
          taskId: entry['taskId'],
          goal: entry['goal'],
          phase: entry['phase'],
          status: entry['status'],
          branchName: typeof entry['branchName'] === 'string' ? entry['branchName'] : null,
          workspaceState: typeof entry['workspaceState'] === 'string' ? entry['workspaceState'] : 'none',
        });
      }
      cursor = typeof page.nextCursor === 'string' ? page.nextCursor : null;
      if (cursor === null) return out;
    }
  }

  async respond(
    projectId: string,
    interactionId: string,
    revision: number,
    response: unknown,
  ): Promise<void> {
    // A write needs a stable requestId: a retry after a re-login must replay the same receipt
    // rather than answer twice. The revision is part of the key, so a later question is new work.
    const requestId = `bridge-answer:${interactionId}:${String(revision)}`;
    await this.call(
      'interaction.respond',
      { projectId, interactionId, expectedRevision: revision, response },
      true,
      requestId,
    );
  }

  private async call<T>(
    method: string,
    params: Record<string, unknown>,
    write: boolean,
    requestId?: string,
  ): Promise<T> {
    await this.ensureLogin();
    try {
      const response = await this.http(
        method,
        params,
        requestId ?? `bridge-read:${randomUUID()}`,
        write,
        true,
      );
      return resultOf<T>(response);
    } catch (error) {
      if (!isAuthFailure(error)) throw error;
      await this.login();
      const response = await this.http(
        method,
        params,
        requestId ?? `bridge-read:${randomUUID()}`,
        write,
        true,
      );
      return resultOf<T>(response);
    }
  }

  private async ensureLogin(): Promise<void> {
    if (this.cookie !== null && this.csrf !== null) return;
    await this.login();
  }

  private async http(
    method: string,
    params: Record<string, unknown>,
    requestId: string | undefined,
    write: boolean,
    withAuth: boolean,
  ): Promise<{ readonly status: number; readonly body: RpcBody; readonly response: Response }> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (withAuth && this.cookie !== null) headers['cookie'] = `kaiming_session=${this.cookie}`;
    if (write && this.csrf !== null) headers['x-kaiming-csrf'] = this.csrf;
    const payload: Record<string, unknown> = { method, params };
    if (requestId !== undefined) payload['requestId'] = requestId;
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/api/v1/rpc`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
    } catch (error) {
      throw new BridgeRpcError('NETWORK', error instanceof Error ? error.message : String(error), 0, null);
    }
    let body: RpcBody;
    try {
      body = (await response.json()) as RpcBody;
    } catch {
      throw new BridgeRpcError('INVALID_RESPONSE', 'the RPC response is not JSON', response.status, null);
    }
    return { status: response.status, body, response };
  }
}

function resultOf<T>(response: { readonly status: number; readonly body: RpcBody }): T {
  if (response.body.error !== undefined) throw errorFrom(response.status, response.body.error);
  return response.body.result as T;
}

function errorFrom(status: number, error: RpcErrorBody): BridgeRpcError {
  const code = typeof error.code === 'string' ? error.code : 'RPC_ERROR';
  const message = typeof error.message === 'string' ? error.message : 'the RPC call failed';
  const details = typeof error.details === 'object' && error.details !== null
    ? (error.details as Record<string, unknown>)
    : null;
  return new BridgeRpcError(code, message, status, details);
}

function isAuthFailure(error: unknown): boolean {
  if (!(error instanceof BridgeRpcError)) return false;
  return error.status === 401 || (error.status === 403 && error.details?.['csrf'] === true);
}

function readCookie(response: Response): string | null {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const cookies = headers.getSetCookie?.() ?? [headers.get('set-cookie') ?? ''];
  for (const header of cookies) {
    const match = /(?:^|;\s*)kaiming_session=([^;]+)/.exec(header);
    if (match?.[1] !== undefined) return match[1];
  }
  return null;
}

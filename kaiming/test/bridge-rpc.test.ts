import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { BridgeRpcError, RpcClient } from '../src/bridge/rpc-client.ts';

interface FakeServer {
  readonly origin: string;
  readonly requests: Array<{ method: string; requestId: string | null; params: Record<string, unknown> }>;
  loginCount: number;
  expireNext: boolean;
  csrfFailNext: boolean;
  forbidNext: boolean;
  close(): Promise<void>;
}

const servers: FakeServer[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
});

async function fakeServer(): Promise<FakeServer> {
  let loginCount = 0;
  let authenticated = false;
  let csrf = 'csrf-1';
  let expireNext = false;
  let csrfFailNext = false;
  let forbidNext = false;
  const requests: Array<{ method: string; requestId: string | null; params: Record<string, unknown> }> = [];
  const server = createServer((request, response) => {
    void handle(request, response);
  });
  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const body = await readBody(request);
    const envelope = JSON.parse(body) as { requestId?: string; method?: string; params?: Record<string, unknown> };
    const method = envelope.method ?? '';
    const requestId = typeof envelope.requestId === 'string' ? envelope.requestId : null;
    const params = envelope.params ?? {};
    requests.push({ method, requestId, params });
    const send = (status: number, payload: unknown): void => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(payload));
    };
    if (method === 'auth.login') {
      if (params['password'] !== 'pw') {
        send(401, { error: { code: 'UNAUTHORIZED', message: 'wrong password' } });
        return;
      }
      loginCount += 1;
      authenticated = true;
      csrf = `csrf-${String(loginCount)}`;
      response.setHeader('set-cookie', `kaiming_session=cookie-${String(loginCount)}; HttpOnly; Path=/`);
      send(200, { result: { csrfToken: csrf } });
      return;
    }
    if (!authenticated || expireNext) {
      authenticated = false;
      expireNext = false;
      send(401, { error: { code: 'UNAUTHORIZED', message: 'log in first' } });
      return;
    }
    if (method === 'project.list') {
      if (params['cursor'] === undefined) {
        send(200, {
          result: {
            projects: [{ projectId: 'p-1', realPath: '/p/one', pendingDecisions: 1, runningSessions: 0 }],
            nextCursor: 'cursor-2',
          },
        });
      } else {
        send(200, {
          result: {
            projects: [{ projectId: 'p-2', realPath: '/p/two', pendingDecisions: 0, runningSessions: 1 }],
            nextCursor: null,
          },
        });
      }
      return;
    }
    if (method === 'interaction.respond') {
      if (csrfFailNext) {
        csrfFailNext = false;
        send(403, { error: { code: 'FORBIDDEN', message: 'csrf', details: { csrf: true } } });
        return;
      }
      if (forbidNext) {
        forbidNext = false;
        send(403, { error: { code: 'FORBIDDEN', message: 'not allowed' } });
        return;
      }
      if (request.headers['x-kaiming-csrf'] !== csrf) {
        send(403, { error: { code: 'FORBIDDEN', message: 'csrf', details: { csrf: true } } });
        return;
      }
      send(200, { result: { interactionId: params['interactionId'], state: 'resolved' } });
      return;
    }
    send(200, { result: {} });
  };
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no address');
  const entry: FakeServer = {
    origin: `http://127.0.0.1:${String(address.port)}`,
    requests,
    get loginCount() { return loginCount; },
    get expireNext() { return expireNext; },
    set expireNext(value: boolean) { expireNext = value; },
    get csrfFailNext() { return csrfFailNext; },
    set csrfFailNext(value: boolean) { csrfFailNext = value; },
    get forbidNext() { return forbidNext; },
    set forbidNext(value: boolean) { forbidNext = value; },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
  servers.push(entry);
  return entry;
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks).toString('utf8');
}

describe('bridge RPC client', () => {
  it('logs in, follows project.list pages, re-logs on 401 and keeps a stable answer requestId', async () => {
    const server = await fakeServer();
    const client = new RpcClient({
      baseUrl: server.origin,
      accessPassword: 'pw',
      log: () => undefined,
    });

    const projects = await client.listProjects();
    expect(projects.map((project) => project.projectId)).toEqual(['p-1', 'p-2']);
    expect(server.loginCount).toBe(1);

    // Server restart: the in-memory cookie is gone, the client must re-login and retry once.
    server.expireNext = true;
    const afterRestart = await client.listProjects();
    expect(afterRestart.map((project) => project.projectId)).toEqual(['p-1', 'p-2']);
    expect(server.loginCount).toBe(2);

    await client.respond('p-1', 'q-1', 4, { value: 'A' });
    await client.respond('p-1', 'q-1', 4, { value: 'A' });
    const answers = server.requests.filter((request) => request.method === 'interaction.respond');
    expect(answers.map((request) => request.requestId)).toEqual([
      'bridge-answer:q-1:4',
      'bridge-answer:q-1:4',
    ]);
  });

  it('re-logs once on a CSRF 403 and does not retry a non-CSRF 403', async () => {
    const server = await fakeServer();
    const client = new RpcClient({
      baseUrl: server.origin,
      accessPassword: 'pw',
      log: () => undefined,
    });
    await client.listProjects();
    expect(server.loginCount).toBe(1);

    server.csrfFailNext = true;
    await client.respond('p-1', 'q-1', 2, { value: 'A' });
    expect(server.loginCount).toBe(2);
    expect(server.requests.filter((request) => request.method === 'interaction.respond')).toHaveLength(2);

    const before = server.loginCount;
    server.forbidNext = true;
    await expect(client.respond('p-1', 'q-2', 1, { value: 'B' })).rejects.toBeInstanceOf(BridgeRpcError);
    expect(server.loginCount).toBe(before);
  });

  it('reports a wrong password as an authentication failure', async () => {
    const server = await fakeServer();
    const client = new RpcClient({
      baseUrl: server.origin,
      accessPassword: 'wrong',
      log: () => undefined,
    });
    await expect(client.listProjects()).rejects.toBeInstanceOf(BridgeRpcError);
  });
});

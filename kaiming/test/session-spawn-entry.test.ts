import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startWorkbench } from '../src/server/main.ts';
import { createStubEnv, startStubModelServer, STUB_MODEL, STUB_PROVIDER, type StubReply } from '../spikes/harness/pi-env.ts';

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const BACKLOG = [
  '# 待办',
  '',
  '### B-1 并行目标',
  '- 状态: open',
  '- 规格: .dev/product/spec.md#1',
].join('\n');

describe('session spawn entry point', () => {
  it('confirms through the real host, commits a batch and publishes a session invalidation', async () => {
    const root = mkdtempSync(join(tmpdir(), 'kaiming-spawn-entry-'));
    const projectDir = join(root, 'project');
    mkdirSync(join(projectDir, '.dev/product'), { recursive: true });
    writeFileSync(join(projectDir, '.dev/product/spec.md'), '# spec\n');
    writeFileSync(join(projectDir, '.dev/backlog.md'), BACKLOG);

    const replies: StubReply[] = [
      {
        kind: 'tool_calls',
        calls: [
          {
            name: 'session',
            arguments: JSON.stringify({
              op: 'spawn',
              targets: [
                {
                  backlogId: 'B-1',
                  goal: '实施 B-1',
                  scopeSummary: '账号模块',
                },
              ],
            }),
          },
        ],
      },
      { kind: 'text', text: '已启动。' },
      { kind: 'text', text: '收到。' },
    ];
    const model = await startStubModelServer(replies);
    const env = await createStubEnv(model.baseUrl);
    const running = await startWorkbench({
      dataDir: join(root, 'data'),
      accessPassword: 'spawn-entry-secret',
      port: 0,
      model: { providerId: STUB_PROVIDER, modelId: STUB_MODEL },
      agentDir: env.agentDir,
    });
    cleanups.push(async () => {
      await running.close();
      await model.close();
      rmSync(root, { recursive: true, force: true });
      await env.cleanup();
    });

    const login = await fetch(`${running.origin}/api/v1/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ method: 'auth.login', params: { password: 'spawn-entry-secret' } }),
    });
    const cookie = /kaiming_session=([0-9a-f]+)/.exec(login.headers.get('set-cookie') ?? '')?.[1] ?? '';
    const csrf = String(((await login.json()) as { result: { csrfToken: string } }).result.csrfToken);
    const call = async (method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> => {
      const response = await fetch(`${running.origin}/api/v1/rpc`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `kaiming_session=${cookie}`,
          'x-kaiming-csrf': csrf,
        },
        body: JSON.stringify({ requestId: `spawn-${Math.random()}`, method, params }),
      });
      return (await response.json()) as Record<string, unknown>;
    };

    const opened = (await call('project.open', { path: projectDir })) as {
      result: { project: { projectId: string } };
    };
    const projectId = opened.result.project.projectId;
    const created = (await call('session.create', { projectId })) as {
      result: { session: { sessionId: string } };
    };
    const sessionId = created.result.session.sessionId;
    const prepared = (await call('session.stream.prepare', { projectId, sessionId })) as {
      result: { streamPath: string };
    };

    const frames: string[] = [];
    const response = await fetch(`${running.origin}${prepared.result.streamPath}`, {
      headers: { accept: 'text/event-stream', cookie: `kaiming_session=${cookie}` },
    });
    expect(response.status).toBe(200);
    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    const pump = (async () => {
      let buffered = '';
      for (;;) {
        const chunk = await reader?.read();
        if (chunk === undefined || chunk.done === true) return;
        buffered += decoder.decode(chunk.value, { stream: true });
        let boundary = buffered.indexOf('\n\n');
        while (boundary >= 0) {
          frames.push(buffered.slice(0, boundary));
          buffered = buffered.slice(boundary + 2);
          boundary = buffered.indexOf('\n\n');
        }
      }
    })();

    await call('session.input.submit', {
      projectId,
      sessionId,
      content: [{ type: 'text', text: '挑一个就绪待办，确认后启动。' }],
    });

    let pending: { interactionId: string; revision: number } | undefined;
    for (let attempt = 0; attempt < 200 && pending === undefined; attempt += 1) {
      const listed = (await call('interaction.list', { projectId, sessionId })) as {
        result?: { interactions?: Array<{ interactionId: string; revision: number }> };
      };
      const first = listed.result?.interactions?.[0];
      pending = first === undefined ? undefined : { interactionId: first.interactionId, revision: first.revision };
      if (pending === undefined) await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(pending).toBeDefined();
    if (pending === undefined) return;

    const answer = await call('interaction.respond', {
      projectId,
      chiefSessionId: sessionId,
      interactionId: pending.interactionId,
      expectedRevision: pending.revision,
      response: { confirmed: true },
    });
    expect(answer['error']).toBeUndefined();

    let sessions: Array<{ sessionId: string; currentTaskId: string | null }> = [];
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const listed = (await call('session.list', { projectId })) as {
        result?: { sessions?: Array<{ sessionId: string; currentTaskId: string | null }> };
      };
      sessions = listed.result?.sessions ?? [];
      if (sessions.some((session) => session.sessionId !== sessionId)) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const spawnedSessionId = sessions.find((session) => session.sessionId !== sessionId)?.sessionId ?? '';
    expect(spawnedSessionId).not.toBe('');
    // The submit now also publishes a session invalidation for the chief; name the spawned id so
    // this test still fails if the spawn notice itself is removed.
    expect(
      frames.some(
        (frame) => frame.includes('"entity":"session"') && frame.includes(`"id":"${spawnedSessionId}"`),
      ),
    ).toBe(true);

    await reader?.cancel();
    await pump;
    const source = sessions.find((session) => session.sessionId === sessionId);
    expect(source?.currentTaskId).toBeNull();
  }, 60_000);
});

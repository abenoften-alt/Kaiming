import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { I18nProvider } from '../src/v6/i18n/I18nProvider';
import { ProjectRail } from '../src/v6/shell/ProjectRail';
import type { RpcClient } from '../src/v6/data/rpc';
import { toSessionRow, type SessionListRow, type WorkspaceApi } from '../src/v6/data/useWorkspace';

function rail(workspaceState: 'branch_kept' | 'in_place', withCurrentTask = true): string {
  const workspace = {
    projectId: 'p-1',
    project: { projectId: 'p-1', realPath: '/repo', revision: 1, directoryExists: true, sessions: [] },
    projects: [{
      projectId: 'p-1',
      realPath: '/repo',
      revision: 1,
      directoryExists: true,
      sessionCount: 1,
      taskCount: 1,
      lastActivityAt: null,
      updatedAt: '2026-12-07T00:00:00Z',
      worktreeCount: 0,
      residualCount: 1,
    }],
    sessions: [{
      sessionId: 's-1',
      roleId: 'chief',
      revision: 1,
      title: 'PrepBridge',
      channel: null,
      archivedAt: null,
      activity: 'idle',
      updatedAt: '2026-12-07T00:00:00Z',
      currentTaskId: null,
      queuedInputs: 0,
      task: withCurrentTask ? {
        taskId: 't-1',
        goal: 'merge',
        phase: 'settle',
        status: 'completed',
        workspaceState,
        branchName: 'kaiming/t-1',
      } : null,
      worktree: { branchName: 'kaiming/t-1', workspaceState },
    }],
    hasMoreSessions: false,
    sessionId: 's-1',
    loading: false,
    openProject: async () => undefined,
    rebindProject: async () => undefined,
    selectSession: () => undefined,
    createSession: async () => null,
    loadMoreSessions: async () => undefined,
    refresh: async () => undefined,
    reloadProjects: async () => undefined,
    refreshSessions: async () => undefined,
    applySessionRename: () => undefined,
  } as unknown as WorkspaceApi;
  return renderToStaticMarkup(
    <I18nProvider locale="zh-CN" onLocale={() => undefined}>
      <ProjectRail
        rpc={{} as RpcClient}
        workspace={workspace}
        active="chat"
        onNavigate={() => undefined}
        onOpenProjectSwitcher={() => undefined}
      />
    </I18nProvider>,
  );
}

describe('session rail worktree marker', () => {
  it('shows the branch on a retained worktree session and not on an in-place task', () => {
    const retained = rail('branch_kept');
    expect(retained).toContain('data-testid="session-worktree"');
    expect(retained).toContain('kaiming/t-1');
    expect(retained).toContain('保留');
    expect(retained).toContain('活跃 Worktree');
    expect(retained).toContain('残留 1');

    const completed = rail('branch_kept', false);
    expect(completed).toContain('data-testid="session-worktree"');
    expect(completed).toContain('kaiming/t-1');

    const inPlace = rail('in_place');
    expect(inPlace).not.toContain('data-testid="session-worktree"');
  });
});


describe('session-list row mapping', () => {
  it('keeps the server worktree fact instead of dropping it in the client mapper', () => {
    const wire: SessionListRow = {
      sessionId: 's-1',
      roleId: 'chief',
      revision: 1,
      title: 'PrepBridge',
      channel: null,
      archivedAt: null,
      activity: 'idle',
      lastActivityAt: '2026-12-07T00:00:00Z',
      currentTaskId: null,
      task: null,
      worktree: { branchName: 'kaiming/t-1', workspaceState: 'branch_kept' },
      queuedInputs: 0,
    };
    expect(toSessionRow(wire).worktree).toEqual({
      branchName: 'kaiming/t-1',
      workspaceState: 'branch_kept',
    });
  });
});

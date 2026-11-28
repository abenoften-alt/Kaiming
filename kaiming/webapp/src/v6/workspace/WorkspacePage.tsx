import { useCallback, useEffect, useState } from 'react';
import type { RpcClient } from '../../api/rpc';
import { newRequestId } from '../../api/rpc';

interface WorkspaceTask {
  readonly taskId: string;
  readonly goal: string;
  readonly status: string;
  readonly phase: string;
  readonly revision: number;
  readonly branchName: string | null;
  readonly workspaceState: string;
  readonly sessionIds: readonly string[];
  readonly path?: string | null;
  readonly exists?: boolean;
  readonly ahead?: number | null;
  readonly behind?: number | null;
  readonly dirtyFiles?: number | null;
  readonly dirtyPaths?: readonly string[];
  readonly changedPaths?: readonly string[];
  readonly expected?: string;
  readonly removable?: boolean;
}

interface WorkspacesRead {
  readonly projectId: string;
  readonly git: boolean;
  readonly main: {
    readonly path: string;
    readonly branch: string | null;
    readonly dirtyFiles: number | null;
    readonly changedPaths: readonly string[];
    readonly tasks: readonly WorkspaceTask[];
  };
  readonly worktrees: readonly WorkspaceTask[];
  readonly residual: readonly WorkspaceTask[];
  readonly overlaps: readonly { readonly path: string; readonly taskIds: readonly string[] }[];
  readonly worktreeCount: number;
  readonly residualCount: number;
  readonly reclaimedCount: number;
}

export interface V6WorkspacePageProps {
  readonly rpc: RpcClient;
  readonly projectId: string;
  readonly onOpenSession: (sessionId: string) => void;
  readonly onOpenFiles: (taskId?: string) => void;
  readonly notify: (message: string, kind?: 'info' | 'success' | 'error') => void;
}

function expectedText(value: string | undefined): string {
  if (value === 'fast_forward') return '提交后直接收口';
  if (value === 'rebase') return 'main 已前移，需 rebase 后重验';
  if (value === 'keep_branch') return '主区不干净，保留分支收口';
  if (value === 'manual_merge') return '需要你手动合并';
  return '—';
}

export function V6WorkspacePage({ rpc, projectId, onOpenSession, onOpenFiles, notify }: V6WorkspacePageProps) {
  const [data, setData] = useState<WorkspacesRead | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cleaning, setCleaning] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<WorkspaceTask | null>(null);
  const [all, setAll] = useState(false);

  const reload = useCallback(async (): Promise<void> => {
    try {
      const read = await rpc.call<WorkspacesRead>('project.worktrees', { projectId });
      setData(read);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [rpc, projectId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const remove = async (task: WorkspaceTask): Promise<boolean> => {
    setCleaning(task.taskId);
    try {
      await rpc.call(
        'task.workspace.remove',
        { projectId, taskId: task.taskId, expectedRevision: task.revision },
        { requestId: newRequestId('workspace-remove') },
      );
      setConfirm(null);
      await reload();
      notify(`${task.taskId} 已清理；未合入分支保留`, 'success');
      return true;
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'error');
      return false;
    } finally {
      setCleaning(null);
    }
  };

  const cleanAll = async (): Promise<void> => {
    if (data === null) return;
    setAll(true);
    for (const task of data.residual) {
      await remove(task);
    }
    setAll(false);
  };

  const rows = data === null ? [] : [
    {
      key: 'main',
      branch: data.main.branch ?? 'main',
      path: data.main.path,
      tasks: data.main.tasks,
      ahead: 0,
      behind: 0,
      dirty: data.main.dirtyFiles,
      expected: '提交后直接收口',
      task: null as WorkspaceTask | null,
      residual: false,
    },
    ...data.worktrees.map((task) => ({
      key: task.taskId,
      branch: task.branchName ?? task.taskId,
      path: task.path ?? '',
      tasks: [task],
      ahead: task.ahead ?? null,
      behind: task.behind ?? null,
      dirty: task.dirtyFiles ?? null,
      expected: expectedText(task.expected),
      task,
      residual: false,
    })),
    ...data.residual.map((task) => ({
      key: `r-${task.taskId}`,
      branch: task.branchName ?? task.taskId,
      path: task.path ?? '工作区已回收 · 分支保留',
      tasks: [task],
      ahead: task.ahead ?? null,
      behind: task.behind ?? null,
      dirty: 0,
      expected: '需要你手动合并',
      task,
      residual: true,
    })),
  ];

  return (
    <section className="v6-page" data-testid="v6-workspace">
      <div className="v6-page-in">
        <div className="v6-page-head">
          <div>
            <h1>Git 工作区</h1>
            <div className="sub">
              main + {data?.worktreeCount ?? 0} 个 Worktree · 残留 {data?.residualCount ?? 0} · 已回收 {data?.reclaimedCount ?? 0}
            </div>
          </div>
          <span className="sp" />
          <span className="t12 f3">第二个同时进行的写 Task 自动开 Worktree，放在仓库外</span>
          <button type="button" className="btn sm" onClick={() => void reload()}>刷新</button>
        </div>
        {error !== null && <div className="v6-alert">{error}</div>}
        {data !== null && !data.git && <div className="v6-alert">这个项目不是 Git 仓库；只显示数据库里的 Task 与工作区记录。</div>}
        {data === null ? <div className="v6-lane-empty">读取中…</div> : (
          <>
            <div className="card" style={{ overflow: 'hidden' }}>
              <table className="v6-ws-table">
                <thead>
                  <tr><th /><th>工作区</th><th>谁在用</th><th>相对 main</th><th>未提交</th><th>收口时会怎样</th></tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.key}>
                      <td style={{ width: 26 }}><span className={`v6-status-dot ${row.residual ? 'dec' : row.key === 'main' ? 'idle' : 'run'}`} /></td>
                      <td>
                        <div className="row"><b className="branch">{row.key === 'main' ? 'main' : `⎇ ${row.branch}`}</b>{row.residual && <span className="tag">残留</span>}</div>
                        <div className="path ell">{row.path}</div>
                      </td>
                      <td>
                        {row.tasks.length === 0 && <span className="muted">无会话使用</span>}
                        {row.tasks.map((task) => (
                          <div key={task.taskId} className="row" style={{ marginBottom: 3 }}>
                            <span className="t13 ell">{task.goal}</span>
                            <span className="sp" />
                            {task.sessionIds[0] !== undefined && <button type="button" className="btn gh sm" onClick={() => onOpenSession(task.sessionIds[0] ?? '')}>会话</button>}
                          </div>
                        ))}
                      </td>
                      <td>
                        <div className="delta">
                          <span className={row.ahead !== null && row.ahead > 0 ? 'c-run' : ''}>↑{row.ahead ?? '—'}</span>{' '}
                          <span className={row.behind !== null && row.behind > 0 ? 'c-dec' : ''}>↓{row.behind ?? '—'}</span>
                        </div>
                        <div className="muted">{row.key === 'main' ? '基准' : row.tasks[0]?.status ?? ''}</div>
                      </td>
                      <td><div className={row.dirty !== null && row.dirty > 0 ? 'c-dec' : 'muted'}>{row.dirty === null ? '—' : `${row.dirty} 个`}</div></td>
                      <td>
                        <div className="t12">{row.expected}</div>
                        <div className="actions">
                          {row.task !== null && <button type="button" className="btn gh sm" onClick={() => onOpenFiles(row.task?.taskId)}>文件</button>}
                          {row.task !== null && row.task.removable === true && (
                            <button type="button" className="btn gh sm" onClick={() => setConfirm(row.task)}>清理</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {(data.residual.length > 0 || data.worktrees.length > 0) && (
              <div className="v6-ws-residual">
                残留 · {data.residual.length}
                <span className="sp" />
                {data.residual.length > 0 && (
                  <button type="button" className="btn sm" disabled={all} onClick={() => void cleanAll()}>{all ? '清理中…' : '清理全部残留'}</button>
                )}
              </div>
            )}

            <div className="v6-ws-cards">
              <div className="v6-ws-card">
                <div className="cap">跨工作区的文件重叠</div>
                {data.overlaps.length === 0 ? <div className="t13 f2">没有重叠。</div> : data.overlaps.map((overlap) => (
                  <div className="line" key={overlap.path}>
                    <span className="mono t12 ell">{overlap.path}</span>
                    <span className="sp" />
                    <span className="t12 f2">{overlap.taskIds.join(', ')} 都在改</span>
                  </div>
                ))}
                <div className="t12 f3" style={{ marginTop: 6 }}>只提醒，不拦截。</div>
              </div>
              <div className="v6-ws-card">
                <div className="cap">收口规则</div>
                <div className="line"><span className="c-run">●</span><span>main 没动且主区干净 → 快进合入，自动回收</span></div>
                <div className="line"><span className="c-dec">◆</span><span>main 已前移 → 拒绝收口，rebase 后重新验证</span></div>
                <div className="line"><span className="c-dec">◆</span><span>主区不干净 → 保留分支收口，等你合并</span></div>
              </div>
            </div>
          </>
        )}
      </div>

      {confirm !== null && (
        <div className="v6-modal-scrim" role="presentation" onClick={() => setConfirm(null)}>
          <div className="v6-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <div className="row"><h2 style={{ flex: 1 }}>清理 {confirm.branchName ?? confirm.taskId}？</h2><button type="button" className="btn gh ic sm" onClick={() => setConfirm(null)}>×</button></div>
            <div className="note">
              {confirm.status === 'cancelled' ? '这个 Task 已取消，' : '这个 Task 已结束，'}没有会话在用。清理会：
            </div>
            <div className="line" style={{ display: 'flex', gap: 8 }}><b>删除目录</b><span className="mono t12">{confirm.path}</span></div>
            {(confirm.dirtyFiles ?? 0) > 0 && (
              <div className="destructive" style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <b>丢弃其中 {confirm.dirtyFiles} 个未提交文件（不可恢复）</b>
                {(confirm.dirtyPaths ?? []).map((path) => <span key={path} className="mono t12">{path}</span>)}
              </div>
            )}
            <div className="line">保留分支 <span className="mono t12">{confirm.branchName}</span>，以后仍可查看历史报告</div>
            <div className="note">Task 未结束的工作区不能清理；未合入分支不会在这里删除。</div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setConfirm(null)}>取消</button>
              <button type="button" className="btn pri" disabled={cleaning !== null} onClick={() => { void remove(confirm); }}>{cleaning === confirm.taskId ? '清理中…' : '清理'}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

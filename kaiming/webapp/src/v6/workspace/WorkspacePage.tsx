import { useCallback, useEffect, useState } from 'react';
import type { CSSProperties, JSX, ReactNode } from 'react';
import { Api, RpcError, methods } from '../api';
import type { ProjectRow, StateKind, WorktreeRow, WorktreesView } from '../types';
import { Empty, ErrorNote, Icon, Loading, StateGlyph, phaseName } from '../ui';

/**
 * Git 工作区页（workbench-v6/10-workspace + 11-workspace-clean）。
 * 只读数据来自 project.worktrees；唯一的写操作是 task.workspace.remove，
 * 且只对 removable === true 且 Task 已终态（completed/cancelled）的行开放。
 */

type CleanTarget =
  | { kind: 'single'; row: WorktreeRow }
  | { kind: 'batch'; rows: WorktreeRow[] }
  | { kind: 'merge'; row: WorktreeRow };

export interface WorkspacePageProps {
  api: Api;
  project: ProjectRow;
  onChanged: () => void;
}

const CELL = (width: number): CSSProperties => ({ width, flex: 'none' });
const ROW_STYLE: CSSProperties = { padding: '14px 18px', gap: 16, borderBottom: '1px solid var(--ln)', alignItems: 'center' };

function canClean(row: WorktreeRow): boolean {
  return row.removable === true && (row.status === 'completed' || row.status === 'cancelled');
}

// project.worktrees 返回的 main.tasks 是每个 Task 的 usage 对象，但共享的 WorktreesView
// 类型仍声明为 string[]；在共享类型修正前先在本地重述真实形状。
type MainTask = Pick<WorktreeRow, 'goal' | 'phase' | 'status' | 'taskId'>;

function statusLabel(status: string): string {
  if (status === 'completed') return '已完成';
  if (status === 'cancelled') return '已取消';
  if (status === 'paused' || status === 'pausing') return '已暂停';
  return '进行中';
}

function statusGlyph(status: string): StateKind {
  if (status === 'completed') return 'done';
  if (status === 'cancelled') return 'decide';
  if (status === 'paused' || status === 'pausing') return 'wait';
  return 'run';
}


function aheadOf(row: WorktreeRow): number {
  return typeof row.ahead === 'number' && row.ahead > 0 ? row.ahead : 0;
}


function dirtyLabel(value: number | null): string {
  if (value === null) return '—';
  if (value === 0) return '无';
  return `${value} 个`;
}

function expectedInfo(expected: string): { text: string; cls: string } {
  switch (expected) {
    case 'fast_forward': return { text: '提交后直接收口', cls: 'f2' };
    case 'rebase': return { text: 'main 已前移，需 rebase 后重验', cls: 'c-dec' };
    case 'keep_branch': return { text: '不会自动合入，保留分支', cls: 'f2' };
    case 'manual_merge': return { text: '需要你手动合并', cls: 'f2' };
    default: return { text: expected === '' ? '—' : expected, cls: 'f2' };
  }
}

function errorText(error: unknown): string {
  if (error instanceof RpcError) return `${error.code}: ${error.message}`;
  if (error instanceof Error) return error.message;
  return String(error);
}

function cleanErrorText(error: unknown): string {
  if (error instanceof RpcError) {
    if (error.code === 'VERSION_CONFLICT') return 'Task 状态刚有变化，请刷新后重试。';
    if (error.code === 'WORKSPACE_BUSY') return '工作区目录正被占用（可能有进程在里面），关闭后重试。';
    if (error.code === 'INVALID_ARGUMENT') return '只有已结束（完成或取消）的 Task 才能清理工作区。';
    if (error.code === 'NOT_FOUND') return '找不到这个 Task，请刷新后重试。';
    return `${error.code}: ${error.message}`;
  }
  return errorText(error);
}

function RelativeCell({ row }: { row: WorktreeRow }): JSX.Element {
  const ahead = aheadOf(row);
  const behind = typeof row.behind === 'number' && row.behind > 0 ? row.behind : 0;
  if (ahead === 0 && behind === 0) {
    return <span className="mono t12 f2">与 main 一致</span>;
  }
  return (
    <span className="mono t12 f2">
      {ahead > 0 && <span>↑{ahead}</span>}
      {ahead > 0 && behind > 0 && ' '}
      {behind > 0 && <span className="c-dec">↓{behind}</span>}
    </span>
  );
}

function UsageCell({ title, sub }: { title: ReactNode; sub: ReactNode }): JSX.Element {
  return (
    <div className="col sp" style={{ gap: 2, minWidth: 0 }}>
      <span className="t13 ell">{title}</span>
      <span className="t12 f2 ell">{sub}</span>
    </div>
  );
}

function NameCell({ name, sub }: { name: string; sub: string }): JSX.Element {
  return (
    <div className="col" style={{ width: 250, flex: 'none', gap: 2, minWidth: 0 }}>
      <span className="b6 mono ell" style={{ fontSize: 13, color: 'var(--fg)' }}>{name}</span>
      <span className="mono t11 f2 ell">{sub}</span>
    </div>
  );
}

function TaskRow(props: {
  glyph: StateKind;
  name: string;
  nameSub: string;
  usageTitle: ReactNode;
  usageSub: ReactNode;
  rel: ReactNode;
  dirty: string;
  expectedText: string;
  expectedCls: string;
  actions: ReactNode;
  highlight?: boolean;
}): JSX.Element {
  return (
    <div className="row" style={{ ...ROW_STYLE, ...(props.highlight ? { background: 'var(--decbg)' } : {}) }}>
      <span style={{ width: 14, flex: 'none', display: 'flex', justifyContent: 'center' }}>
        <StateGlyph kind={props.glyph} size={14} />
      </span>
      <NameCell name={props.name} sub={props.nameSub} />
      <UsageCell title={props.usageTitle} sub={props.usageSub} />
      <span style={CELL(120)}>{props.rel}</span>
      <span className="t12 f2" style={CELL(80)}>{props.dirty}</span>
      <span className={`t12 ${props.expectedCls}`} style={CELL(190)}>{props.expectedText}</span>
      <div className="row" style={{ ...CELL(130), justifyContent: 'flex-end', gap: 6 }}>{props.actions}</div>
    </div>
  );
}

function TableHead(): JSX.Element {
  return (
    <div className="row" style={{ padding: '10px 18px', gap: 16, borderBottom: '1px solid var(--ln)' }}>
      <span style={{ width: 14, flex: 'none' }} />
      <span className="th" style={{ border: 0, padding: 0, width: 250, flex: 'none' }}>工作区</span>
      <span className="th" style={{ border: 0, padding: 0, flex: 1 }}>谁在用</span>
      <span className="th" style={{ border: 0, padding: 0, width: 120, flex: 'none' }}>相对 main</span>
      <span className="th" style={{ border: 0, padding: 0, width: 80, flex: 'none' }}>未提交</span>
      <span className="th" style={{ border: 0, padding: 0, width: 190, flex: 'none' }}>收口时会怎样</span>
      <span className="th" style={{ border: 0, padding: 0, width: 130, flex: 'none' }} />
    </div>
  );
}

export function WorkspacePage({ api, project, onChanged }: WorkspacePageProps): JSX.Element {
  const [view, setView] = useState<WorktreesView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [dialog, setDialog] = useState<CleanTarget | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const reload = useCallback((): void => setReloadKey((value) => value + 1), []);

  useEffect(() => {
    let alive = true;
    methods.worktrees(api, project.projectId)
      .then((next) => {
        if (!alive) return;
        setView(next);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (alive) setLoadError(errorText(error));
      });
    return () => { alive = false; };
  }, [api, project.projectId, reloadKey]);

  const openSingle = useCallback((row: WorktreeRow): void => {
    setDialogError(null);
    setDialog({ kind: 'single', row });
  }, []);

  const openBatch = useCallback((rows: WorktreeRow[]): void => {
    setDialogError(null);
    setDialog({ kind: 'batch', rows });
  }, []);

  const openMerge = useCallback((row: WorktreeRow): void => {
    setDialogError(null);
    setDialog({ kind: 'merge', row });
  }, []);

  const closeDialog = useCallback((): void => {
    if (!confirmBusy) setDialog(null);
  }, [confirmBusy]);

  const confirmSingle = useCallback(async (): Promise<void> => {
    if (dialog === null || dialog.kind !== 'single') return;
    const row = dialog.row;
    if (!canClean(row)) return;
    setConfirmBusy(true);
    setDialogError(null);
    try {
      const result = await methods.taskWorkspaceRemove(api, {
        projectId: project.projectId,
        taskId: row.taskId,
        expectedRevision: row.revision,
      });
      setDialog(null);
      reload();
      onChanged();
      if (result.branchName !== null) {
        setNotice(`分支 ${result.branchName} 保留在 Git 里；未合并的分支不会随清理删除，可在「残留」里继续处理。`);
      }
    } catch (error) {
      setDialogError(cleanErrorText(error));
    } finally {
      setConfirmBusy(false);
    }
  }, [api, dialog, onChanged, project.projectId, reload]);
  const confirmBatch = useCallback(async (): Promise<void> => {
    if (dialog === null || dialog.kind !== 'batch') return;
    const rows = dialog.rows.filter(canClean);
    if (rows.length === 0) return;
    setConfirmBusy(true);
    setDialogError(null);
    let cleaned = 0;
    let failure: string | null = null;
    for (const row of rows) {
      try {
        await methods.taskWorkspaceRemove(api, {
          projectId: project.projectId,
          taskId: row.taskId,
          expectedRevision: row.revision,
        });
        cleaned += 1;
        onChanged();
        reload();
      } catch (error) {
        failure = `清理 ${row.taskId} 失败：${cleanErrorText(error)}`;
        break;
      }
    }
    setConfirmBusy(false);
    if (failure !== null) {
      setDialogError(cleaned > 0 ? `已清理 ${cleaned} 个，${failure}` : failure);
      return;
    }
    setDialog(null);
    setNotice(`已清理 ${cleaned} 个残留工作区，分支默认保留。`);
  }, [api, dialog, onChanged, project.projectId, reload]);

  const mainTasks: MainTask[] = view === null ? [] : view.main.tasks;
  const mainTask = mainTasks[0];
  const branchLabels = new Map<string, string>();
  if (view !== null) {
    for (const task of mainTasks) branchLabels.set(task.taskId, `main（${task.taskId}）`);
    for (const row of [...view.worktrees, ...view.residual]) {
      branchLabels.set(row.taskId, `${row.branchName === null ? row.taskId : row.branchName.replace(/^kaiming\//, '')}（${row.taskId}）`);
    }
  }

  const residualCleanable = view === null ? [] : view.residual.filter(canClean);

  const renderDialog = (): JSX.Element | null => {
    if (dialog === null) return null;

    if (dialog.kind === 'merge') {
      const row = dialog.row;
      const branch = row.branchName ?? row.taskId;
      return (
        <div className="overlay" role="presentation" onClick={closeDialog}>
          <div
            className="modal col"
            role="dialog"
            aria-modal="true"
            aria-label="合并说明"
            style={{ width: 520, padding: '20px 22px', gap: 14 }}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="row">
              <span className="b6 t16 sp">合并说明 · {branch}</span>
              <button className="btn gh ic sm" aria-label="关闭" onClick={closeDialog}><Icon name="close" /></button>
            </div>
            <p className="t13 f2">
              {aheadOf(row) > 0
                ? <>这个分支领先 main {aheadOf(row)} 个提交，没有被自动合并。要收走它，需要你在终端手动处理：</>
                : '这个分支没有被自动合并。要收走它，需要你在终端手动处理：'}
            </p>
            <div className="pre">git checkout main{'\n'}git merge {branch}</div>
            <p className="t13 f2">如果不再需要这些改动，可以放弃分支（领先提交不可恢复）：</p>
            <div className="pre">git branch -D {branch}</div>
            <p className="t12 f3">这里的「清理」只回收工作区目录；合并或删除分支的操作在你的终端执行。</p>
            <div className="row" style={{ justifyContent: 'flex-end', paddingTop: 4 }}>
              <button className="btn" onClick={closeDialog}>知道了</button>
            </div>
          </div>
        </div>
      );
    }

    if (dialog.kind === 'batch') {
      const rows = dialog.rows.filter(canClean);
      const dirtyTotal = rows.reduce((sum, row) => sum + Math.max(row.dirtyFiles, 0), 0);
      return (
        <div className="overlay" role="presentation" onClick={closeDialog}>
          <div
            className="modal col"
            role="dialog"
            aria-modal="true"
            aria-label="清理全部残留"
            style={{ width: 520, padding: '20px 22px', gap: 14 }}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="row">
              <span className="b6 t16 sp">清理全部残留（{rows.length} 个）？</span>
              <button className="btn gh ic sm" aria-label="关闭" onClick={closeDialog}><Icon name="close" /></button>
            </div>
            <p className="t13 f2">这些残留工作区都没有会话在用，清理会逐个：</p>
            <div className="col" style={{ gap: 6 }}>
              <div className="row t13">
                <StateGlyph kind="done" size={13} />
                <span>删除各自的工作区目录</span>
              </div>
              <div className={`row t13${dirtyTotal > 0 ? ' c-bad' : ''}`}>
                <StateGlyph kind={dirtyTotal > 0 ? 'block' : 'done'} size={13} />
                <span>{dirtyTotal > 0 ? `丢弃其中共 ${dirtyTotal} 个未提交文件（不可恢复）` : '都没有未提交的文件'}</span>
              </div>
              <div className="row t13">
                <StateGlyph kind="idle" size={13} />
                <span>默认保留分支，以后仍可查看历史报告</span>
              </div>
            </div>
            <div className="col card" style={{ padding: '10px 12px', gap: 8 }}>
              {rows.map((row) => (
                <div className="row t13" key={row.taskId}>
                  <StateGlyph kind={statusGlyph(row.status)} size={13} />
                  <span className="mono b5 sp ell">{row.branchName ?? row.taskId}</span>
                  <span className="t12 f3">
                    {row.taskId} · {statusLabel(row.status)}{row.dirtyFiles > 0 ? ` · ${row.dirtyFiles} 个未提交` : ''}
                  </span>
                </div>
              ))}
            </div>
            {dialogError !== null && <ErrorNote>{dialogError}</ErrorNote>}
            <div className="row" style={{ paddingTop: 4 }}>
              <span className="t12 f3 sp">Task 未结束的工作区不能清理</span>
              <button className="btn" onClick={closeDialog} disabled={confirmBusy}>取消</button>
              <button className="btn danger" onClick={() => void confirmBatch()} disabled={confirmBusy || rows.length === 0} data-testid="workspace-clean-all-confirm">
                {confirmBusy ? '清理中…' : '全部清理'}
              </button>
            </div>
          </div>
        </div>
      );
    }

    const row = dialog.row;
    const branch = row.branchName;
    const hasDir = row.path !== null && row.path !== '' && row.exists;
    const ahead = aheadOf(row);
    return (
      <div className="overlay" role="presentation" onClick={closeDialog}>
        <div
          className="modal col"
          role="dialog"
          aria-modal="true"
          aria-label="清理工作区"
          style={{ width: 520, padding: '20px 22px', gap: 14 }}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="row">
            <span className="b6 t16 sp">清理 {branch ?? row.taskId}？</span>
            <button className="btn gh ic sm" aria-label="关闭" onClick={closeDialog}><Icon name="close" /></button>
          </div>
          <p className="t13 f2">
            {row.taskId} {statusLabel(row.status)}，不再有会话在这个 Worktree 里工作。清理会：
          </p>
          <div className="col" style={{ gap: 6 }}>
            <div className="row t13">
              <StateGlyph kind={hasDir ? 'done' : 'idle'} size={13} />
              <span>
                {hasDir
                  ? <>删除目录 <span className="mono" style={{ fontSize: 12 }}>{row.path}</span></>
                  : '工作区目录已回收，没有目录可删'}
              </span>
            </div>
            <div className={`row t13${row.dirtyFiles > 0 ? ' c-bad' : ''}`}>
              <StateGlyph kind={row.dirtyFiles > 0 ? 'block' : 'done'} size={13} />
              <span>
                {row.dirtyFiles > 0
                  ? `丢弃其中 ${row.dirtyFiles} 个未提交文件（不可恢复）`
                  : '没有未提交的文件'}
              </span>
            </div>
            {branch !== null && (
              row.workspaceState === 'merged' ? (
                <div className="row t13">
                  <StateGlyph kind="done" size={13} />
                  <span>分支 <span className="mono" style={{ fontSize: 12 }}>{branch}</span> 已合入 main，清理时会一并删除</span>
                </div>
              ) : (
                <div className="row t13">
                  <StateGlyph kind="idle" size={13} />
                  <span>
                    默认保留分支 <span className="mono" style={{ fontSize: 12 }}>{branch}</span>
                    {ahead > 0 ? `（领先 main ${ahead} 个提交，未合并）` : ''}，以后仍可查看历史报告
                  </span>
                </div>
              )
            )}
          </div>
          {dialogError !== null && <ErrorNote>{dialogError}</ErrorNote>}
          <div className="row" style={{ paddingTop: 4 }}>
            <span className="t12 f3 sp">Task 未结束的工作区不能清理</span>
            <button className="btn" onClick={closeDialog} disabled={confirmBusy}>取消</button>
            <button className="btn danger" onClick={() => void confirmSingle()} disabled={confirmBusy || !canClean(row)} data-testid="workspace-clean-confirm">
              {confirmBusy ? '清理中…' : '清理'}
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="page" data-testid="v6-workspace">
      <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
        <span className="t20 b6">Git 工作区</span>
        {view !== null && (
          <span className="t13 f2">
            main + {view.worktreeCount} 个 Worktree · 残留 {view.residualCount} · 已回收 {view.reclaimedCount}
          </span>
        )}
        <span className="sp" />
        <button className="btn sm" onClick={reload} data-testid="workspace-refresh">刷新</button>
        <span className="t12 f3">第二个同时进行的写 Task 自动开 Worktree，放在仓库外</span>
      </div>

      {loadError !== null && <ErrorNote>{loadError}</ErrorNote>}

      {notice !== null && (
        <div className="row card" style={{ padding: '10px 14px', gap: 8 }}>
          <StateGlyph kind="done" size={13} />
          <span className="t13 sp">{notice}</span>
          <button className="btn gh ic sm" aria-label="关闭提示" onClick={() => setNotice(null)}><Icon name="close" /></button>
        </div>
      )}

      {view === null && loadError === null && <Loading label="读取工作区…" />}

      {view !== null && !view.git && (
        <Empty title="这个项目不是 Git 仓库" detail="工作区页需要 Git 仓库；把项目换到 Git 目录后再看。" />
      )}

      {view !== null && view.git && (
        <>
          <div className="card" style={{ overflow: 'hidden' }}>
            <TableHead />

            <TaskRow
              glyph={mainTasks.length > 0 ? 'run' : 'idle'}
              name={view.main.branch ?? 'main'}
              nameSub={view.main.path}
              usageTitle={
                mainTask !== undefined
                  ? `${mainTask.goal} · ${mainTask.taskId}`
                  : '没有 Task 在 main 上工作'
              }
              usageSub={
                mainTask !== undefined
                  ? `${phaseName(mainTask.phase)} · ${statusLabel(mainTask.status)}${mainTasks.length > 1 ? ` · 共 ${mainTasks.length} 个 Task` : ''}`
                  : '主区空闲'
              }
              rel={<span className="mono t12 f2">基准</span>}
              dirty={dirtyLabel(view.main.dirtyFiles)}
              expectedText="提交后直接收口"
              expectedCls="f2"
              actions={<span />}
            />

            {view.worktrees.map((row) => {
              const info = expectedInfo(row.expected);
              return (
                <TaskRow
                  key={row.taskId}
                  glyph={statusGlyph(row.status)}
                  name={row.branchName === null ? row.taskId : `⎇ ${row.branchName}`}
                  nameSub={row.path === null || row.path === '' ? '工作区目录已回收' : row.exists ? row.path : '目录缺失'}
                  usageTitle={`${row.goal} · ${row.taskId}`}
                  usageSub={`${phaseName(row.phase)} · ${statusLabel(row.status)}`}
                  rel={<RelativeCell row={row} />}
                  dirty={dirtyLabel(row.dirtyFiles)}
                  expectedText={info.text}
                  expectedCls={info.cls}
                  actions={
                    canClean(row) ? (
                      <button className="btn sm" onClick={() => openSingle(row)} data-testid="workspace-clean">清理</button>
                    ) : (
                      <span className="t11 f3">Task 未结束，不能清理</span>
                    )
                  }
                />
              );
            })}

            {view.residual.length > 0 && (
              <div className="row t12 b6 c-dec" style={{ padding: '10px 18px 6px', gap: 8, borderBottom: '1px solid var(--ln)' }}>
                <span>残留 · {view.residualCount}</span>
                <span className="sp" />
                <button className="btn sm" onClick={() => openBatch(view.residual)} disabled={residualCleanable.length === 0} data-testid="workspace-clean-all">
                  清理全部残留
                </button>
              </div>
            )}

            {view.residual.map((row) => {
              const info = expectedInfo(row.expected);
              return (
                <TaskRow
                  key={row.taskId}
                  glyph={statusGlyph(row.status)}
                  name={row.branchName === null ? row.taskId : `⎇ ${row.branchName}`}
                  nameSub={row.path !== null && row.exists ? row.path : '工作区已回收 · 分支保留'}
                  usageTitle={`无会话使用 · ${row.taskId} ${statusLabel(row.status)}`}
                  usageSub={aheadOf(row) > 0 ? `领先 main ${aheadOf(row)} 个提交，未合并` : '分支按规则保留'}
                  rel={<RelativeCell row={row} />}
                  dirty="—"
                  expectedText={info.text}
                  expectedCls={info.cls}
                  highlight
                  actions={
                    <>
                      <button className="btn sm" onClick={() => openMerge(row)}>合并说明</button>
                      {canClean(row) && (
                        <button className="btn sm" onClick={() => openSingle(row)} data-testid="workspace-clean">清理</button>
                      )}
                    </>
                  }
                />
              );
            })}

            <div className="row t12 f3" style={{ padding: '12px 18px', gap: 8 }}>
              <Icon name="right" />
              <span>已合并并回收 · {view.reclaimedCount}</span>
            </div>
          </div>

          <div className="row" style={{ gap: 16, alignItems: 'stretch' }}>
            <div className="col card sp" style={{ padding: 16, gap: 8, minWidth: 0 }}>
              <span className="b6">跨工作区的文件重叠</span>
              {view.overlaps.length === 0 ? (
                <span className="t13 f3">目前没有跨工作区同时修改的文件。</span>
              ) : (
                view.overlaps.map((overlap) => {
                  const labels = overlap.taskIds
                    .map((taskId) => branchLabels.get(taskId))
                    .filter((label): label is string => label !== undefined);
                  return (
                    <div className="row t13" key={overlap.path}>
                      <StateGlyph kind="decide" size={13} />
                      <span className="mono sp ell" style={{ fontSize: 12 }}>{overlap.path}</span>
                      <span className="t12 f2 ell">{labels.length > 0 ? `${labels.join(' 与 ')} 都在改` : '多个 Task 都在改'}</span>
                    </div>
                  );
                })
              )}
              <span className="t12 f3">只提醒，不拦截。</span>
            </div>
            <div className="col card sp" style={{ padding: 16, gap: 6, minWidth: 0 }}>
              <span className="b6">收口规则</span>
              <div className="row t13">
                <StateGlyph kind="done" size={13} />
                <span>main 没动且主区干净 → 快进合入，自动回收</span>
              </div>
              <div className="row t13">
                <StateGlyph kind="decide" size={13} />
                <span>main 已前移 → 拒绝收口，rebase 后重新验证</span>
              </div>
              <div className="row t13">
                <StateGlyph kind="idle" size={13} />
                <span>主区不干净 → 保留分支收口，等你合并</span>
              </div>
            </div>
          </div>
        </>
      )}

      {renderDialog()}
    </div>
  );
}

import { useCallback, useEffect, useRef, useState, type JSX, type ReactNode } from 'react';
import { RpcClient } from '../data/rpc';
import { toast } from '../data/toast';
import { Icon, StateGlyph, type GlyphKind } from '../design/Icon';
import { phaseLabel, taskStatusLabel } from '../chat/labels';
import '../files/pages.css';

/**
 * The Git workspace page is a read-only projection of `project.worktrees` plus one explicit write:
 * `task.workspace.remove` for a terminal Task. The read runs when the page opens, when the user
 * asks, and after a removal - never on a timer. Paths, counts, ahead/behind, dirty state and the
 * expected landing come from the server; the page does not run git itself.
 *
 * Visual authority: workbench-v6/10-workspace.html and 11-workspace-clean.html.
 */

interface TaskUsage {
  readonly taskId: string;
  readonly goal: string;
  readonly status: string;
  readonly phase: string;
  readonly revision: number;
  readonly branchName: string | null;
  readonly workspaceState: string;
  readonly sessionIds: readonly string[];
}

interface WorktreeRow extends TaskUsage {
  readonly path: string;
  readonly exists: boolean;
  readonly ahead: number | null;
  readonly behind: number | null;
  readonly dirtyFiles: number | null;
  readonly dirtyPaths: readonly string[];
  readonly changedPaths: readonly string[];
  readonly expected: string;
  readonly removable: boolean;
}

interface ResidualRow extends TaskUsage {
  readonly path: string | null;
  readonly exists: boolean;
  readonly ahead: number | null;
  readonly behind: number | null;
  readonly dirtyFiles: number | null;
  readonly dirtyPaths: readonly string[];
  readonly changedPaths: readonly string[];
  readonly expected: string;
  readonly removable: boolean;
}

interface MainInfo {
  readonly path: string;
  readonly branch: string | null;
  readonly dirtyFiles: number | null;
  readonly dirtyPaths: readonly string[];
  readonly changedPaths: readonly string[];
  readonly tasks: readonly TaskUsage[];
}

interface Overlap {
  readonly path: string;
  readonly taskIds: readonly string[];
}

interface WorktreesView {
  readonly projectId: string;
  readonly git: boolean;
  readonly main: MainInfo;
  readonly worktrees: readonly WorktreeRow[];
  readonly residual: readonly ResidualRow[];
  readonly overlaps: readonly Overlap[];
  readonly worktreeCount: number;
  readonly residualCount: number;
  readonly reclaimedCount: number;
}

type CleanupTarget = WorktreeRow | ResidualRow;

const EXPECTED_ATTENTION: Readonly<Record<string, true>> = { rebase: true, keep_branch: true };

const EXPECTED_LABEL: Readonly<Record<string, string>> = {
  fast_forward: '提交后直接收口',
  rebase: 'main 已前移，需 rebase 后重验',
  keep_branch: '保留分支收口，需手动合并',
  manual_merge: '需要你手动合并',
};

export function WorkspacePage({
  rpc,
  projectId,
  onNavigate,
}: {
  rpc: RpcClient;
  projectId: string;
  onNavigate: (path: string) => void;
}): JSX.Element {
  const [view, setView] = useState<WorktreesView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<CleanupTarget[] | null>(null);
  const [mergeTarget, setMergeTarget] = useState<CleanupTarget | null>(null);

  const load = useCallback(async (): Promise<void> => {
    if (projectId === '') {
      setView(null);
      setLoading(false);
      setError('尚未打开项目');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const read = await rpc.call<WorktreesView>('project.worktrees', { projectId });
      setView(read);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setLoading(false);
    }
  }, [projectId, rpc]);

  useEffect(() => {
    void load();
  }, [load]);

  const openChat = (): void => onNavigate(`/v6?project=${encodeURIComponent(projectId)}`);
  const openFiles = (taskId: string | null): void => {
    const query = new URLSearchParams();
    query.set('project', projectId);
    if (taskId !== null) query.set('task', taskId);
    onNavigate(`/v6/files?${query.toString()}`);
  };

  const removableResidual = view?.residual.filter(canRemoveWorktree) ?? [];

  const title = (
    <div className="ws-head">
      <span className="t20 b6">Git 工作区</span>
      {view !== null && (
        <span className="t13 f2">
          main + {view.worktreeCount} 个 Worktree · 残留 {view.residualCount} · 已回收 {view.reclaimedCount}
        </span>
      )}
      <span className="sp" />
      <button
        type="button"
        className="btn sm"
        disabled={loading}
        onClick={() => void load()}
        title="重新读取 Git 事实（不做轮询）"
      >
        <Icon name="refresh" size={12} />
        {loading && view !== null ? '读取中…' : '刷新'}
      </button>
      <span className="ws-head-note">第二个同时进行的写 Task 自动开 Worktree，放在仓库外</span>
    </div>
  );

  if (view === null && loading) {
    return (
      <main className="ws-page col sp" data-testid="v6-workspace">
        {title}
        <div className="ws-loading">正在读取 main、Worktree 与 git 状态…</div>
      </main>
    );
  }

  if (view === null) {
    return (
      <main className="ws-page col sp" data-testid="v6-workspace">
        {title}
        <div className="ws-error-card">
          <StateGlyph kind="block" />
          <span className="sp">{error ?? '工作区读取失败'}</span>
          <button type="button" className="btn sm" onClick={() => void load()}>重试</button>
        </div>
      </main>
    );
  }

  const firstMainTask = view.main.tasks[0];
  const mainGlyph: GlyphKind = firstMainTask === undefined ? 'idle' : glyphOf(firstMainTask.status);
  const labels = new Map<string, string>();
  for (const task of view.main.tasks) labels.set(task.taskId, 'main');
  for (const row of [...view.worktrees, ...view.residual]) {
    labels.set(row.taskId, row.branchName === null ? row.taskId : `⎇ ${row.branchName}`);
  }

  return (
    <main className="ws-page col sp" data-testid="v6-workspace">
      {title}
      {!view.git && (
        <div className="ws-error-card" style={{ background: 'var(--decbg)', color: 'var(--dec)' }}>
          <StateGlyph kind="decide" />
          <span className="sp">该目录不是 Git 仓库；main、Worktree 与 ahead/behind 都不可用，Task 工作区记录仍按数据库显示。</span>
        </div>
      )}
      {error !== null && (
        <div className="ws-error-card">
          <StateGlyph kind="block" />
          <span className="sp">刷新失败：{error}</span>
          <button type="button" className="btn sm" onClick={() => void load()}>重试</button>
        </div>
      )}

      <div className="ws-card">
        <div className="ws-table-head" aria-hidden="true">
          <span className="ws-h-cell ws-h-glyph" />
          <span className="ws-h-cell ws-h-name">工作区</span>
          <span className="ws-h-cell ws-h-who">谁在用</span>
          <span className="ws-h-cell ws-h-rel">相对 main</span>
          <span className="ws-h-cell ws-h-dirty">未提交</span>
          <span className="ws-h-cell ws-h-expected">收口时会怎样</span>
          <span className="ws-h-cell ws-h-actions" />
        </div>

        <div className="ws-row" data-testid="workspace-main">
          <span className="ws-glyph"><StateGlyph kind={mainGlyph} /></span>
          <div className="ws-name">
            <span className="ws-branch">{view.main.branch ?? 'main'}</span>
            <span className="ws-path" title={view.main.path}>{view.main.path}</span>
          </div>
          <div className="ws-who">
            {view.main.tasks.length === 0 ? (
              <>
                <span className="t13">空闲 · 无 Task 在用</span>
                <span className="t12 f2">main 上没有被未结束 Task 占用</span>
              </>
            ) : (
              view.main.tasks.map((task) => (
                <div key={task.taskId} className="col" style={{ gap: 1 }}>
                  <span className="t13">{task.goal} · <span className="mono">{task.taskId}</span></span>
                  <span className="t12 f2">{phaseLabel(task.phase)} · {taskStatusLabel(task.status)}</span>
                </div>
              ))
            )}
          </div>
          <div className="ws-meta">
            <span className="ws-rel">{view.git ? '基准' : '—'}</span>
            <span className="ws-dirty" title={dirtyTitle(view.main.dirtyFiles, view.main.dirtyPaths)}>
              {dirtyLabel(view.main.dirtyFiles)}
            </span>
            <span className="ws-expected f2">{view.git ? '基准分支' : '不是 Git 仓库'}</span>
          </div>
          <div className="ws-actions">
            {view.main.tasks.length > 0 && <button type="button" className="btn sm" onClick={openChat} title="打开当前项目对话">会话</button>}
            <button type="button" className="btn sm" onClick={() => openFiles(null)}>文件</button>
          </div>
        </div>

        {view.worktrees.length === 0 && view.residual.length === 0 && (
          <div className="ws-empty-card">没有活跃的 Worktree。第二个同时进行的写 Task 才会把工作区放到仓库外。</div>
        )}

        {view.worktrees.map((row) => (
          <WorktreeLine
            key={row.taskId}
            row={row}
            onOpenChat={openChat}
            onOpenFiles={() => openFiles(row.taskId)}
            onCleanup={() => setDialog([row])}
            onMerge={() => setMergeTarget(row)}
          />
        ))}

        {view.residualCount > 0 && (
          <div className="ws-residual-head">
            <span>残留 · {view.residualCount}</span>
            <span className="sp" />
            <button
              type="button"
              className="btn sm"
              disabled={removableResidual.length === 0}
              title={
                removableResidual.length === 0
                  ? '没有可移除的工作区目录；已回收的残留只保留分支'
                  : `移除 ${removableResidual.length} 个仍存在的工作区目录（分支保留）`
              }
              onClick={() => setDialog(view.residual.filter(canRemoveWorktree))}
            >
              清理全部残留
            </button>
          </div>
        )}

        {view.residual.map((row) => (
          <ResidualLine
            key={row.taskId}
            row={row}
            onCleanup={() => setDialog([row])}
            onMerge={() => setMergeTarget(row)}
          />
        ))}

        <div className="ws-footer">
          <Icon name="chevron" size={12} />
          <span>已合并并回收 · {view.reclaimedCount}</span>
        </div>
      </div>

      <div className="ws-bottom">
        <section className="card ws-panel" aria-label="跨工作区的文件重叠">
          <span className="ws-panel-title">跨工作区的文件重叠</span>
          {view.overlaps.length === 0 && <span className="t13 f3">暂无重叠文件。</span>}
          {view.overlaps.map((overlap) => {
            const names = overlap.taskIds.map((taskId) => labels.get(taskId) ?? taskId);
            return (
              <div key={overlap.path} className="ws-overlap-row">
                <StateGlyph kind="decide" />
                <span className="ws-overlap-path" title={overlap.path}>{overlap.path}</span>
                <span className="t12 f2" style={{ maxWidth: '50%' }}>
                  {names.join(' 与 ')} 都在改（{overlap.taskIds.join('、')}）
                </span>
              </div>
            );
          })}
          <span className="t12 f3">只提醒，不拦截。服务端只比较 Worktree/残留的变更路径，main 未提交文件不在重叠表里。</span>
        </section>

        <section className="card ws-panel" aria-label="收口规则">
          <span className="ws-panel-title">收口规则</span>
          <div className="ws-rule">
            <StateGlyph kind="done" />
            <span>main 没动且主区干净 → 快进合入，自动回收</span>
          </div>
          <div className="ws-rule">
            <StateGlyph kind="decide" />
            <span>main 已前移 → 拒绝收口，rebase 后重新验证</span>
          </div>
          <div className="ws-rule">
            <StateGlyph kind="wait" />
            <span>主区不干净 → 保留分支收口，等你合并</span>
          </div>
        </section>
      </div>

      {dialog !== null && (
        <CleanupDialog
          rows={dialog.filter(canRemoveWorktree)}
          projectId={projectId}
          rpc={rpc}
          onClose={() => setDialog(null)}
          onDone={async () => {
            setDialog(null);
            await load();
          }}
        />
      )}
      {mergeTarget !== null && (
        <MergeDialog row={mergeTarget} onClose={() => setMergeTarget(null)} />
      )}
    </main>
  );
}

/* ---------------------------------------------------------------- Rows */

function WorktreeLine({
  row,
  onOpenChat,
  onOpenFiles,
  onCleanup,
  onMerge,
}: {
  row: WorktreeRow;
  onOpenChat: () => void;
  onOpenFiles: () => void;
  onCleanup: () => void;
  onMerge: () => void;
}): JSX.Element {
  const branch = row.branchName === null ? row.taskId : `⎇ ${row.branchName}`;
  const canRemove = canRemoveWorktree(row);
  return (
    <div className="ws-row" data-testid="workspace-worktree">
      <span className="ws-glyph"><StateGlyph kind={glyphOf(row.status)} /></span>
      <div className="ws-name">
        <span className="ws-branch" title={branch}>{branch}</span>
        <span className="ws-path" title={row.path}>
          {row.path === '' ? '—' : row.path}
          {!row.exists ? '（目录已不存在）' : ''}
        </span>
      </div>
      <div className="ws-who">
        <span className="t13">{row.goal} · <span className="mono">{row.taskId}</span></span>
        <span className="t12 f2">{phaseLabel(row.phase)} · {taskStatusLabel(row.status)}</span>
      </div>
      <div className="ws-meta">
        <span className="ws-rel"><RelativeMarks ahead={row.ahead} behind={row.behind} /></span>
        <span className="ws-dirty" title={dirtyTitle(row.dirtyFiles, row.dirtyPaths)}>
          {row.exists ? dirtyLabel(row.dirtyFiles) : '—'}
        </span>
        <span className={`ws-expected${EXPECTED_ATTENTION[row.expected] === true ? ' c-dec' : ' f2'}`}>
          {EXPECTED_LABEL[row.expected] ?? row.expected}
        </span>
      </div>
      <div className="ws-actions">
        <button type="button" className="btn sm" onClick={onOpenChat} title="打开当前项目对话">会话</button>
        <button type="button" className="btn sm" onClick={onOpenFiles} title="在此 Worktree 中查看文件">文件</button>
        {canRemove && <button type="button" className="btn sm" onClick={onCleanup}>清理</button>}
        {row.removable && !canRemove && <button type="button" className="btn sm" onClick={onMerge} title="工作区不能由这个接口移除，分支与记录仍保留">合并说明</button>}
      </div>
    </div>
  );
}

function ResidualLine({
  row,
  onCleanup,
  onMerge,
}: {
  row: ResidualRow;
  onCleanup: () => void;
  onMerge: () => void;
}): JSX.Element {
  const branch = row.branchName === null ? row.taskId : `⎇ ${row.branchName}`;
  const canRemove = canRemoveWorktree(row);
  return (
    <div className="ws-row residual" data-testid="workspace-residual">
      <span className="ws-glyph"><StateGlyph kind="decide" /></span>
      <div className="ws-name">
        <span className="ws-branch" title={branch}>{branch}</span>
        <span className="ws-path" title={row.path ?? ''}>
          {row.path !== null && row.exists ? row.path : '工作区已回收 · 分支保留'}
        </span>
      </div>
      <div className="ws-who">
        <span className="t13">无会话使用 · <span className="mono">{row.taskId}</span> {taskStatusLabel(row.status)}</span>
        <span className="t12 f2">{row.goal}</span>
      </div>
      <div className="ws-meta">
        <span className="ws-rel"><RelativeMarks ahead={row.ahead} behind={row.behind} /></span>
        <span className="ws-dirty" title={dirtyTitle(row.dirtyFiles, row.dirtyPaths)}>
          {row.exists ? dirtyLabel(row.dirtyFiles) : '—'}
        </span>
        <span className={`ws-expected${EXPECTED_ATTENTION[row.expected] === true ? ' c-dec' : ' f2'}`}>
          {EXPECTED_LABEL[row.expected] ?? row.expected}
        </span>
      </div>
      <div className="ws-actions">
        {canRemove ? (
          <button type="button" className="btn sm" onClick={onCleanup}>清理</button>
        ) : (
          <button type="button" className="btn sm" onClick={onMerge}>合并说明</button>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Dialogs */

function CleanupDialog({
  rows,
  projectId,
  rpc,
  onClose,
  onDone,
}: {
  rows: CleanupTarget[];
  projectId: string;
  rpc: RpcClient;
  onClose: () => void;
  onDone: () => Promise<void>;
}): JSX.Element {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const removable = rows.filter(canRemoveWorktree);
  const blockedByDirty = rows.some((row) => row.dirtyFiles === null || row.dirtyFiles > 0);

  const confirm = async (): Promise<void> => {
    if (busy) return;
    if (removable.length === 0) {
      setError('只有终态 Task 的工作区可以清理；这些 Task 仍在运行。');
      return;
    }
    setBusy(true);
    setError(null);
    const failures: string[] = [];
    let removed = 0;
    for (const row of removable) {
      try {
        // The only write on this page: the server re-checks the terminal status and revision.
        await rpc.call('task.workspace.remove', {
          projectId,
          taskId: row.taskId,
          expectedRevision: row.revision,
        });
        removed += 1;
      } catch (cause) {
        failures.push(`${row.taskId}：${messageOf(cause)}`);
      }
    }
    await onDone();
    if (failures.length === 0) {
      toast(`已清理 ${removed} 个工作区`, 'success');
    } else {
      toast(`已清理 ${removed} 个，失败 ${failures.length} 个：${failures.join('；')}`, 'error');
    }
  };

  const single = rows.length === 1 ? rows[0] : undefined;
  const heading = single === undefined
    ? `清理 ${rows.length} 个残留工作区？`
    : `清理 ${single.branchName === null ? single.taskId : `⎇ ${single.branchName}`}？`;

  return (
    <Modal label="清理工作区" locked={busy} onClose={onClose}>
      <div className="row">
        <span className="ws-dialog-title sp">{heading}</span>
        <button type="button" className="btn gh ic sm" aria-label="关闭" disabled={busy} onClick={onClose}>
          <Icon name="close" size={14} />
        </button>
      </div>
      <p className="t13 f2">
        {rows.length === 1
          ? `${single?.taskId ?? ''} ${single === undefined ? '' : taskStatusLabel(single.status)}，这个 Worktree 没有会话在用。清理会：`
          : '这些残留 Worktree 都没有会话在用。清理会：'}
      </p>
      <div className="ws-dialog-facts">
        {rows.map((row) => (
          <div key={row.taskId} className="ws-target-section">
            {rows.length > 1 && (
              <span className="mono t12 f2">{row.branchName === null ? row.taskId : `⎇ ${row.branchName}`}</span>
            )}
            <div className="ws-dialog-line">
              {row.path !== null && row.exists ? (
                <>
                  <StateGlyph kind="done" />
                  <span>删除目录 <span className="mono">{row.path}</span></span>
                </>
              ) : (
                <>
                  <StateGlyph kind="wait" />
                  <span>工作区目录已回收，没有目录需要删除。</span>
                </>
              )}
            </div>
            {row.path !== null && row.exists && row.dirtyFiles !== null && row.dirtyFiles > 0 && (
              <>
                <div className="ws-dialog-line c-bad">
                  <StateGlyph kind="block" />
                  <span>有 {row.dirtyFiles} 个未提交/未跟踪文件；服务端会拒绝清理，本次操作不会丢弃它们</span>
                </div>
                <div className="ws-dirty-list" aria-label={`${row.taskId} 未提交文件`}>
                  {row.dirtyPaths.length === 0 ? 'git 返回了未提交计数，但没有给出路径。' : row.dirtyPaths.join('\n')}
                </div>
              </>
            )}
            {row.path !== null && row.exists && row.dirtyFiles === 0 && (
              <div className="ws-dialog-line">
                <StateGlyph kind="done" />
                <span>服务端报告的未提交文件为 0 个。</span>
              </div>
            )}
            {row.path !== null && row.exists && row.dirtyFiles === null && (
              <div className="ws-dialog-line c-dec">
                <StateGlyph kind="decide" />
                <span>未提交状态未知（git status 读取失败）；不要在不清楚内容时清理。</span>
              </div>
            )}
            <div className="ws-dialog-line">
              <StateGlyph kind="plan" />
              {row.branchName === null ? (
                <span>没有可保留的分支。</span>
              ) : row.workspaceState === 'merged' ? (
                <span>服务端会删除已合并分支 <span className="mono">{row.branchName}</span>。</span>
              ) : (
                <span>
                  默认保留分支 <span className="mono">{row.branchName}</span>
                  {row.ahead !== null && row.ahead > 0 ? `（领先 main ${row.ahead} 个提交，未合并）` : ''}
                  ，以后仍可查看历史报告。
                </span>
              )}
            </div>
            {row.path !== null && row.exists && row.dirtyFiles !== null && row.dirtyFiles > 0 && (
              <span className="t12 f3">先提交、备份或手动处理这些文件；服务端会拒绝清理有未提交内容的目录。</span>
            )}
          </div>
        ))}
      </div>
      <span className="t12 f3">
        本对话框没有“删除分支”选项：`task.workspace.remove` 没有该参数，未合入分支始终保留。
      </span>
      {error !== null && <span className="err t12">{error}</span>}
      <div className="ws-dialog-actions">
        <span className="ws-dialog-note">{blockedByDirty ? '有未提交文件或未提交状态未知时不能清理。' : 'Task 未结束的工作区不能清理。'}</span>
        <button type="button" className="btn" disabled={busy} onClick={onClose}>取消</button>
        <button
          type="button"
          className="btn ws-danger"
          disabled={busy || removable.length === 0 || blockedByDirty}
          onClick={() => void confirm()}
        >
          {busy ? '清理中…' : '清理'}
        </button>
      </div>
    </Modal>
  );
}

function MergeDialog({ row, onClose }: { row: CleanupTarget; onClose: () => void }): JSX.Element {
  return (
    <Modal label="合并说明" onClose={onClose}>
      <div className="row">
        <span className="ws-dialog-title sp">合并说明 · {row.taskId}</span>
        <button type="button" className="btn gh ic sm" aria-label="关闭" onClick={onClose}>
          <Icon name="close" size={14} />
        </button>
      </div>
      <div className="ws-dialog-facts">
        <div className="ws-dialog-line">
          <StateGlyph kind="plan" />
          <span>分支 <span className="mono">{row.branchName ?? '—'}</span> 仍在仓库中；工作区目录
            {row.path !== null && row.exists ? <span className="mono"> {row.path} </span> : '已回收'}
            {row.path === null ? '（没有路径记录）' : ''}。
          </span>
        </div>
        <div className="ws-dialog-line">
          <StateGlyph kind={row.behind !== null && row.behind > 0 ? 'decide' : 'done'} />
          <span><RelativeMarks ahead={row.ahead} behind={row.behind} /> · {EXPECTED_LABEL[row.expected] ?? row.expected}</span>
        </div>
        <div className="ws-dialog-line">
          <StateGlyph kind="wait" />
          <span>合并在仓库主区完成，查看器不执行 git 命令；这里的结论与收口规则只根据服务端读到的 git 事实。</span>
        </div>
        <div className="ws-dialog-block">
          <span className="t12 f2">变更文件 · {row.changedPaths.length}</span>
          <div className="ws-dirty-list">
            {row.changedPaths.length === 0 ? '没有相对 baseline 的变更路径记录。' : row.changedPaths.join('\n')}
          </div>
        </div>
      </div>
      <div className="ws-dialog-actions">
        <span className="ws-dialog-note">只提醒，不拦截。</span>
        <button type="button" className="btn" onClick={onClose}>关闭</button>
      </div>
    </Modal>
  );
}

function Modal({
  label,
  locked = false,
  onClose,
  children,
}: {
  label: string;
  locked?: boolean;
  onClose: () => void;
  children: ReactNode;
}): JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = ref.current;
    if (root === null) return;
    const focusable = (): HTMLElement[] =>
      Array.from(root.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter((element) => element.tabIndex >= 0);
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (!locked) {
          event.preventDefault();
          onClose();
        }
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (items.length === 0) {
        event.preventDefault();
        root.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (first === undefined || last === undefined) return;
      if (event.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    if (!root.contains(document.activeElement)) focusable()[0]?.focus();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [locked, onClose]);

  return (
    <div className="dialog-backdrop ws-dialog-backdrop" onClick={() => { if (!locked) onClose(); }}>
      <div
        className="dialog ws-dialog"
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

function canRemoveWorktree(row: CleanupTarget): boolean {
  return (row.status === 'completed' || row.status === 'cancelled') &&
    row.removable &&
    row.exists &&
    row.path !== null &&
    row.path !== '' &&
    row.branchName !== null &&
    row.workspaceState !== 'removed';
}
function glyphOf(status: string): GlyphKind {
  if (status === 'completed') return 'done';
  if (status === 'cancelled' || status === 'failed') return 'block';
  if (status === 'waiting') return 'decide';
  if (status === 'paused' || status === 'pausing' || status === 'cancelling') return 'wait';
  return 'run';
}


function dirtyLabel(files: number | null): string {
  if (files === null) return '—';
  if (files === 0) return '0 个';
  return `${files} 个`;
}

function dirtyTitle(files: number | null, paths: readonly string[]): string {
  if (files === null) return '未提交状态未知';
  if (files === 0) return '服务端报告的未提交或未跟踪文件为 0 个';
  return `未提交或未跟踪文件：\n${paths.join('\n')}`;
}

function RelativeMarks({ ahead, behind }: { ahead: number | null; behind: number | null }): JSX.Element {
  if (ahead === null || behind === null) return <>—</>;
  const aheadText = ahead !== null && ahead > 0 ? `↑${ahead}` : '';
  const behindText = behind !== null && behind > 0 ? `↓${behind}` : '';
  if (aheadText === '' && behindText === '') return <>同步</>;
  return (
    <>
      {aheadText}
      {aheadText !== '' && behindText !== '' ? ' ' : ''}
      {behindText !== '' && <span className="c-dec">{behindText}</span>}
    </>
  );
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

import { useCallback, useEffect, useRef, useState, type JSX, type ReactNode } from 'react';
import { RpcClient } from '../data/rpc';
import { toast } from '../data/toast';
import { Icon, StateGlyph, type GlyphKind } from '../design/Icon';
import { phaseLabel, taskStatusLabel } from '../chat/labels';
import { useI18n } from '../i18n/I18nProvider';
import type { Translate } from '../i18n/I18nProvider';
import '../files/pages.css';

/**
 * The Git workspace page is a read-only projection of `project.worktrees` plus explicit writes:
 * `task.workspace.mergePreview` / `task.workspace.merge` for retained branches and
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

interface MergePreviewView {
  readonly branchName: string;
  readonly baseBranch: string;
  readonly baseCommit: string;
  readonly branchTip: string;
  readonly mainHead: string;
  readonly mainBranch: string | null;
  readonly mainDetached: boolean;
  readonly mainTrackedClean: boolean;
  readonly mainAheadCount: number;
  readonly branchAheadCount: number;
  readonly emptyBranch: boolean;
  readonly alreadyMerged: boolean;
  readonly canCleanMerge: boolean;
  readonly conflictFiles: readonly string[];
  readonly bothModifiedFiles: readonly string[];
  readonly worktreeDirty: boolean | null;
  readonly backlogIssues: readonly { readonly line: number; readonly excerpt: string; readonly reason: string; readonly id?: string }[];
}

interface MergeMainFacts {
  readonly dirtyPaths: readonly string[];
  readonly tasks: readonly {
    readonly taskId: string;
    readonly goal: string;
    readonly status: string;
    readonly phase: string;
  }[];
}

interface MergePreviewResponse {
  readonly task: {
    readonly taskId: string;
    readonly revision: number;
    readonly status: string;
    readonly workspaceState: string;
    readonly branchName: string;
    readonly baseBranch: string;
    readonly baseCommit: string;
    readonly worktreeRoot: string | null;
  };
  readonly preview: MergePreviewView;
  readonly main?: MergeMainFacts;
}

type CleanupTarget = WorktreeRow | ResidualRow;

const EXPECTED_ATTENTION: Readonly<Record<string, true>> = { rebase: true, keep_branch: true };

function expectedLabel(expected: string, t: Translate): string {
  switch (expected) {
    case 'fast_forward':
      return t('workspace.expected.fastForward');
    case 'rebase':
      return t('workspace.expected.rebase');
    case 'keep_branch':
      return t('workspace.expected.keepBranch');
    case 'manual_merge':
      return t('workspace.expected.manualMerge');
    default:
      return expected;
  }
}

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
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<CleanupTarget[] | null>(null);
  const [mergeTarget, setMergeTarget] = useState<CleanupTarget | null>(null);

  const load = useCallback(async (): Promise<void> => {
    if (projectId === '') {
      setView(null);
      setLoading(false);
      setError(t('workspace.noProject'));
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
  }, [projectId, rpc, t]);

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
      <span className="t20 b6">{t('workspace.title')}</span>
      {view !== null && (
        <span className="t13 f2">
          {t('workspace.meta', { worktrees: view.worktreeCount, residual: view.residualCount, reclaimed: view.reclaimedCount })}
        </span>
      )}
      <span className="sp" />
      <button
        type="button"
        className="btn sm"
        disabled={loading}
        onClick={() => void load()}
        title={t('workspace.refreshTitle')}
      >
        <Icon name="refresh" size={12} />
        {loading && view !== null ? t('common.reading') : t('workspace.refresh')}
      </button>
      <span className="ws-head-note">{t('workspace.headNote')}</span>
    </div>
  );

  if (view === null && loading) {
    return (
      <main className="ws-page col sp" data-testid="v6-workspace">
        {title}
        <div className="ws-loading">{t('workspace.loading')}</div>
      </main>
    );
  }

  if (view === null) {
    return (
      <main className="ws-page col sp" data-testid="v6-workspace">
        {title}
        <div className="ws-error-card">
          <StateGlyph kind="block" />
          <span className="sp">{error ?? t('workspace.loadFailed')}</span>
          <button type="button" className="btn sm" onClick={() => void load()}>{t('common.retry')}</button>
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
          <span className="sp">{t('workspace.notGit')}</span>
        </div>
      )}
      {error !== null && (
        <div className="ws-error-card">
          <StateGlyph kind="block" />
          <span className="sp">{t('workspace.refreshFailed', { reason: error })}</span>
          <button type="button" className="btn sm" onClick={() => void load()}>{t('common.retry')}</button>
        </div>
      )}

      <div className="ws-card">
        <div className="ws-table-head" aria-hidden="true">
          <span className="ws-h-cell ws-h-glyph" />
          <span className="ws-h-cell ws-h-name">{t('workspace.col.workspace')}</span>
          <span className="ws-h-cell ws-h-who">{t('workspace.col.who')}</span>
          <span className="ws-h-cell ws-h-rel">{t('workspace.col.relative')}</span>
          <span className="ws-h-cell ws-h-dirty">{t('workspace.col.dirty')}</span>
          <span className="ws-h-cell ws-h-expected">{t('workspace.col.expected')}</span>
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
                <span className="t13">{t('workspace.mainIdle')}</span>
                <span className="t12 f2">{t('workspace.mainIdleNote')}</span>
              </>
            ) : (
              view.main.tasks.map((task) => (
                <div key={task.taskId} className="col" style={{ gap: 1 }}>
                  <span className="t13">{task.goal} · <span className="mono">{task.taskId}</span></span>
                  <span className="t12 f2">{phaseLabel(task.phase, t)} · {taskStatusLabel(task.status, t)}</span>
                </div>
              ))
            )}
          </div>
          <div className="ws-meta">
            <span className="ws-rel">{view.git ? t('workspace.main.baseline') : '—'}</span>
            <span className="ws-dirty" title={dirtyTitle(view.main.dirtyFiles, view.main.dirtyPaths, t)}>
              {dirtyLabel(view.main.dirtyFiles, t)}
            </span>
            <span className="ws-expected f2">{view.git ? t('workspace.main.baselineBranch') : t('workspace.notGitShort')}</span>
          </div>
          <div className="ws-actions">
            {view.main.tasks.length > 0 && <button type="button" className="btn sm" onClick={openChat} title={t('workspace.openChatTitle')}>{t('workspace.session')}</button>}
            <button type="button" className="btn sm" onClick={() => openFiles(null)}>{t('workspace.files')}</button>
          </div>
        </div>

        {view.worktrees.length === 0 && view.residual.length === 0 && (
          <div className="ws-empty-card">{t('workspace.empty')}</div>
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
            <span>{t('workspace.residualHead', { count: view.residualCount })}</span>
            <span className="sp" />
            <button
              type="button"
              className="btn sm"
              disabled={removableResidual.length === 0}
              title={
                removableResidual.length === 0
                  ? t('workspace.cleanAllDisabledTitle')
                  : t('workspace.cleanAllTitle', { count: removableResidual.length })
              }
              onClick={() => setDialog(view.residual.filter(canRemoveWorktree))}
            >
              {t('workspace.cleanAll')}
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
          <span>{t('workspace.reclaimed', { count: view.reclaimedCount })}</span>
        </div>
      </div>

      <div className="ws-bottom">
        <section className="card ws-panel" aria-label={t('workspace.overlap.title')}>
          <span className="ws-panel-title">{t('workspace.overlap.title')}</span>
          {view.overlaps.length === 0 && <span className="t13 f3">{t('workspace.overlap.empty')}</span>}
          {view.overlaps.map((overlap) => {
            const names = overlap.taskIds.map((taskId) => labels.get(taskId) ?? taskId);
            return (
              <div key={overlap.path} className="ws-overlap-row">
                <StateGlyph kind="decide" />
                <span className="ws-overlap-path" title={overlap.path}>{overlap.path}</span>
                <span className="t12 f2" style={{ maxWidth: '50%' }}>
                  {t('workspace.overlap.row', { names: names.join(t('workspace.join.and')), taskIds: overlap.taskIds.join(t('workspace.join.list')) })}
                </span>
              </div>
            );
          })}
          <span className="t12 f3">{t('workspace.overlap.hint')}</span>
        </section>

        <section className="card ws-panel" aria-label={t('workspace.rules.aria')}>
          <span className="ws-panel-title">{t('workspace.rules.title')}</span>
          <div className="ws-rule">
            <StateGlyph kind="done" />
            <span>{t('workspace.rules.fastForward')}</span>
          </div>
          <div className="ws-rule">
            <StateGlyph kind="decide" />
            <span>{t('workspace.rules.rebase')}</span>
          </div>
          <div className="ws-rule">
            <StateGlyph kind="wait" />
            <span>{t('workspace.rules.keepBranch')}</span>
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
        <MergeDialog
          row={mergeTarget}
          projectId={projectId}
          rpc={rpc}
          onNavigate={onNavigate}
          onClose={() => setMergeTarget(null)}
          onDone={async () => {
            setMergeTarget(null);
            await load();
          }}
        />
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
  const { t } = useI18n();
  const branch = row.branchName === null ? row.taskId : `⎇ ${row.branchName}`;
  const canRemove = canRemoveWorktree(row);
  return (
    <div className="ws-row" data-testid="workspace-worktree">
      <span className="ws-glyph"><StateGlyph kind={glyphOf(row.status)} /></span>
      <div className="ws-name">
        <span className="ws-branch" title={branch}>{branch}</span>
        <span className="ws-path" title={row.path}>
          {row.path === '' ? '—' : row.path}
          {!row.exists ? t('workspace.dirGoneSuffix') : ''}
        </span>
      </div>
      <div className="ws-who">
        <span className="t13">{row.goal} · <span className="mono">{row.taskId}</span></span>
        <span className="t12 f2">{phaseLabel(row.phase, t)} · {taskStatusLabel(row.status, t)}</span>
      </div>
      <div className="ws-meta">
        <span className="ws-rel"><RelativeMarks ahead={row.ahead} behind={row.behind} /></span>
        <span className="ws-dirty" title={dirtyTitle(row.dirtyFiles, row.dirtyPaths, t)}>
          {row.exists ? dirtyLabel(row.dirtyFiles, t) : '—'}
        </span>
        <span className={`ws-expected${EXPECTED_ATTENTION[row.expected] === true ? ' c-dec' : ' f2'}`}>
          {expectedLabel(row.expected, t)}
        </span>
      </div>
      <div className="ws-actions">
        <button type="button" className="btn sm" onClick={onOpenChat} title={t('workspace.openChatTitle')}>{t('workspace.session')}</button>
        <button type="button" className="btn sm" onClick={onOpenFiles} title={t('workspace.filesInWorktreeTitle')}>{t('workspace.files')}</button>
        {canRemove && <button type="button" className="btn sm" onClick={onCleanup}>{t('workspace.clean')}</button>}
        {row.removable && !canRemove && <button type="button" className="btn sm" onClick={onMerge} title={t('workspace.mergeNoteTitle')}>{t('workspace.mergeNote')}</button>}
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
  const { t } = useI18n();
  const branch = row.branchName === null ? row.taskId : `⎇ ${row.branchName}`;
  const canRemove = canRemoveWorktree(row);
  return (
    <div className="ws-row residual" data-testid="workspace-residual">
      <span className="ws-glyph"><StateGlyph kind="decide" /></span>
      <div className="ws-name">
        <span className="ws-branch" title={branch}>{branch}</span>
        <span className="ws-path" title={row.path ?? ''}>
          {row.path !== null && row.exists ? row.path : t('workspace.residualReclaimed')}
        </span>
      </div>
      <div className="ws-who">
        <span className="t13">{t('workspace.noSessionPrefix')}<span className="mono">{row.taskId}</span> {taskStatusLabel(row.status, t)}</span>
        <span className="t12 f2">{row.goal}</span>
      </div>
      <div className="ws-meta">
        <span className="ws-rel"><RelativeMarks ahead={row.ahead} behind={row.behind} /></span>
        <span className="ws-dirty" title={dirtyTitle(row.dirtyFiles, row.dirtyPaths, t)}>
          {row.exists ? dirtyLabel(row.dirtyFiles, t) : '—'}
        </span>
        <span className={`ws-expected${EXPECTED_ATTENTION[row.expected] === true ? ' c-dec' : ' f2'}`}>
          {expectedLabel(row.expected, t)}
        </span>
      </div>
      <div className="ws-actions">
        {row.status === 'completed' && row.workspaceState === 'branch_kept' && row.branchName !== null && (
          <button type="button" className="btn sm" onClick={onMerge}>{t('workspace.merge.action')}</button>
        )}
        {canRemove && (
          <button type="button" className="btn sm" onClick={onCleanup}>{t('workspace.clean')}</button>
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
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const removable = rows.filter(canRemoveWorktree);
  const blockedByDirty = rows.some((row) => row.dirtyFiles === null || row.dirtyFiles > 0);

  const confirm = async (): Promise<void> => {
    if (busy) return;
    if (removable.length === 0) {
      setError(t('workspace.cleanDialog.notTerminal'));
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
        failures.push(`${row.taskId}: ${messageOf(cause)}`);
      }
    }
    await onDone();
    if (failures.length === 0) {
      toast(t('workspace.toast.cleaned', { count: removed }), 'success');
    } else {
      toast(t('workspace.toast.cleanedPartial', { removed, failed: failures.length, reasons: failures.join(t('workspace.errorJoin')) }), 'error');
    }
  };

  const single = rows.length === 1 ? rows[0] : undefined;
  const heading = single === undefined
    ? t('workspace.clean.headingMany', { count: rows.length })
    : t('workspace.clean.headingOne', { branch: single.branchName === null ? single.taskId : `⎇ ${single.branchName}` });

  return (
    <Modal label={t('workspace.clean.dialogLabel')} locked={busy} onClose={onClose}>
      <div className="row">
        <span className="ws-dialog-title sp">{heading}</span>
        <button type="button" className="btn gh ic sm" aria-label={t('common.close')} disabled={busy} onClick={onClose}>
          <Icon name="close" size={14} />
        </button>
      </div>
      <p className="t13 f2">
        {rows.length === 1
          ? t('workspace.clean.singleIntro', { taskId: single?.taskId ?? '', status: single === undefined ? '' : taskStatusLabel(single.status, t) })
          : t('workspace.clean.manyIntro')}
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
                  <span>{t('workspace.clean.deleteDirPrefix')}<span className="mono">{row.path}</span></span>
                </>
              ) : (
                <>
                  <StateGlyph kind="wait" />
                  <span>{t('workspace.clean.dirGone')}</span>
                </>
              )}
            </div>
            {row.path !== null && row.exists && row.dirtyFiles !== null && row.dirtyFiles > 0 && (
              <>
                <div className="ws-dialog-line c-bad">
                  <StateGlyph kind="block" />
                  <span>{t('workspace.clean.dirtyWarning', { count: row.dirtyFiles })}</span>
                </div>
                <div className="ws-dirty-list" aria-label={t('workspace.clean.dirtyAria', { taskId: row.taskId })}>
                  {row.dirtyPaths.length === 0 ? t('workspace.clean.dirtyNoPaths') : row.dirtyPaths.join('\n')}
                </div>
              </>
            )}
            {row.path !== null && row.exists && row.dirtyFiles === 0 && (
              <div className="ws-dialog-line">
                <StateGlyph kind="done" />
                <span>{t('workspace.clean.dirtyZero')}</span>
              </div>
            )}
            {row.path !== null && row.exists && row.dirtyFiles === null && (
              <div className="ws-dialog-line c-dec">
                <StateGlyph kind="decide" />
                <span>{t('workspace.clean.dirtyUnknown')}</span>
              </div>
            )}
            <div className="ws-dialog-line">
              <StateGlyph kind="plan" />
              {row.branchName === null ? (
                <span>{t('workspace.clean.noBranch')}</span>
              ) : row.workspaceState === 'merged' ? (
                <span>{t('workspace.clean.mergedBranch', { branch: row.branchName })}</span>
              ) : (
                <span>
                  {t('workspace.clean.keepBranchPrefix')}<span className="mono">{row.branchName}</span>
                  {row.ahead !== null && row.ahead > 0 ? t('workspace.clean.keepBranchAheadSuffix', { count: row.ahead }) : ''}
                  {t('workspace.clean.keepBranchTail')}
                </span>
              )}
            </div>
            {row.path !== null && row.exists && row.dirtyFiles !== null && row.dirtyFiles > 0 && (
              <span className="t12 f3">{t('workspace.clean.commitHint')}</span>
            )}
          </div>
        ))}
      </div>
      <span className="t12 f3">
        {t('workspace.clean.noDeleteBranchNote')}
      </span>
      {error !== null && <span className="err t12">{error}</span>}
      <div className="ws-dialog-actions">
        <span className="ws-dialog-note">{blockedByDirty ? t('workspace.clean.blockedDirty') : t('workspace.clean.blockedRunning')}</span>
        <button type="button" className="btn" disabled={busy} onClick={onClose}>{t('common.cancel')}</button>
        <button
          type="button"
          className="btn ws-danger"
          disabled={busy || removable.length === 0 || blockedByDirty}
          onClick={() => void confirm()}
        >
          {busy ? t('workspace.clean.busy') : t('workspace.clean')}
        </button>
      </div>
    </Modal>
  );
}

function MergeDialog({
  row,
  projectId,
  rpc,
  onNavigate,
  onClose,
  onDone,
}: {
  row: CleanupTarget;
  projectId: string;
  rpc: RpcClient;
  onNavigate: (path: string) => void;
  onClose: () => void;
  onDone: () => Promise<void>;
}): JSX.Element {
  const { t } = useI18n();
  const [preview, setPreview] = useState<MergePreviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const directory = row.path !== null && row.exists ? row.path : t('workspace.merge.dirReclaimed');

  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    setError(null);
    rpc.call('task.workspace.mergePreview', { projectId, taskId: row.taskId })
      .then((value) => {
        if (!cancelled) setPreview(value as MergePreviewResponse);
      })
      .catch((cause) => {
        if (!cancelled) setError(messageOf(cause));
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, row.taskId, rpc]);

  const facts = preview?.preview;
  const onBaseBranch = facts !== undefined && facts.mainBranch === facts.baseBranch;
  const worktreeUsable = facts === undefined || facts.worktreeDirty !== true;
  const canHostMerge = facts !== undefined && worktreeUsable && !facts.emptyBranch && onBaseBranch && facts.canCleanMerge && facts.mainTrackedClean;
  const canStartAi = facts !== undefined && worktreeUsable && !facts.emptyBranch && onBaseBranch && facts.mainTrackedClean && (!facts.canCleanMerge || facts.conflictFiles.length > 0 || facts.backlogIssues.length > 0);
  const mergeDisabledReason = facts === undefined
    ? undefined
    : facts.worktreeDirty === true
      ? t('workspace.merge.worktreeDirty')
      : facts.emptyBranch
        ? t('workspace.merge.emptyBranch')
        : !onBaseBranch
          ? t('workspace.merge.wrongBranch', {
              expected: facts.baseBranch,
              actual: facts.mainBranch ?? 'detached',
            })
          : !facts.mainTrackedClean
            ? t('workspace.merge.mainDirty')
            : t('workspace.merge.needsAi');

  const mergeNow = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await rpc.call('task.workspace.merge', {
        projectId,
        taskId: row.taskId,
        expectedRevision: preview?.task.revision ?? row.revision,
        ...(facts === undefined ? {} : { expectedMainHead: facts.mainHead, expectedTip: facts.branchTip }),
      });
      toast(t('workspace.merge.toastMerged'), 'success');
      await onDone();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const startAi = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await rpc.call('task.workspace.mergeSession', {
        projectId,
        taskId: row.taskId,
        expectedRevision: preview?.task.revision ?? row.revision,
      }) as { readonly sessionId: string };
      toast(t('workspace.merge.toastSession'), 'success');
      onNavigate(chatHrefFor(projectId, result.sessionId));
      onClose();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const showMerge = facts?.alreadyMerged === true;
  return (
    <Modal label={t('workspace.merge.title', { id: row.taskId })} onClose={onClose}>
      <div className="row">
        <span className="ws-dialog-title sp">{t('workspace.merge.title', { id: row.taskId })}</span>
        <button type="button" className="btn gh ic sm" aria-label={t('common.close')} onClick={onClose}>
          <Icon name="close" size={14} />
        </button>
      </div>
      <div className="ws-dialog-facts">
        <div className="ws-dialog-line">
          <StateGlyph kind="plan" />
          <span>
            {t('workspace.merge.branchStill', { branch: row.branchName ?? '—', dir: directory })}
            {row.path === null ? t('workspace.merge.noPathRecord') : ''}
          </span>
        </div>
        {facts === undefined && preview === null && error === null && (
          <div className="ws-dialog-line"><StateGlyph kind="wait" /><span>{t('workspace.merge.loading')}</span></div>
        )}
        {facts !== undefined && (
          <>
            <div className="ws-dialog-line">
              <StateGlyph kind={facts.mainTrackedClean ? 'done' : 'block'} />
              <span>
                {facts.mainTrackedClean ? t('workspace.merge.mainClean') : t('workspace.merge.mainDirty')}
                {' · '}
                {t('workspace.merge.mainAhead', { count: facts.mainAheadCount })}
                {' · '}
                {t('workspace.merge.branchAhead', { count: facts.branchAheadCount })}
              </span>
            </div>
            {facts.worktreeDirty === true && (
              <div className="ws-dialog-line">
                <StateGlyph kind="block" />
                <span>{t('workspace.merge.worktreeDirty')}</span>
              </div>
            )}
            <div className="ws-dialog-line">
              <StateGlyph kind={onBaseBranch ? 'done' : 'block'} />
              <span>
                {onBaseBranch
                  ? t('workspace.merge.onBase', { branch: facts.baseBranch })
                  : t('workspace.merge.wrongBranch', { expected: facts.baseBranch, actual: facts.mainBranch ?? 'detached' })}
              </span>
            </div>
            {preview?.main !== undefined && (preview.main.dirtyPaths.length > 0 || preview.main.tasks.length > 0) && (
              <>
                {preview.main.tasks.length > 0 && (
                  <div className="ws-dialog-block">
                    <span className="t12 f2">
                      {t('workspace.merge.mainOccupied', { count: preview.main.tasks.length })}
                    </span>
                    {preview.main.tasks.map((task) => (
                      <div key={task.taskId} className="t12">
                        {task.goal} · {taskStatusLabel(task.status, t)} · {task.taskId}
                      </div>
                    ))}
                  </div>
                )}
                {preview.main.dirtyPaths.length > 0 && (
                  <div className="ws-dialog-block">
                    <span className="t12 f2">
                      {t('workspace.merge.mainDirtyPaths', { count: preview.main.dirtyPaths.length })}
                    </span>
                    <div className="ws-dirty-list">{preview.main.dirtyPaths.join('\n')}</div>
                  </div>
                )}
              </>
            )}
            {facts.emptyBranch && (
              <div className="ws-dialog-line">
                <StateGlyph kind="block" />
                <span>{t('workspace.merge.emptyBranch')}</span>
              </div>
            )}
            <div className="ws-dialog-line">
              <StateGlyph kind={facts.alreadyMerged ? 'done' : facts.canCleanMerge ? 'done' : 'decide'} />
              <span>
                {facts.alreadyMerged
                  ? t('workspace.merge.alreadyMerged')
                  : facts.canCleanMerge
                    ? t('workspace.merge.canClean')
                    : t('workspace.merge.needsAi')}
              </span>
            </div>
            {facts.conflictFiles.length > 0 && (
              <div className="ws-dialog-block">
                <span className="t12 f2">{t('workspace.merge.conflictFiles', { count: facts.conflictFiles.length })}</span>
                <div className="ws-dirty-list">{facts.conflictFiles.join('\n')}</div>
              </div>
            )}
            {facts.bothModifiedFiles.length > 0 && (
              <div className="ws-dialog-block">
                <span className="t12 f2">{t('workspace.merge.bothModified', { count: facts.bothModifiedFiles.length })}</span>
                <div className="ws-dirty-list">{facts.bothModifiedFiles.join('\n')}</div>
              </div>
            )}
            {facts.backlogIssues.length > 0 && (
              <div className="ws-dialog-block">
                <span className="t12 f2">{t('workspace.merge.backlogIssues', { count: facts.backlogIssues.length })}</span>
                <div className="ws-dirty-list">
                  {facts.backlogIssues.map((issue) => `${String(issue.line)}: ${issue.reason}`).join('\n')}
                </div>
              </div>
            )}
          </>
        )}
        <div className="ws-dialog-line">
          <StateGlyph kind="wait" />
          <span>{t('workspace.merge.rulesHint')}</span>
        </div>
        <div className="ws-dialog-block">
          <span className="t12 f2">{t('workspace.merge.changed', { count: row.changedPaths.length })}</span>
          <div className="ws-dirty-list">
            {row.changedPaths.length === 0 ? t('workspace.merge.noChanges') : row.changedPaths.join('\n')}
          </div>
        </div>
      </div>
      {error !== null && <span className="err t12">{error}</span>}
      <div className="ws-dialog-actions">
        <span className="ws-dialog-note">{t('workspace.merge.reminder')}</span>
        <button type="button" className="btn" disabled={busy} onClick={onClose}>{t('common.cancel')}</button>
        {canHostMerge && (
          <button type="button" className="btn ws-danger" disabled={busy} onClick={() => void mergeNow()}>
            {busy ? t('workspace.merge.busy') : showMerge ? t('workspace.merge.cleanupAction') : t('workspace.merge.action')}
          </button>
        )}
        {canStartAi && !canHostMerge && (
          <button type="button" className="btn" disabled={busy} onClick={() => void startAi()}>
            {busy ? t('workspace.merge.busy') : t('workspace.merge.aiAction')}
          </button>
        )}
        {!canHostMerge && !canStartAi && facts !== undefined && (
          <button
            type="button"
            className="btn"
            disabled
            title={mergeDisabledReason}
          >
            {t('workspace.merge.action')}
          </button>
        )}
      </div>
    </Modal>
  );
}

function chatHrefFor(projectId: string, sessionId: string): string {
  const params = new URLSearchParams();
  if (projectId !== '') params.set('project', projectId);
  if (sessionId !== '') params.set('session', sessionId);
  return `/v6${params.toString() === '' ? '' : `?${params.toString()}`}`;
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
    (
      (row.exists && row.path !== null && row.path !== '') ||
      (row.branchName !== null && !row.exists)
    );
}
function glyphOf(status: string): GlyphKind {
  if (status === 'completed') return 'done';
  if (status === 'cancelled' || status === 'failed') return 'block';
  if (status === 'waiting') return 'decide';
  if (status === 'paused' || status === 'pausing' || status === 'cancelling') return 'wait';
  return 'run';
}


function dirtyLabel(files: number | null, t: Translate): string {
  if (files === null) return '—';
  return t('workspace.dirty.count', { count: files });
}

function dirtyTitle(files: number | null, paths: readonly string[], t: Translate): string {
  if (files === null) return t('workspace.dirty.unknownTitle');
  if (files === 0) return t('workspace.dirty.zeroTitle');
  return t('workspace.dirty.title', { paths: paths.join('\n') });
}

function RelativeMarks({ ahead, behind }: { ahead: number | null; behind: number | null }): JSX.Element {
  const { t } = useI18n();
  if (ahead === null || behind === null) return <>—</>;
  const aheadText = ahead !== null && ahead > 0 ? `↑${ahead}` : '';
  const behindText = behind !== null && behind > 0 ? `↓${behind}` : '';
  if (aheadText === '' && behindText === '') return <>{t('workspace.relative.synced')}</>;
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

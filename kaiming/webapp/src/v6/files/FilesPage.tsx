import { useEffect, useState } from 'react';
import type { RpcClient } from '../../api/rpc';
import { FileViewer } from '../../files/FileViewer';
import { downloadUrl } from '../../files/paths';
import type { V6Route } from '../routes';
import { useI18n } from '../../i18n/I18nProvider';

interface WorktreeView {
  readonly taskId: string;
  readonly goal: string;
  readonly branchName: string | null;
  readonly workspaceState: string;
  readonly path: string | null;
}

interface WorktreesRead {
  readonly main: { readonly path: string; readonly branch: string | null; readonly dirtyFiles: number | null; readonly tasks: readonly { readonly goal: string; readonly taskId: string }[] };
  readonly worktrees: readonly WorktreeView[];
  readonly residual: readonly WorktreeView[];
}

export interface V6FilesPageProps {
  readonly rpc: RpcClient;
  readonly projectId: string;
  readonly realPath: string;
  readonly entries: readonly { readonly path: string; readonly present: boolean }[];
  readonly route: V6Route;
  readonly onNavigate: (next: Partial<V6Route> & Pick<V6Route, 'view'>) => void;
  readonly onOpenSession: (sessionId: string) => void;
  readonly notify: (message: string, kind?: 'info' | 'success' | 'error') => void;
}

export function V6FilesPage({ rpc, projectId, realPath, entries, route, onNavigate, notify }: V6FilesPageProps) {
  const { t } = useI18n();
  const [worktrees, setWorktrees] = useState<WorktreesRead | null>(null);
  useEffect(() => {
    let cancelled = false;
    void rpc
      .call<WorktreesRead>('project.worktrees', { projectId })
      .then((read) => {
        if (!cancelled) setWorktrees(read);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [rpc, projectId]);

  const taskId = route.taskId;
  const branch = taskId === null
    ? worktrees?.main.branch ?? 'main'
    : worktrees?.worktrees.find((entry) => entry.taskId === taskId)?.branchName ?? taskId;
  const path = route.filePath ?? '.';

  return (
    <section className="v6-page v6-file-view" data-testid="v6-files">
      <div className="v6-file-head">
        <span className="path"><b>{path === '.' ? '项目根目录' : path}</b></span>
        <span className="sp" />
        <span className="t12 f2">查看</span>
        <button type="button" className={`btn sm${taskId === null ? '' : ' gh'}`} onClick={() => onNavigate({ view: 'files', filePath: path, taskId: null })}>main</button>
        {(worktrees?.worktrees ?? []).slice(0, 4).map((worktree) => (
          <button type="button" key={worktree.taskId} className={`btn sm${taskId === worktree.taskId ? '' : ' gh'}`} title={worktree.goal} onClick={() => onNavigate({ view: 'files', filePath: path, taskId: worktree.taskId })}>
            ⎇ {worktree.branchName ?? worktree.taskId}
          </button>
        ))}
        <span className="sp" />
        {path !== '.' && <button type="button" className="btn sm" onClick={() => { const anchor = document.createElement('a'); anchor.href = downloadUrl(projectId, path); anchor.download = path.split('/').pop() ?? 'file'; anchor.click(); }}>下载</button>}
        <span className="mono t11 f3">{branch}</span>
      </div>
      <FileViewer
        rpc={rpc}
        projectId={projectId}
        {...(taskId === null ? {} : { taskId })}
        path={path}
        entries={entries}
        onClose={() => onNavigate({ view: 'chat' })}
        onOpenPath={(next) => onNavigate({ view: 'files', filePath: next, taskId })}
        onDownload={(next) => {
          const anchor = document.createElement('a');
          anchor.href = downloadUrl(projectId, next);
          anchor.download = next.split('/').pop() ?? 'file';
          anchor.click();
        }}
        projectRealPath={realPath}
        onOutside={() => notify(t('files.outside'), 'error')}
      />
    </section>
  );
}

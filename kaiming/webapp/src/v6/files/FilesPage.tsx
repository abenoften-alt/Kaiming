import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { RpcClient, RpcError } from '../data/rpc';
import { Icon, StateGlyph } from '../design/Icon';
import { Markdown } from '../chat/Markdown';
import { hasLanguage, highlightToHtml } from '../design/highlight';
import './pages.css';

/**
 * The Files page is the v6 file canvas: a lazy project tree on the left, one read file on the right.
 * It browses main or one Task's worktree through the same `project.files.*` methods (the server
 * chooses the working directory from `taskId`) and never executes a file or renders HTML.
 *
 * Visual authority: workbench-v6/09-files.html. Behavior follows U11: source for every textual
 * kind (line numbers, find), rendered Markdown with a source toggle, native media in main scope,
 * explicit notices for bytes that cannot be previewed, and project-relative link resolution.
 */

interface FileEntry {
  readonly name: string;
  readonly path: string;
  readonly type: 'directory' | 'file' | 'symlink' | 'other';
  readonly size: number | null;
  readonly updatedAt: string;
}

interface FileListing {
  readonly path: string;
  readonly entries: readonly FileEntry[];
  readonly nextCursor: string | null;
}

interface FileBody {
  readonly path: string;
  readonly version: string;
  readonly size: number;
  readonly updatedAt: string;
  readonly truncated: boolean;
  readonly binary: boolean;
  readonly mimeType?: string;
  readonly text: string | null;
}

interface KnowledgeEntry {
  readonly path: string;
  readonly present: boolean;
}

interface ProjectRead {
  readonly project: {
    readonly projectId: string;
    readonly realPath: string;
    readonly revision: number;
    readonly directoryExists: boolean;
    readonly problem?: string;
    readonly entries?: readonly KnowledgeEntry[];
  };
}

interface WorktreeLite {
  readonly taskId: string;
  readonly goal: string;
  readonly status: string;
  readonly branchName: string | null;
  readonly path: string;
  readonly exists: boolean;
}

interface WorktreesLite {
  readonly git: boolean;
  readonly worktrees: readonly WorktreeLite[];
}

interface DirState {
  readonly entries: readonly FileEntry[];
  readonly nextCursor: string | null;
  readonly loading: boolean;
  readonly error: string | null;
}

interface LoadedLocation {
  readonly taskId: string | null;
  readonly path: string | null;
  readonly line: number | null;
}

type FileKind = 'text' | 'image' | 'video' | 'audio' | 'binary';

type LinkTarget =
  | { readonly kind: 'external'; readonly href: string }
  | { readonly kind: 'anchor' }
  | { readonly kind: 'project'; readonly path: string }
  | { readonly kind: 'outside'; readonly path: string };

const IMAGE_EXTENSIONS: Readonly<Record<string, true>> = {
  png: true, jpg: true, jpeg: true, gif: true, webp: true, avif: true, bmp: true, ico: true, svg: true,
};
const VIDEO_EXTENSIONS: Readonly<Record<string, true>> = {
  mp4: true, webm: true, mov: true, m4v: true, ogv: true,
};
const AUDIO_EXTENSIONS: Readonly<Record<string, true>> = {
  mp3: true, wav: true, ogg: true, m4a: true, flac: true, aac: true,
};
const OPAQUE_EXTENSIONS: Readonly<Record<string, true>> = {
  pdf: true, zip: true, gz: true, tgz: true, tar: true, mgz: true, '7z': true, rar: true,
  woff: true, woff2: true, ttf: true, otf: true, exe: true, dmg: true, bin: true, so: true,
  dylib: true, a: true, o: true, wasm: true,
};

/** Same grammar list as `design/highlight.ts`: a file and a fence must agree about the same code. */
const LANGUAGE_OF_EXTENSION: Readonly<Record<string, string>> = {
  ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'typescript',
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  json: 'json', jsonc: 'json',
  py: 'python', rb: 'ruby', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin', swift: 'swift',
  c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', hpp: 'cpp', cs: 'csharp', php: 'php',
  sh: 'bash', bash: 'bash', zsh: 'bash', fish: 'bash',
  sql: 'sql', yml: 'yaml', yaml: 'yaml', toml: 'ini', ini: 'ini', cfg: 'ini', conf: 'ini',
  css: 'css', scss: 'scss', less: 'less',
  html: 'xml', htm: 'xml', xml: 'xml', svg: 'xml', vue: 'xml',
  md: 'markdown', markdown: 'markdown', diff: 'diff', patch: 'diff',
  dockerfile: 'dockerfile', makefile: 'makefile',
};

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

export function FilesPage({
  rpc,
  projectId,
}: {
  rpc: RpcClient;
  projectId: string;
  onNavigate: (path: string) => void;
}): JSX.Element {
  const [requested] = useState<LoadedLocation>(readRequestedLocation);
  const [project, setProject] = useState<ProjectRead['project'] | null>(null);
  const [worktrees, setWorktrees] = useState<WorktreesLite | null>(null);
  const [worktreeError, setWorktreeError] = useState<string | null>(null);
  const [worktreeNotice, setWorktreeNotice] = useState<string | null>(null);
  const [taskId, setTaskId] = useState<string | null>(requested.taskId);
  const [pageLoading, setPageLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [ready, setReady] = useState(false);

  const [dirs, setDirs] = useState<Readonly<Record<string, DirState>>>({});
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [selectedDir, setSelectedDir] = useState('.');
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  const [body, setBody] = useState<FileBody | null>(null);
  const [bodyLoading, setBodyLoading] = useState(false);
  const [bodyError, setBodyError] = useState<string | null>(null);
  const [focusLine, setFocusLine] = useState<number | null>(null);
  const [mdMode, setMdMode] = useState<'rendered' | 'source'>('rendered');
  const [findOpen, setFindOpen] = useState(false);
  const [outside, setOutside] = useState<string | null>(null);

  const treeGen = useRef(0);
  const bodyGen = useRef(0);
  const requestedApplied = useRef(false);
  const pendingPath = useRef<{ readonly path: string; readonly line: number | null } | null>(
    requested.path === null ? null : { path: requested.path, line: requested.line },
  );

  /* The project's real path is the anchor for absolute links; the Task list supplies the scope. */
  useEffect(() => {
    let cancelled = false;
    if (projectId === '') {
      setPageLoading(false);
      setReady(false);
      setPageError('尚未打开项目');
      return () => { cancelled = true; };
    }
    setPageLoading(true);
    setPageError(null);
    setWorktreeError(null);
    setReady(false);
    void (async () => {
      const [projectResult, worktreesResult] = await Promise.allSettled([
        rpc.call<ProjectRead>('project.get', { projectId }),
        rpc.call<WorktreesLite>('project.worktrees', { projectId }),
      ]);
      if (cancelled) return;
      const projectValue = projectResult.status === 'fulfilled' ? projectResult.value.project : null;
      if (projectResult.status === 'rejected') setPageError(messageOf(projectResult.reason));
      if (worktreesResult.status === 'fulfilled') {
        setWorktrees(worktreesResult.value);
        if (!requestedApplied.current) {
          requestedApplied.current = true;
          const wanted = requested.taskId;
          if (wanted !== null && worktreesResult.value.worktrees.some((row) => row.taskId === wanted)) {
            setTaskId(wanted);
          } else {
            setTaskId(null);
            if (wanted !== null) setWorktreeNotice('该 Worktree 不在可切换列表中（未激活或已回收），已打开 main。');
          }
        }
      } else {
        setWorktrees(null);
        setWorktreeError(messageOf(worktreesResult.reason));
        setTaskId(null);
      }
      setProject(projectValue);
      setReady(projectValue !== null);
      setPageLoading(false);
    })();
    return () => { cancelled = true; };
  }, [projectId, rpc, requested, reloadKey]);

  const loadDirectory = useCallback(
    async (path: string, cursor?: string): Promise<void> => {
      if (projectId === '') return;
      const generation = treeGen.current;
      setDirs((previous) => ({
        ...previous,
        [path]: {
          entries: previous[path]?.entries ?? [],
          nextCursor: previous[path]?.nextCursor ?? null,
          loading: true,
          error: null,
        },
      }));
      try {
        const page = await rpc.call<FileListing>('project.files.list', {
          projectId,
          ...(taskId === null ? {} : { taskId }),
          path,
          limit: 200,
          ...(cursor === undefined ? {} : { cursor }),
        });
        if (generation !== treeGen.current) return;
        setDirs((previous) => ({
          ...previous,
          [path]: {
            entries: cursor === undefined
              ? page.entries
              : [...(previous[path]?.entries ?? []), ...page.entries],
            nextCursor: page.nextCursor,
            loading: false,
            error: null,
          },
        }));
      } catch (error) {
        if (generation !== treeGen.current) return;
        setDirs((previous) => ({
          ...previous,
          [path]: {
            entries: previous[path]?.entries ?? [],
            nextCursor: previous[path]?.nextCursor ?? null,
            loading: false,
            error: messageOf(error),
          },
        }));
      }
    },
    [projectId, rpc, taskId],
  );

  const openFile = useCallback(
    async (path: string, line: number | null = null): Promise<void> => {
      const generation = ++bodyGen.current;
      setSelectedFile(path);
      setSelectedDir(parentOf(path));
      setBody(null);
      setBodyError(null);
      setBodyLoading(true);
      setFocusLine(line);
      setMdMode(line === null ? 'rendered' : 'source');
      setFindOpen(false);
      setOutside(null);
      try {
        const read = await rpc.call<FileBody>('project.files.read', {
          projectId,
          ...(taskId === null ? {} : { taskId }),
          path,
        });
        if (generation !== bodyGen.current) return;
        setBody(read);
      } catch (error) {
        if (generation !== bodyGen.current) return;
        setBodyError(messageOf(error));
      } finally {
        if (generation === bodyGen.current) setBodyLoading(false);
      }
    },
    [projectId, rpc, taskId],
  );

  /**
   * A link only names a path, not whether it is a file or a directory. Read first (files are the
   * common case), then list when the server says "not a file in this project".
   */
  const openTarget = useCallback(
    async (path: string, line: number | null): Promise<void> => {
      const generation = ++bodyGen.current;
      setBody(null);
      setBodyError(null);
      setBodyLoading(true);
      setSelectedFile(null);
      setFocusLine(line);
      setMdMode(line === null ? 'rendered' : 'source');
      setFindOpen(false);
      setOutside(null);
      try {
        const read = await rpc.call<FileBody>('project.files.read', {
          projectId,
          ...(taskId === null ? {} : { taskId }),
          path,
        });
        if (generation !== bodyGen.current) return;
        setBody(read);
        setSelectedFile(read.path);
        setSelectedDir(parentOf(read.path));
      } catch (error) {
        if (generation !== bodyGen.current) return;
        if (error instanceof RpcError && error.code === 'NOT_FOUND') {
          try {
            const page = await rpc.call<FileListing>('project.files.list', {
              projectId,
              ...(taskId === null ? {} : { taskId }),
              path,
              limit: 200,
            });
            if (generation !== bodyGen.current) return;
            setDirs((previous) => ({
              ...previous,
              [path]: { entries: page.entries, nextCursor: page.nextCursor, loading: false, error: null },
            }));
            setExpanded((previous) => new Set(previous).add(path));
            setSelectedDir(path);
            setFocusLine(null);
            return;
          } catch (listError) {
            if (generation !== bodyGen.current) return;
            setBodyError(messageOf(listError));
            return;
          }
        }
        setBodyError(messageOf(error));
      } finally {
        if (generation === bodyGen.current) setBodyLoading(false);
      }
    },
    [projectId, rpc, taskId],
  );

  const openDirectory = useCallback(
    (path: string): void => {
      bodyGen.current += 1;
      setBody(null);
      setBodyError(null);
      setBodyLoading(false);
      setSelectedFile(null);
      setSelectedDir(path);
      setFocusLine(null);
      setFindOpen(false);
      setOutside(null);
      setExpanded((previous) => new Set(previous).add(path));
      if (dirs[path] === undefined) void loadDirectory(path);
    },
    [dirs, loadDirectory],
  );

  const toggleTreeDirectory = (path: string): void => {
    setSelectedDir(path);
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
    if (dirs[path] === undefined) void loadDirectory(path);
  };

  // A different worktree is a different tree and a different set of files: clear both, then read root.
  useEffect(() => {
    if (!ready || project === null) return;
    treeGen.current += 1;
    bodyGen.current += 1;
    setDirs({});
    setExpanded(new Set());
    setSelectedDir('.');
    setSelectedFile(null);
    setBody(null);
    setBodyError(null);
    setBodyLoading(false);
    setFocusLine(null);
    setFindOpen(false);
    setOutside(null);
    void loadDirectory('.');
  }, [ready, project, taskId, loadDirectory]);

  // A `path` in the URL is an explicit entry point (a report path, an issue line). Run it once.
  useEffect(() => {
    if (!ready || project === null) return;
    const pending = pendingPath.current;
    if (pending === null) return;
    pendingPath.current = null;
    void openTarget(pending.path, pending.line);
  }, [ready, project, openTarget]);

  const projectRoot = project?.realPath ?? '';
  const currentWorktree = taskId === null ? null : (worktrees?.worktrees.find((row) => row.taskId === taskId) ?? null);
  const currentRoot = currentWorktree?.path ?? projectRoot;
  const kind = body === null ? null : fileKindOf(body.path, body.mimeType);
  const markdown = body !== null && kind === 'text' && body.text !== null && isMarkdown(body.path);
  const knowledge = taskId === null ? (project?.entries?.filter((entry) => entry.path !== '') ?? []) : [];
  const pinnedPaths = new Set(knowledge.map((entry) => entry.path));
  const query = filter.trim().toLowerCase();

  const dirHasMatch = (path: string, visited: Set<string>): boolean => {
    if (query === '') return true;
    if (path.toLowerCase().includes(query)) return true;
    if (visited.has(path)) return false;
    visited.add(path);
    const state = dirs[path];
    if (state === undefined) return false;
    for (const entry of state.entries) {
      if (entry.path.toLowerCase().includes(query)) return true;
      if (entry.type === 'directory' && dirHasMatch(entry.path, visited)) return true;
    }
    return false;
  };

  const renderTree = (path: string, depth: number): JSX.Element[] => {
    const state = dirs[path];
    if (state === undefined) return [];
    const rows: JSX.Element[] = [];
    if (state.loading && state.entries.length === 0) {
      rows.push(<div key={`${path}:loading`} className="fv-loading" style={{ padding: '8px 4px' }}>读取中…</div>);
    }
    if (state.error !== null && state.entries.length === 0) {
      rows.push(
        <div key={`${path}:error`} className="fv-tree-note" style={{ padding: '4px 8px', borderTop: 0, color: 'var(--bad)' }}>
          {state.error}
          <button type="button" className="btn sm gh" style={{ marginLeft: 4 }} onClick={() => void loadDirectory(path)}>重试</button>
        </div>,
      );
    }
    const entries = state.entries
      .filter((entry) => path !== '.' || !pinnedPaths.has(entry.path))
      .filter(
        (entry) =>
          query === '' ||
          entry.path.toLowerCase().includes(query) ||
          (entry.type === 'directory' && dirHasMatch(entry.path, new Set())),
      );
    for (const entry of entries) {
      const directory = entry.type === 'directory';
      const open = expanded.has(entry.path) || query !== '';
      const selected = directory ? selectedFile === null && selectedDir === entry.path : selectedFile === entry.path;
      rows.push(
        <button
          key={entry.path}
          type="button"
          className={`fv-tree-row${directory ? ' dir' : ''}${selected ? ' on' : ''}`}
          style={{ paddingLeft: 8 + depth * 14 }}
          disabled={entry.type === 'symlink' || entry.type === 'other'}
          title={entry.type === 'symlink' ? '符号链接（只读查看器不跟随）' : entry.type === 'other' ? '不是普通文件或目录' : undefined}
          onClick={() => {
            if (directory) toggleTreeDirectory(entry.path);
            else void openFile(entry.path);
          }}
          data-type={entry.type}
        >
          <span className="fv-tree-ico" aria-hidden="true">
            {directory
              ? <Icon name={open ? 'chevronDown' : 'chevron'} size={11} />
              : entry.type === 'file' ? '·' : entry.type === 'symlink' ? '↗' : '?'}
          </span>
          <span className="fv-tree-name">{directory ? `${entry.name}/` : entry.name}</span>
          {!directory && entry.size !== null && <span className="fv-tree-size">{formatBytes(entry.size)}</span>}
        </button>,
      );
      if (directory && open) rows.push(...renderTree(entry.path, depth + 1));
    }
    if (state.nextCursor !== null && query === '') {
      rows.push(
        <button
          key={`${path}:more`}
          type="button"
          className="fv-tree-more"
          style={{ marginLeft: 8 + depth * 14 }}
          disabled={state.loading}
          onClick={() => void loadDirectory(path, state.nextCursor ?? undefined)}
        >
          {state.loading ? '读取中…' : '加载更多'}
        </button>,
      );
    }
    return rows;
  };

  const dirLabel = (path: string): string => (path === '.' ? '/' : `${path}/`);

  if (pageError !== null && project === null) {
    return (
      <main className="fv-page col sp" data-testid="v6-files">
        <header className="hd fv-header">
          <span className="b6">文件</span>
          <span className="sp" />
          <button type="button" className="btn sm" onClick={() => setReloadKey((value) => value + 1)}>重试</button>
        </header>
        <div className="fv-error-card">
          <StateGlyph kind="block" />
          <div className="col sp" style={{ gap: 2 }}>
            <span className="b6">无法读取项目</span>
            <span className="t12">{pageError}</span>
          </div>
        </div>
      </main>
    );
  }

  if (pageLoading || project === null) {
    return (
      <main className="fv-page col sp" data-testid="v6-files">
        <header className="hd fv-header">
          <span className="b6">文件</span>
          <span className="sp" />
          <span className="t12 f3">读取项目…</span>
        </header>
        <div className="fv-loading">正在读取项目与 Worktree 列表…</div>
      </main>
    );
  }

  const headerDir = body !== null ? dirLabel(parentOf(body.path)) : dirLabel(selectedDir);
  const headerFile = body === null ? '' : baseName(body.path);
  const canFind = body !== null && kind === 'text' && body.text !== null;
  const canDownload = body !== null && taskId === null;

  return (
    <main className="fv-page col sp" data-testid="v6-files">
      <header className="hd fv-header">
        <span className="fv-head-path ell" title={headerDir}>{headerDir}</span>
        {headerFile !== '' && <span className="fv-head-file" title={body?.path}>{headerFile}</span>}
        {body !== null && (
          <span className="fv-head-meta">
            {formatBytes(body.size)}
            {body.truncated ? ' · 已截断' : ''}
          </span>
        )}
        <span className="sp" />
        <div className="fv-tools">
          <span className="t12 f3">查看</span>
          <div className="fv-seg" role="group" aria-label="查看工作区">
            <button
              type="button"
              className={`fv-seg-btn${taskId === null ? ' on' : ''}`}
              onClick={() => {
                if (taskId !== null) {
                  setTaskId(null);
                  setWorktreeNotice(null);
                }
              }}
              title={`项目根目录 ${projectRoot}`}
            >
              main
            </button>
            {worktrees?.worktrees.map((row) => (
              <button
                key={row.taskId}
                type="button"
                className={`fv-seg-btn${taskId === row.taskId ? ' on' : ''}`}
                onClick={() => {
                  if (taskId !== row.taskId) {
                    setTaskId(row.taskId);
                    setWorktreeNotice(row.exists ? null : '该 Worktree 目录已不存在，读取会失败。');
                  }
                }}
                title={`${row.goal} · ${row.taskId}${row.branchName === null ? '' : ` · ${row.branchName}`}`}
              >
                {`⎇ ${row.branchName ?? row.taskId}`}
              </button>
            ))}
          </div>
          {markdown && (
            <div className="fv-seg" role="group" aria-label="Markdown 视图">
              <button
                type="button"
                className={`fv-seg-btn${mdMode === 'rendered' ? ' on' : ''}`}
                onClick={() => { setMdMode('rendered'); setFindOpen(false); }}
              >
                渲染
              </button>
              <button
                type="button"
                className={`fv-seg-btn${mdMode === 'source' ? ' on' : ''}`}
                onClick={() => setMdMode('source')}
              >
                源码
              </button>
            </div>
          )}
          <button
            type="button"
            className="btn sm"
            disabled={!canFind}
            title={canFind ? '文件内查找（Enter 跳到第一处，Esc 关闭）' : '该文件没有可查找的文本'}
            onClick={() => {
              if (markdown) setMdMode('source');
              setFindOpen((open) => !open);
            }}
          >
            <Icon name="search" size={13} />
            查找
          </button>
          {body !== null && taskId === null ? (
            <a className="btn sm" href={downloadUrl(projectId, body.path)} title="下载原始字节">
              下载
            </a>
          ) : (
            <button
              type="button"
              className="btn sm"
              disabled
              title={body === null ? '先打开一个文件' : 'Worktree 字节路由不可用：服务端下载只读取项目主目录'}
            >
              下载
            </button>
          )}
        </div>
      </header>

      {worktreeError !== null && worktrees === null && (
        <div className="fv-worktree-error">
          <span className="ell">Worktree 列表读取失败：{worktreeError}</span>
          <button type="button" className="btn sm gh" onClick={() => setReloadKey((value) => value + 1)}>重试</button>
        </div>
      )}
      {worktreeNotice !== null && (
        <div className="fv-outside">
          <StateGlyph kind="decide" />
          <span className="err">{worktreeNotice}</span>
          <button type="button" className="btn sm gh" onClick={() => setWorktreeNotice(null)} aria-label="关闭提示">
            <Icon name="close" size={12} />
          </button>
        </div>
      )}
      {outside !== null && (
        <div className="fv-outside">
          <StateGlyph kind="block" />
          <span className="err">该路径不在当前项目内：<span className="mono">{outside}</span></span>
          <button type="button" className="btn sm gh" onClick={() => setOutside(null)} aria-label="关闭提示">
            <Icon name="close" size={12} />
          </button>
        </div>
      )}

      <div className="fv-body">
        <nav className="fv-tree" aria-label="项目文件目录">
          <div className="fv-filter">
            <Icon name="search" size={13} />
            <input
              className="fv-filter-input"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="筛选路径"
              aria-label="筛选路径"
            />
            {filter !== '' && (
              <button type="button" className="fv-filter-clear" onClick={() => setFilter('')} aria-label="清除筛选">
                <Icon name="close" size={11} />
              </button>
            )}
          </div>
          <div className="fv-tree-scroll">
            {knowledge
              .filter((entry) => query === '' || entry.path.toLowerCase().includes(query))
              .map((entry) => (
                <button
                  key={`knowledge:${entry.path}`}
                  type="button"
                  className={`fv-tree-row knowledge${selectedFile === entry.path ? ' on' : ''}`}
                  disabled={!entry.present}
                  title={entry.present ? `知识条目 ${entry.path}` : `知识条目不存在 ${entry.path}`}
                  onClick={() => void openFile(entry.path)}
                >
                  <span className="fv-tree-ico" aria-hidden="true">{entry.present ? '✓' : '·'}</span>
                  <span className="fv-tree-name">{entry.path}</span>
                </button>
              ))}
            {renderTree('.', 0)}
          </div>
          <span className="fv-tree-note">只读。不执行文件，不渲染 HTML。</span>
        </nav>

        <section className="fv-main">
          {bodyLoading && <div className="fv-loading">读取中…</div>}
          {!bodyLoading && bodyError !== null && (
            <div className="fv-error-card">
              <StateGlyph kind="block" />
              <div className="col sp" style={{ gap: 2 }}>
                <span className="b6">读取失败</span>
                <span className="t12">{bodyError}</span>
              </div>
            </div>
          )}
          {!bodyLoading && bodyError === null && body === null && selectedDir === '.' && (
            <div className="fv-empty" data-testid="file-pick">从左侧选择文件查看。代码以源码显示，Markdown 可切换渲染。</div>
          )}
          {!bodyLoading && bodyError === null && body === null && selectedDir !== '.' && (
            <DirectoryView
              path={selectedDir}
              state={dirs[selectedDir]}
              onOpenFile={(path) => void openFile(path)}
              onOpenDirectory={openDirectory}
              onLoadMore={(cursor) => void loadDirectory(selectedDir, cursor)}
              onRetry={() => void loadDirectory(selectedDir)}
            />
          )}
          {!bodyLoading && bodyError === null && body !== null && kind === 'text' && body.text !== null && markdown && mdMode === 'rendered' && (
            <MarkdownDocument
              text={body.text}
              path={body.path}
              root={currentRoot}
              onOpenProject={(path) => void openTarget(path, null)}
              onOutside={(path) => setOutside(path)}
            />
          )}
          {!bodyLoading && bodyError === null && body !== null && kind === 'text' && body.text !== null && (!markdown || mdMode === 'source') && (
            <SourceText
              key={`${body.path}:${body.version}`}
              text={body.text}
              path={body.path}
              truncated={body.truncated}
              focusLine={focusLine}
              findOpen={findOpen}
              onCloseFind={() => setFindOpen(false)}
            />
          )}
          {!bodyLoading && bodyError === null && body !== null && kind === 'text' && body.text === null && (
            <BinaryNotice
              path={body.path}
              mimeType={body.mimeType}
              size={body.size}
              truncated={body.truncated}
              download={canDownload ? downloadUrl(projectId, body.path) : null}
              taskScoped={taskId !== null}
            />
          )}
          {!bodyLoading && bodyError === null && body !== null && kind === 'image' && (
            taskId === null
              ? <div className="fv-media"><img src={bytesUrl(projectId, body.path)} alt={baseName(body.path)} /></div>
              : <ByteRouteGap path={body.path} kind="图片" />
          )}
          {!bodyLoading && bodyError === null && body !== null && kind === 'video' && (
            taskId === null
              ? <div className="fv-media"><video src={bytesUrl(projectId, body.path)} controls preload="metadata" /></div>
              : <ByteRouteGap path={body.path} kind="视频" />
          )}
          {!bodyLoading && bodyError === null && body !== null && kind === 'audio' && (
            taskId === null
              ? <div className="fv-media"><audio src={bytesUrl(projectId, body.path)} controls preload="metadata" /></div>
              : <ByteRouteGap path={body.path} kind="音频" />
          )}
          {!bodyLoading && bodyError === null && body !== null && kind === 'binary' && (
            <BinaryNotice
              path={body.path}
              mimeType={body.mimeType}
              size={body.size}
              truncated={body.truncated}
              download={canDownload ? downloadUrl(projectId, body.path) : null}
              taskScoped={taskId !== null}
            />
          )}
        </section>
      </div>
    </main>
  );
}

/* ---------------------------------------------------------------- Subviews */

function DirectoryView({
  path,
  state,
  onOpenFile,
  onOpenDirectory,
  onLoadMore,
  onRetry,
}: {
  path: string;
  state: DirState | undefined;
  onOpenFile: (path: string) => void;
  onOpenDirectory: (path: string) => void;
  onLoadMore: (cursor: string) => void;
  onRetry: () => void;
}): JSX.Element {
  if (state === undefined || (state.loading && state.entries.length === 0)) {
    return <div className="fv-loading">读取目录…</div>;
  }
  if (state.error !== null && state.entries.length === 0) {
    return (
      <div className="fv-error-card">
        <StateGlyph kind="block" />
        <div className="col sp" style={{ gap: 2 }}>
          <span className="b6">目录读取失败</span>
          <span className="t12">{state.error}</span>
        </div>
        <button type="button" className="btn sm" onClick={onRetry}>重试</button>
      </div>
    );
  }
  return (
    <div className="fv-dirlist">
      <div className="fv-dirlist-title">{path}/</div>
      {state.entries.length === 0 && <div className="fv-empty">空目录</div>}
      {state.entries.map((entry) => {
        const directory = entry.type === 'directory';
        return (
          <button
            key={entry.path}
            type="button"
            className="fv-dirrow"
            disabled={entry.type === 'symlink' || entry.type === 'other'}
            onClick={() => (directory ? onOpenDirectory(entry.path) : onOpenFile(entry.path))}
            data-type={entry.type}
          >
            <span className="fv-tree-ico" aria-hidden="true">
              {directory ? <Icon name="folder" size={12} /> : entry.type === 'file' ? '·' : entry.type === 'symlink' ? '↗' : '?'}
            </span>
            <span className="fv-tree-name">{directory ? `${entry.name}/` : entry.name}</span>
            <span className="sp" />
            <span className="fv-tree-size">
              {directory ? '目录' : entry.type === 'symlink' ? '符号链接' : entry.type === 'other' ? '其他' : entry.size === null ? '' : formatBytes(entry.size)}
            </span>
          </button>
        );
      })}
      {state.nextCursor !== null && (
        <button
          type="button"
          className="fv-tree-more"
          disabled={state.loading}
          onClick={() => onLoadMore(state.nextCursor ?? '')}
        >
          {state.loading ? '读取中…' : '加载更多'}
        </button>
      )}
    </div>
  );
}

function SourceText({
  text,
  path,
  truncated,
  focusLine,
  findOpen,
  onCloseFind,
}: {
  text: string;
  path: string;
  truncated: boolean;
  focusLine: number | null;
  findOpen: boolean;
  onCloseFind: () => void;
}): JSX.Element {
  const language = languageOf(path);
  const html = useMemo(
    () => (language === undefined ? '' : highlightToHtml(text, language)),
    [text, language],
  );
  const lines = useMemo(() => text.split('\n'), [text]);
  const gutter = useMemo(() => lines.map((_, index) => String(index + 1)).join('\n'), [lines]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const matchLines = useMemo(
    () =>
      needle === ''
        ? []
        : lines
            .map((line, index) => ({ line, number: index + 1 }))
            .filter((entry) => entry.line.toLowerCase().includes(needle)),
    [needle, lines],
  );
  const hits = matchLines.slice(0, 50);

  const jumpToLine = (lineNumber: number): void => {
    // The code never wraps, so every line has the same height: index × line-height is exact.
    const view = scrollRef.current;
    if (view === null) return;
    const pre = view.querySelector('.fv-pre');
    const height = parseFloat(getComputedStyle(pre ?? view).lineHeight);
    const lineHeight = Number.isFinite(height) && height > 0 ? height : 20.6;
    view.scrollTop = Math.max(0, (lineNumber - 1) * lineHeight - view.clientHeight / 3);
  };

  useEffect(() => {
    if (focusLine === null || focusLine < 1) return;
    jumpToLine(focusLine);
    // `text` is the arrival signal; the ref is laid out by the time this effect runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, focusLine]);

  return (
    <div className="fv-textview">
      <div className="fv-srcmeta">
        <span className="mono">{lines.length} 行</span>
        {language !== undefined && <span className="mono">{language}</span>}
        {truncated && <span>服务端已截断，这不是完整文件。</span>}
        <span className="sp" />
      </div>
      {findOpen && (
        <div className="fv-findbar">
          <input
            className="fv-find-input"
            value={query}
            autoFocus
            placeholder="文件内查找"
            aria-label="文件内查找"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Escape') {
                event.preventDefault();
                onCloseFind();
              }
              if (event.key === 'Enter' && matchLines[0] !== undefined) {
                event.preventDefault();
                jumpToLine(matchLines[0].number);
              }
            }}
          />
          {query.trim() !== '' && (
            <span className="fv-match-count" data-testid="file-matches">{matchLines.length} 行匹配</span>
          )}
          <button type="button" className="btn sm gh" onClick={onCloseFind} aria-label="关闭查找">
            <Icon name="close" size={12} />
          </button>
        </div>
      )}
      {findOpen && needle !== '' && matchLines.length > 0 && (
        <div className="fv-hits">
          {hits.map((entry) => (
            <button key={entry.number} type="button" className="fv-hit" onClick={() => jumpToLine(entry.number)}>
              <span className="fv-hit-num">{entry.number}</span>
              <span className="fv-hit-text">{entry.line.trim()}</span>
            </button>
          ))}
        </div>
      )}
      <div className="fv-srcscroll" ref={scrollRef} data-testid="file-source">
        <div className="fv-code">
          <div className="fv-gutter" aria-hidden="true">{gutter}</div>
          {html === '' ? (
            <pre className="fv-pre">{text}</pre>
          ) : (
            // highlight.js escapes the file text; this is coloured source, not a document.
            <pre className="fv-pre"><code dangerouslySetInnerHTML={{ __html: html }} /></pre>
          )}
        </div>
      </div>
    </div>
  );
}

function MarkdownDocument({
  text,
  path,
  root,
  onOpenProject,
  onOutside,
}: {
  text: string;
  path: string;
  root: string;
  onOpenProject: (path: string) => void;
  onOutside: (path: string) => void;
}): JSX.Element {
  const baseDir = baseDirOf(path);
  return (
    <div className="fv-doc" data-testid="file-markdown">
      <div
        className="fv-md"
        onClick={(event) => {
          const href = hrefOfEvent(event.target);
          if (href === undefined) return;
          const target = resolveLink(href, root, baseDir);
          // `#fragment` belongs to the page: let the browser scroll instead of intercepting it.
          if (target.kind === 'anchor') return;
          // A report's links are references, never routes: the viewer resolves every other anchor
          // against the document that wrote it.
          event.preventDefault();
          if (target.kind === 'project') onOpenProject(target.path);
          else if (target.kind === 'outside') onOutside(target.path);
          else window.open(target.href, '_blank', 'noopener,noreferrer');
        }}
      >
        <Markdown text={text} />
      </div>
    </div>
  );
}

function BinaryNotice({
  path,
  mimeType,
  size,
  truncated,
  download,
  taskScoped,
}: {
  path: string;
  mimeType: string | undefined;
  size: number;
  truncated: boolean;
  download: string | null;
  taskScoped: boolean;
}): JSX.Element {
  const extension = extensionOf(path);
  return (
    <div className="fv-notice">
      <div className="fv-notice-card">
        <div className="row">
          <StateGlyph kind="wait" />
          <span className="b6">不能预览{extension === '' ? '该文件' : ` .${extension}`}</span>
        </div>
        <span className="t12 f2">
          {mimeType ?? '未知类型'} · {formatBytes(size)}
          {truncated ? ' · 已截断' : ''}
          {taskScoped ? ' · 当前为 Task 工作区' : ''}
        </span>
        {download === null ? (
          <button type="button" className="btn sm" disabled title="Worktree 字节路由不可用">下载</button>
        ) : (
          <a className="btn sm" href={download}>下载原始文件</a>
        )}
        {taskScoped && (
          <span className="t12 f3">
            Worktree 的字节下载不可用：服务端字节路由只读取项目主目录。文本文件仍可在这里查看。
          </span>
        )}
      </div>
    </div>
  );
}

function ByteRouteGap({ path, kind }: { path: string; kind: string }): JSX.Element {
  return (
    <div className="fv-notice">
      <div className="fv-notice-card">
        <div className="row">
          <StateGlyph kind="wait" />
          <span className="b6">{kind}无法在 Worktree 中预览</span>
        </div>
        <span className="t12 f2 mono">{path}</span>
        <span className="t12 f3">
          服务端字节路由 `/api/v1/project-files/&lt;projectId&gt;/&lt;path&gt;` 只读取项目主目录，不接受
          Task 工作区。切换到 main 可查看同名文件；这是当前后端的读取缺口，不是文件缺失。
        </span>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Paths, kinds, links */

function readRequestedLocation(): LoadedLocation {
  const params = new URLSearchParams(window.location.search);
  const taskId = params.get('task');
  const path = params.get('path');
  const rawLine = params.get('line');
  const line = rawLine === null || rawLine.trim() === '' ? null : Number(rawLine);
  return {
    taskId: taskId === null || taskId === '' ? null : taskId,
    path: path === null || path === '' ? null : path,
    line: line !== null && Number.isFinite(line) && line > 0 ? Math.floor(line) : null,
  };
}

function messageOf(error: unknown): string {
  if (error instanceof RpcError) return `${error.code}：${error.message}`;
  return error instanceof Error ? error.message : String(error);
}

function extensionOf(path: string): string {
  return /\.([A-Za-z0-9]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';
}

function baseName(path: string): string {
  const parts = path.replace(/\/+$/, '').split('/');
  return parts[parts.length - 1] ?? path;
}

function parentOf(path: string): string {
  const parts = path.split('/').filter((part) => part !== '');
  parts.pop();
  return parts.length === 0 ? '.' : parts.join('/');
}

function baseDirOf(path: string | null): string {
  if (path === null) return '';
  const parent = parentOf(path);
  return parent === '.' ? '' : parent;
}

function isMarkdown(path: string): boolean {
  const extension = extensionOf(path);
  return extension === 'md' || extension === 'markdown' || extension === 'mdx';
}

function languageOf(path: string): string | undefined {
  const extension = extensionOf(path);
  if (extension === '') {
    return /(^|\/)(dockerfile|makefile|procfile)$/i.test(path) ? 'dockerfile' : undefined;
  }
  return LANGUAGE_OF_EXTENSION[extension];
}

function fileKindOf(path: string, mimeType?: string): FileKind {
  const extension = extensionOf(path);
  if (IMAGE_EXTENSIONS[extension] === true) return 'image';
  if (VIDEO_EXTENSIONS[extension] === true) return 'video';
  if (AUDIO_EXTENSIONS[extension] === true) return 'audio';
  if (OPAQUE_EXTENSIONS[extension] === true) return 'binary';
  if (mimeType !== undefined) {
    if (mimeType.startsWith('image/')) return 'image';
    if (mimeType.startsWith('video/')) return 'video';
    if (mimeType.startsWith('audio/')) return 'audio';
    if (mimeType === 'application/pdf') return 'binary';
  }
  return 'text';
}

/** The byte address of one project file: never a host path and never executed as a page. */
function bytesUrl(projectId: string, path: string): string {
  return `/api/v1/project-files/${encodeURIComponent(projectId)}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

function downloadUrl(projectId: string, path: string): string {
  return `${bytesUrl(projectId, path)}?download=1`;
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/** The `href` of the anchor a click landed on, if it landed on one. */
function hrefOfEvent(target: EventTarget | null): string | undefined {
  if (!(target instanceof Element)) return undefined;
  const anchor = target.closest('a[href]');
  if (anchor === null) return undefined;
  return anchor.getAttribute('href') ?? undefined;
}

function resolveLink(href: string, projectRoot: string, baseDir: string): LinkTarget {
  const trimmed = href.trim();
  if (trimmed === '' || trimmed.startsWith('#')) return { kind: 'anchor' };
  if (trimmed.startsWith('file://')) {
    return classifyAbsolute(decodePath(trimmed.slice('file://'.length).replace(/[?#].*$/, '')), projectRoot);
  }
  if (SCHEME.test(trimmed)) return { kind: 'external', href: trimmed };
  const pathOnly = decodePath(trimmed.replace(/[?#].*$/, ''));
  if (pathOnly === '') return { kind: 'anchor' };
  if (pathOnly.startsWith('/')) return classifyAbsolute(pathOnly, projectRoot);
  return classifyRelative(pathOnly, baseDir);
}

function classifyAbsolute(path: string, projectRoot: string): LinkTarget {
  const root = normalizeAbsolute(projectRoot);
  const full = normalizeAbsolute(path);
  if (root !== '' && full !== root && full.startsWith(`${root}/`)) {
    return { kind: 'project', path: full.slice(root.length + 1) };
  }
  if (root !== '' && full === root) return { kind: 'project', path: '.' };
  return { kind: 'outside', path: full };
}

function classifyRelative(path: string, baseDir: string): LinkTarget {
  const parts = baseDir.split('/').filter((part) => part !== '' && part !== '.');
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      // Above the project root the viewer cannot read the target; say so instead of guessing.
      if (parts.length === 0) return { kind: 'outside', path };
      parts.pop();
      continue;
    }
    parts.push(segment);
  }
  return { kind: 'project', path: parts.length === 0 ? '.' : parts.join('/') };
}

function normalizeAbsolute(path: string): string {
  const parts: string[] = [];
  for (const segment of path.replace(/\\/g, '/').split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') parts.pop();
    else parts.push(segment);
  }
  return `/${parts.join('/')}`;
}

function decodePath(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

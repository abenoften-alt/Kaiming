import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { JSX, ReactNode } from 'react';
import { methods, RpcError } from '../api';
import type { Api } from '../api';
import { ErrorNote, Icon } from '../ui';
import type { FileEntry, ProjectRow, WorktreesView } from '../types';

/**
 * 文件页（只读查看器）。按 main / 某个 Task 的 Worktree 查看项目文件；文件一律按文本读取，
 * 不执行任何内容，也不把 HTML 渲染成页面。二进制（图片/视频/下载）走 project-files 的原始地址。
 */

interface Doc {
  path: string;
  version: string;
  size: number;
  truncated: boolean;
  binary: boolean;
  mimeType: string;
  text: string | null;
}

interface LineHit {
  line: number;
  text: string;
}

const TREE_WIDTH = 260;
const PAGE_LIMIT = 500;
const MAX_PAGES = 40;
const MAX_HITS = 200;

function errorText(error: unknown): string {
  if (error instanceof RpcError) return `${error.code}: ${error.message}`;
  if (error instanceof Error) return error.message;
  return String(error);
}

function sortEntries(left: FileEntry, right: FileEntry): number {
  const leftDir = left.type === 'directory' ? 0 : 1;
  const rightDir = right.type === 'directory' ? 0 : 1;
  if (leftDir !== rightDir) return leftDir - rightDir;
  return left.name.localeCompare(right.name);
}

function fileNameOf(path: string): string {
  return path.split('/').pop() ?? path;
}

function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 表格分隔行：只含 |、-、:、空白，且至少有一个 -。 */
function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.length > 0 && /^[|:\-\s]+$/.test(trimmed) && trimmed.includes('-');
}

function isBlockStart(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed === '') return false;
  if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) return true;
  if (/^#{1,4}\s/.test(trimmed)) return true;
  if (/^([-*+]|\d+[.)])\s/.test(trimmed)) return true;
  if (trimmed.startsWith('>')) return true;
  if (trimmed.startsWith('|')) return true;
  if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) return true;
  return false;
}

/** 行内片段：`代码`、**加粗**、*斜体*、[文字](链接)。只生成 React 元素，不碰 HTML。 */
function mdInline(text: string): ReactNode[] {
  const pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\([^)\s]+\))/g;
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) out.push(text.slice(last, index));
    const token = match[0];
    if (token.startsWith('`')) {
      out.push(<code key={key++} className="code">{token.slice(1, -1)}</code>);
    } else if (token.startsWith('**')) {
      out.push(<strong key={key++}>{mdInline(token.slice(2, -2))}</strong>);
    } else if (token.startsWith('*')) {
      out.push(<em key={key++}>{token.slice(1, -1)}</em>);
    } else {
      const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
      if (link === null) out.push(token);
      else {
        const href = link[2] ?? '';
        out.push(
          <a key={key++} href={href} style={{ color: 'var(--run)' }} target={/^https?:\/\//i.test(href) || href.startsWith('mailto:') ? '_blank' : undefined} rel="noopener noreferrer">
            {mdInline(link[1] ?? '')}
          </a>,
        );
      }
    }
    last = index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** 极简 Markdown 块渲染：标题、段落、代码块、引用、列表、表格、分隔线。 */
function mdBlocks(text: string): ReactNode[] {
  const lines = text.split('\n');
  const out: ReactNode[] = [];
  let key = 0;
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line === undefined) break;
    if (line.trim() === '') {
      index += 1;
      continue;
    }
    if (line.startsWith('```') || line.startsWith('~~~')) {
      const fence = line.slice(0, 3);
      const body: string[] = [];
      index += 1;
      while (index < lines.length) {
        const current = lines[index];
        if (current === undefined || current.startsWith(fence)) break;
        body.push(current);
        index += 1;
      }
      index += 1;
      out.push(<pre key={key++} className="pre">{body.join('\n')}</pre>);
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading !== null) {
      const level = (heading[1] ?? '').length;
      const className = level === 1 ? 't28 b6' : level === 2 ? 't16 b6' : 't13 b6';
      const content = mdInline(heading[2] ?? '');
      if (level === 1) out.push(<h1 key={key++} className={className}>{content}</h1>);
      else if (level === 2) out.push(<h2 key={key++} className={className}>{content}</h2>);
      else if (level === 3) out.push(<h3 key={key++} className={className}>{content}</h3>);
      else out.push(<h4 key={key++} className={className}>{content}</h4>);
      index += 1;
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      out.push(<div key={key++} className="hr" />);
      index += 1;
      continue;
    }
    if (line.startsWith('>')) {
      const body: string[] = [];
      while (index < lines.length) {
        const current = lines[index];
        if (current === undefined || !(current.startsWith('>') || (current.trim() !== '' && !isBlockStart(current)))) break;
        body.push(current.replace(/^>\s?/, ''));
        index += 1;
      }
      out.push(
        <blockquote
          key={key++}
          style={{ margin: 0, borderLeft: '3px solid var(--ln2)', padding: '2px 14px', color: 'var(--f2)', display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          {mdBlocks(body.join('\n'))}
        </blockquote>,
      );
      continue;
    }
    const listItem = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (listItem !== null) {
      const ordered = /\d/.test(listItem[2] ?? '');
      const items: { indent: number; text: string }[] = [];
      while (index < lines.length) {
        const current = lines[index];
        if (current === undefined) break;
        const match = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(current);
        if (match !== null) {
          items.push({ indent: (match[1] ?? '').length, text: match[3] ?? '' });
          index += 1;
          continue;
        }
        // 缩进续行并入上一条；空行或块首结束列表。
        if (current.trim() !== '' && /^\s{2,}\S/.test(current) && items.length > 0) {
          const lastItem = items[items.length - 1];
          if (lastItem !== undefined) lastItem.text += ` ${current.trim()}`;
          index += 1;
          continue;
        }
        break;
      }
      const base = items.reduce((min, item) => Math.min(min, item.indent), Number.POSITIVE_INFINITY);
      const Tag = ordered ? 'ol' : 'ul';
      out.push(
        <Tag key={key++} style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {items.map((item, itemIndex) => (
            <li key={itemIndex} style={item.indent > base ? { marginLeft: item.indent - base } : undefined}>{mdInline(item.text)}</li>
          ))}
        </Tag>,
      );
      continue;
    }
    const next = lines[index + 1];
    if (line.trim().startsWith('|') && next !== undefined && isTableSeparator(next)) {
      const cells = (row: string): string[] => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
      const head = cells(line);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length) {
        const current = lines[index];
        if (current === undefined || !current.trim().startsWith('|')) break;
        rows.push(cells(current));
        index += 1;
      }
      out.push(
        <table key={key++}>
          <thead>
            <tr>{head.map((cell, cellIndex) => <th key={cellIndex} className="th">{mdInline(cell)}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex} className="td">{mdInline(cell)}</td>)}</tr>
            ))}
          </tbody>
        </table>,
      );
      continue;
    }
    const paragraph: string[] = [];
    while (index < lines.length) {
      const current = lines[index];
      if (current === undefined || current.trim() === '' || isBlockStart(current)) break;
      paragraph.push(current.trim());
      index += 1;
    }
    out.push(<p key={key++}>{mdInline(paragraph.join(' '))}</p>);
  }
  return out;
}

/** 源码视图里按查询切段，命中处高亮。 */
function highlighted(lineText: string, query: string): ReactNode {
  if (query === '') return lineText;
  const parts = lineText.split(new RegExp(`(${escapeRe(query)})`, 'gi'));
  return parts.map((part, partIndex) => partIndex % 2 === 1
    ? <mark key={partIndex} style={{ background: 'var(--runbg)', color: 'var(--fg)', borderRadius: 2 }}>{part}</mark>
    : part);
}

export function FilesPage({ api, project, taskId }: {
  api: Api;
  project: ProjectRow;
  taskId: string | null;
}): JSX.Element {
  const projectId = project.projectId;

  const [view, setView] = useState<WorktreesView | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);
  const [ws, setWs] = useState<string>(taskId ?? 'main');

  const [tree, setTree] = useState<Record<string, FileEntry[]>>({});
  const [loadingDirs, setLoadingDirs] = useState<Record<string, boolean>>({});
  const [dirErrors, setDirErrors] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);

  const [doc, setDoc] = useState<Doc | null>(null);
  const [docLoading, setDocLoading] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [rendered, setRendered] = useState(true);

  const [findOpen, setFindOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');

  const treeGen = useRef(0);
  const docGen = useRef(0);

  const taskIdForWs = ws === 'main' ? undefined : ws;
  const rawUrl = useCallback((path: string): string =>
    `/api/v1/project-files/${encodeURIComponent(projectId)}/${path.split('/').map(encodeURIComponent).join('/')}`, [projectId]);
  // project-files 原始地址只服务 main 工作区（路由不接受 taskId）。
  const rawAvailable = ws === 'main';

  useEffect(() => {
    if (taskId !== null) setWs(taskId);
  }, [taskId]);

  const loadWorktrees = useCallback(async (): Promise<void> => {
    try {
      setView(await methods.worktrees(api, projectId));
      setViewError(null);
    } catch (loadError) {
      setViewError(errorText(loadError));
    }
  }, [api, projectId]);

  useEffect(() => {
    void loadWorktrees();
  }, [loadWorktrees]);

  // 传入的 taskId 必须真的对应一个 Worktree，否则退回 main。
  useEffect(() => {
    if (view === null) return;
    if (ws !== 'main' && !view.worktrees.some((row) => row.taskId === ws)) setWs('main');
  }, [view, ws]);

  const loadDir = useCallback(async (dir: string): Promise<void> => {
    const gen = treeGen.current;
    let known = false;
    setTree((current) => {
      if (current[dir] !== undefined) known = true;
      return current;
    });
    if (known) return;
    setLoadingDirs((current) => ({ ...current, [dir]: true }));
    setDirErrors((current) => {
      const next = { ...current };
      delete next[dir];
      return next;
    });
    try {
      const collected: FileEntry[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const result = await methods.filesList(api, {
          projectId,
          ...(dir === '' ? {} : { path: dir }),
          ...(taskIdForWs === undefined ? {} : { taskId: taskIdForWs }),
          limit: PAGE_LIMIT,
          ...(cursor === null ? {} : { cursor }),
        });
        collected.push(...result.entries);
        cursor = result.nextCursor;
        if (cursor === null) break;
      }
      if (gen !== treeGen.current) return;
      collected.sort(sortEntries);
      setTree((current) => ({ ...current, [dir]: collected }));
    } catch (loadError) {
      if (gen !== treeGen.current) return;
      setDirErrors((current) => ({ ...current, [dir]: errorText(loadError) }));
    } finally {
      setLoadingDirs((current) => {
        const next = { ...current };
        delete next[dir];
        return next;
      });
    }
  }, [api, projectId, taskIdForWs]);

  // 换工作区：清空树和选择，重新从根读取。
  useEffect(() => {
    treeGen.current += 1;
    docGen.current += 1;
    setTree({});
    setLoadingDirs({});
    setDirErrors({});
    setExpanded(new Set());
    setSelected(null);
    setDoc(null);
    setDocError(null);
    setDocLoading(false);
    setQuery('');
    setFindOpen(false);
    void loadDir('');
  }, [loadDir, ws]);

  // 没有选中文件时：优先 README.md，否则根目录第一个文件。
  useEffect(() => {
    const root = tree[''];
    if (root === undefined) return;
    setSelected((current) => {
      if (current !== null) return current;
      const files = root.filter((entry) => entry.type !== 'directory');
      const readme = files.find((entry) => entry.name.toLowerCase() === 'readme.md');
      return readme?.path ?? files[0]?.path ?? null;
    });
  }, [tree]);

  useEffect(() => {
    if (selected === null) {
      setDoc(null);
      setDocError(null);
      setDocLoading(false);
      return;
    }
    const gen = docGen.current;
    setDocLoading(true);
    setDocError(null);
    setRendered(true);
    void (async () => {
      try {
        const result = await methods.filesRead(api, {
          projectId,
          path: selected,
          ...(taskIdForWs === undefined ? {} : { taskId: taskIdForWs }),
        });
        if (gen !== docGen.current) return;
        setDoc({
          path: result.path,
          version: result.version,
          size: result.size,
          truncated: result.truncated,
          binary: result.binary,
          mimeType: result.mimeType,
          text: result.text,
        });
      } catch (readError) {
        if (gen !== docGen.current) return;
        setDoc(null);
        setDocError(errorText(readError));
      } finally {
        if (gen === docGen.current) setDocLoading(false);
      }
    })();
  }, [api, projectId, selected, taskIdForWs]);

  const toggleDir = useCallback((dir: string): void => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(dir)) next.delete(dir);
      else next.add(dir);
      return next;
    });
    void loadDir(dir);
  }, [loadDir]);

  const text = doc?.text ?? '';
  const findQuery = query.trim();
  const hits = useMemo<LineHit[]>(() => {
    if (findQuery === '' || text === '') return [];
    const needle = findQuery.toLowerCase();
    const found: LineHit[] = [];
    text.split('\n').forEach((lineText, lineIndex) => {
      if (found.length >= MAX_HITS) return;
      if (lineText.toLowerCase().includes(needle)) {
        found.push({ line: lineIndex + 1, text: lineText.trim().slice(0, 90) });
      }
    });
    return found;
  }, [findQuery, text]);

  const gotoHit = useCallback((line: number): void => {
    setRendered(false);
    window.setTimeout(() => {
      document.getElementById(`v6-files-ln-${line}`)?.scrollIntoView({ block: 'center' });
    }, 60);
  }, []);

  const isMarkdown = doc !== null && !doc.binary
    && (/\.(md|markdown|mdown|mkd)$/i.test(doc.path) || doc.mimeType === 'text/markdown' || doc.mimeType === 'text/x-markdown');
  const isImage = doc !== null && doc.mimeType.startsWith('image/');
  const isVideo = doc !== null && doc.mimeType.startsWith('video/');

  const dirHasMatch = useCallback((dir: string, needle: string, depth = 0): boolean => {
    if (needle === '' || depth > 4) return false;
    const entries = tree[dir];
    if (entries === undefined) return false;
    return entries.some((entry) =>
      entry.path.toLowerCase().includes(needle)
      || (entry.type === 'directory' && dirHasMatch(entry.path, needle, depth + 1)));
  }, [tree]);

  const renderEntries = (dir: string, depth: number): ReactNode => {
    const entries = tree[dir];
    if (entries === undefined) {
      const indent = `0 ${8 + depth * 14}px`;
      if (loadingDirs[dir] === true) return <div key={`${dir}-loading`} className="t11 f3" style={{ padding: `2px 8px 2px ${8 + depth * 14}px` }}>读取中…</div>;
      if (dirErrors[dir] !== undefined) return <div key={`${dir}-error`} className="t11 c-bad" style={{ padding: indent, whiteSpace: 'pre-wrap' }}>{dirErrors[dir]}</div>;
      return null;
    }
    const needle = filter.trim().toLowerCase();
    const visible = needle === '' ? entries : entries.filter((entry) =>
      entry.path.toLowerCase().includes(needle)
      || (entry.type === 'directory' && (dirHasMatch(entry.path, needle) || tree[entry.path] === undefined)));
    return (
      <Fragment key={dir}>
        {visible.map((entry) => {
          const isDir = entry.type === 'directory';
          const open = expanded.has(entry.path);
          const active = selected === entry.path;
          return (
            <button
              key={entry.path}
              type="button"
              className="row ell"
              style={{
                height: 28,
                flex: 'none',
                width: '100%',
                padding: `0 8px 0 ${8 + depth * 14}px`,
                borderRadius: 5,
                border: 0,
                background: active ? 'var(--sel)' : 'transparent',
                textAlign: 'left',
              }}
              title={entry.path}
              onClick={() => {
                if (isDir) toggleDir(entry.path);
                else setSelected(entry.path);
              }}
            >
              <span className="f3" style={{ width: 12, flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                {isDir && <Icon name={open ? 'chevron' : 'right'} />}
              </span>
              <span
                className="ell mono"
                style={{ fontSize: 12, color: isDir ? 'var(--fg)' : 'var(--f2)', fontWeight: active ? 600 : 400 }}
              >
                {entry.name}{isDir ? '/' : ''}
              </span>
            </button>
          );
        })}
        {visible.map((entry) =>
          entry.type === 'directory' && expanded.has(entry.path) ? renderEntries(entry.path, depth + 1) : null)}
      </Fragment>
    );
  };

  let dirLabel = '';
  if (selected !== null) {
    const slash = selected.lastIndexOf('/');
    dirLabel = slash < 0 ? '' : selected.slice(0, slash + 1);
  }
  const mainLabel = view?.main.branch ?? 'main';

  return (
    <div className="main" data-testid="v6-files">
      <header className="hd">
        <span className="mono t12 f2 ell" style={{ maxWidth: 240, flex: 'none' }}>{dirLabel}</span>
        <span className="mono t12 b6 ell" style={{ flex: 'none' }}>{selected === null ? '未选择文件' : fileNameOf(selected)}</span>
        <span className="sp" />
        <span className="row t12 f2" style={{ gap: 6, flex: 'none' }}>
          查看
          <span className="scope-switch" style={{ height: 26 }}>
            <button
              type="button"
              className={ws === 'main' ? 'on' : ''}
              style={{ height: 24, padding: '0 10px', fontSize: 12 }}
              onClick={() => setWs('main')}
            >
              {mainLabel}
            </button>
            {(view?.worktrees ?? []).map((row) => (
              <button
                key={row.taskId}
                type="button"
                className={ws === row.taskId ? 'on' : ''}
                style={{ height: 24, padding: '0 10px', fontSize: 12 }}
                disabled={!row.exists}
                title={row.exists ? row.goal : '这个 Task 的工作区已不存在'}
                onClick={() => setWs(row.taskId)}
              >
                ⎇ {row.branchName ?? row.taskId}
              </button>
            ))}
          </span>
        </span>
        {isMarkdown && (
          <span className="scope-switch" style={{ height: 26, flex: 'none' }}>
            <button type="button" className={rendered ? 'on' : ''} style={{ height: 24, padding: '0 10px', fontSize: 12 }} onClick={() => setRendered(true)}>渲染</button>
            <button type="button" className={rendered ? '' : 'on'} style={{ height: 24, padding: '0 10px', fontSize: 12 }} onClick={() => setRendered(false)}>源码</button>
          </span>
        )}
        <button
          type="button"
          className="btn sm"
          style={{ flex: 'none' }}
          aria-pressed={findOpen}
          onClick={() => {
            if (findOpen) setQuery('');
            setFindOpen((open) => !open);
          }}
        >
          <Icon name="search" />
          查找
        </button>
        {selected !== null && rawAvailable ? (
          <a className="btn sm" style={{ flex: 'none' }} href={`${rawUrl(selected)}?download=1`} download={fileNameOf(selected)}>
            <Icon name="download" />
            下载
          </a>
        ) : (
          <span className="btn sm" style={{ flex: 'none', opacity: 0.45 }} title={rawAvailable ? '先选择一个文件' : '原始文件地址只服务 main 工作区；Worktree 里的文件无法下载'}>
            <Icon name="download" />
            下载
          </span>
        )}
      </header>

      {findOpen && (
        <div className="row" style={{ flex: 'none', padding: '8px 20px', gap: 10, borderBottom: '1px solid var(--ln)', background: 'var(--bg)' }}>
          <div className="fld" style={{ width: 280, height: 30, flex: 'none' }}>
            <Icon name="search" />
            <input
              autoFocus
              value={query}
              placeholder="在当前文件中查找"
              onChange={(event) => setQuery(event.target.value)}
              style={{ border: 0, background: 'transparent', flex: 1, minWidth: 0, fontSize: 13 }}
            />
          </div>
          {findQuery !== '' && (
            <span className="t12 f2" style={{ flex: 'none' }}>{hits.length === 0 ? '没有匹配' : `${hits.length} 处`}</span>
          )}
          {hits.length > 0 && (
            <div className="row" style={{ gap: 6, overflow: 'auto', flex: 1, minWidth: 0, padding: '2px 0' }}>
              {hits.map((hit) => (
                <button
                  key={hit.line}
                  type="button"
                  className="chip mono t11"
                  title={hit.text}
                  onClick={() => gotoHit(hit.line)}
                >
                  行 {hit.line}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className="btn gh ic sm"
            style={{ flex: 'none' }}
            aria-label="关闭查找"
            onClick={() => {
              setFindOpen(false);
              setQuery('');
            }}
          >
            <Icon name="close" />
          </button>
        </div>
      )}

      <div className="row sp" style={{ alignItems: 'stretch', overflow: 'hidden' }}>
        <aside
          className="col"
          style={{ width: TREE_WIDTH, flex: 'none', borderRight: '1px solid var(--ln)', background: 'var(--bg)', padding: '10px 8px 8px', overflow: 'auto', gap: 1 }}
        >
          <div className="fld" style={{ height: 30, marginBottom: 8, flex: 'none' }}>
            <span className="f3" style={{ display: 'inline-flex' }}><Icon name="search" /></span>
            <input
              value={filter}
              placeholder="筛选路径"
              onChange={(event) => setFilter(event.target.value)}
              style={{ border: 0, background: 'transparent', flex: 1, minWidth: 0, fontSize: 12 }}
            />
          </div>
          {renderEntries('', 0)}
          <span className="sp" />
          <span className="t11 f3" style={{ padding: '8px 8px 2px', flex: 'none' }}>只读。不执行文件，不渲染 HTML。</span>
        </aside>

        <section className="col sp" style={{ overflow: 'auto', padding: '24px 28px', minHeight: 0 }}>
          {docLoading && <div className="loading">读取中…</div>}
          {!docLoading && docError !== null && <ErrorNote>{docError}</ErrorNote>}
          {!docLoading && docError === null && selected === null && (
            tree[''] === undefined
              ? <div className="loading">读取目录中…</div>
              : <div className="empty-note">{dirErrors[''] !== undefined ? '这个工作区的根目录读不出来，请先解决左侧的错误。' : '从左侧选择要查看的文件。'}</div>
          )}
          {!docLoading && docError === null && doc !== null && doc.binary && (
            <div className="col" style={{ gap: 12, maxWidth: '100%' }}>
              {isImage && rawAvailable && (
                <img
                  src={rawUrl(doc.path)}
                  alt={fileNameOf(doc.path)}
                  style={{ maxWidth: '100%', maxHeight: '70vh', borderRadius: 8, border: '1px solid var(--ln)' }}
                />
              )}
              {isVideo && rawAvailable && (
                <video
                  src={rawUrl(doc.path)}
                  controls
                  style={{ maxWidth: '100%', maxHeight: '70vh', borderRadius: 8, border: '1px solid var(--ln)' }}
                />
              )}
              {(!isImage && !isVideo) || !rawAvailable ? (
                <div className="empty-note">
                  {rawAvailable ? '二进制文件，无法直接预览。可用「下载」保存后打开。' : 'Worktree 里的二进制文件无法在这里预览；原始文件地址只服务 main 工作区。'}
                </div>
              ) : null}
              <span className="mono t12 f3">{doc.mimeType} · {doc.size} 字节</span>
            </div>
          )}
          {!docLoading && docError === null && doc !== null && !doc.binary && (
            <div className="col" style={{ gap: 12, minWidth: 0 }}>
              {isMarkdown && rendered ? (
                <div
                  className="col"
                  style={{ maxWidth: 760, gap: 12 }}
                  onClick={(event) => {
                    const anchor = (event.target as HTMLElement).closest('a');
                    if (anchor === null) return;
                    event.preventDefault();
                    const href = anchor.getAttribute('href') ?? '';
                    if (href === '' || href.startsWith('#')) return;
                    if (/^https?:\/\//i.test(href) || href.startsWith('mailto:')) {
                      window.open(href, '_blank', 'noopener,noreferrer');
                      return;
                    }
                    setSelected(href.replace(/^\.\//, '').split('#')[0] ?? '');
                  }}
                >
                  {mdBlocks(text)}
                </div>
              ) : (
                <div style={{ background: 'var(--in)', borderRadius: 8, padding: '10px 0', overflow: 'auto', alignSelf: 'stretch' }}>
                  {text.split('\n').map((lineText, lineIndex) => (
                    <div key={lineIndex} id={`v6-files-ln-${lineIndex + 1}`} className="row" style={{ gap: 0 }}>
                      <span className="mono t11 f3" style={{ width: 52, flex: 'none', textAlign: 'right', padding: '0 10px', userSelect: 'none' }}>{lineIndex + 1}</span>
                      <span className="mono" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', flex: 1, paddingRight: 16 }}>
                        {highlighted(lineText, findQuery.toLowerCase())}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {doc.truncated && (
                <div className="t12 f3">文件过大，只显示前一部分；完整内容请用「下载」保存后查看。</div>
              )}
              {viewError !== null && <div className="t12 f3">工作区信息读取失败：{viewError}</div>}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

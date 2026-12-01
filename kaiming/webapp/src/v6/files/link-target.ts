/**
 * Where a link in chat, a Plan or a report points.
 *
 * The workbench never rewrites the text it is reading. Agents write host paths with optional line
 * suffixes (`/Users/…/AGENTS.md:24`); the browser cannot open those, so the decision is made at
 * click time, from the path itself, against the project root the shell already knows.
 *
 * This is the v6 copy of the classic resolver. v6 does not import classic code (see
 * `v6-isolation`), and this copy additionally understands the `:line` suffix FilesPage accepts.
 */
export type LinkTarget =
  /** A real URL: hand it to the browser, in its own tab. */
  | { readonly kind: 'external'; readonly href: string }
  /** A fragment inside the current document: let the browser scroll. */
  | { readonly kind: 'anchor' }
  /** A file inside the open project, as a project-relative path plus an optional 1-based line. */
  | { readonly kind: 'project'; readonly path: string; readonly line: number | null }
  /** A host path that is not inside this project: the viewer cannot reach it, and says so. */
  | { readonly kind: 'outside'; readonly path: string };

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const LINE_SUFFIX = /^(.*):(\d+)$/;

/**
 * Resolve one `href` written in a document.
 *
 * `projectRealPath` is the project's own absolute path (what the server opened); `baseDir` is the
 * project-relative directory of the document that holds the link, so `./shots/a.png` in
 * `.dev/work/t-x/r1.md` means `.dev/work/t-x/shots/a.png`.
 */
export function resolveLink(href: string, projectRealPath: string, baseDir = ''): LinkTarget {
  const trimmed = href.trim();
  if (trimmed === '' || trimmed.startsWith('#')) return { kind: 'anchor' };

  // A `file://` URL is a host path with a scheme: read it as a path, not as something to fetch.
  if (trimmed.startsWith('file://')) {
    return resolvePath(fileUrlPath(trimmed), projectRealPath, baseDir);
  }
  if (SCHEME.test(trimmed)) return { kind: 'external', href: trimmed };

  const pathOnly = decodePath(trimmed.replace(/[?#].*$/, ''));
  if (pathOnly === '') return { kind: 'anchor' };
  return resolvePath(pathOnly, projectRealPath, baseDir);
}

/** `/v6/files` is the only file viewer; the path and line are the entry point it already reads. */
export function fileHref(
  projectId: string,
  path: string,
  line: number | null = null,
  taskId: string | null = null,
): string {
  const params = new URLSearchParams();
  params.set('project', projectId);
  if (taskId !== null && taskId !== '') params.set('task', taskId);
  params.set('path', path);
  if (line !== null && line > 0) params.set('line', String(line));
  return `/v6/files?${params.toString()}`;
}

function resolvePath(path: string, projectRealPath: string, baseDir: string): LinkTarget {
  const split = splitLine(path);
  if (split.path === '') return { kind: 'anchor' };
  if (split.path.startsWith('/')) return classifyAbsolute(split.path, projectRealPath, split.line);
  return classifyRelative(split.path, baseDir, split.line);
}

/**
 * `AGENTS.md:24` is a path plus a line. Zero is not a line: leave it in the path so a genuinely
 * unusual filename is not silently rewritten into a different target.
 */
function splitLine(path: string): { readonly path: string; readonly line: number | null } {
  const match = LINE_SUFFIX.exec(path);
  const line = match === null || match[2] === undefined ? 0 : Number(match[2]);
  if (match === null || match[1] === undefined || !Number.isSafeInteger(line) || line <= 0) {
    return { path, line: null };
  }
  return { path: match[1], line };
}

/** An absolute path: project-relative when it lives under the project root, otherwise outside. */
function classifyAbsolute(path: string, projectRealPath: string, line: number | null): LinkTarget {
  const root = normalizeAbsolute(projectRealPath);
  const full = normalizeAbsolute(path);
  if (root !== '' && full !== root && full.startsWith(`${root}/`)) {
    return { kind: 'project', path: full.slice(root.length + 1), line };
  }
  if (root !== '' && full === root) return { kind: 'project', path: '.', line };
  return { kind: 'outside', path: full };
}

/** A relative path: joined to the document's own directory, and never above the project root. */
function classifyRelative(path: string, baseDir: string, line: number | null): LinkTarget {
  const parts = baseDir.split('/').filter((part) => part !== '' && part !== '.');
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      // Walking above the root is not a file in this project: it is a path the reader cannot open,
      // and pretending otherwise would silently read a different file.
      if (parts.length === 0) return { kind: 'outside', path };
      parts.pop();
      continue;
    }
    parts.push(segment);
  }
  return { kind: 'project', path: parts.length === 0 ? '.' : parts.join('/'), line };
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

/** A file URL's pathname, including authority forms such as `file://localhost/Users/...`. */
function fileUrlPath(value: string): string {
  try {
    return decodePath(new URL(value).pathname);
  } catch {
    return decodePath(value.slice('file://'.length).replace(/[?#].*$/, ''));
  }
}

/** The `href` of the anchor a click landed on, if it landed on one. */
export function hrefOfEvent(target: EventTarget | null): string | undefined {
  if (!(target instanceof Element)) return undefined;
  const anchor = target.closest('a[href]');
  if (anchor === null) return undefined;
  return anchor.getAttribute('href') ?? undefined;
}

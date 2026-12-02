import { useRef, useState, type JSX } from 'react';
import type { RpcClient } from '../data/rpc';
import type { ProjectRow } from '../data/useWorkspace';
import { StateGlyph, Icon } from '../design/Icon';
import { useI18n, type Translate } from '../i18n/I18nProvider';

interface BrowseEntry {
  readonly path: string;
  readonly parent: string | null;
  readonly directories: readonly string[];
}

export interface ProjectSwitcherProps {
  readonly rpc: RpcClient;
  readonly projects: readonly ProjectRow[];
  readonly activeProjectId: string | null;
  readonly projectTabIds: readonly string[];
  readonly canAddProjectTab: boolean;
  readonly onAddProjectTab: (project: ProjectRow) => void;
  readonly onOpenProject: (project: ProjectRow) => void;
  readonly onAdd: (path: string) => Promise<void>;
  readonly onClose: () => void;
}

export function ProjectSwitcher({ rpc, projects, activeProjectId, projectTabIds, canAddProjectTab, onAddProjectTab, onOpenProject, onAdd, onClose }: ProjectSwitcherProps): JSX.Element {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [path, setPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [browse, setBrowse] = useState<BrowseEntry | null>(null);
  const [browseBusy, setBrowseBusy] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const browseSeq = useRef(0);
  const q = query.trim().toLowerCase();
  const visible = projects.filter((project) => q === '' || project.realPath.toLowerCase().includes(q));
  const running = visible.filter((project) => (project.runningSessions ?? 0) > 0 || (project.pendingDecisions ?? 0) > 0);
  const others = visible.filter((project) => !running.some((entry) => entry.projectId === project.projectId));

  const openBrowser = async (target?: string): Promise<void> => {
    if (browseBusy) return;
    const sequence = browseSeq.current + 1;
    browseSeq.current = sequence;
    setBrowseBusy(true);
    setBrowseError(null);
    try {
      const read = await rpc.call<BrowseEntry>(
        'fs.browse',
        target === undefined || target.trim() === '' ? {} : { path: target.trim() },
      );
      if (browseSeq.current !== sequence) return;
      setBrowse(read);
    } catch (cause) {
      if (browseSeq.current !== sequence) return;
      setBrowseError(t('switcher.dirFailed', { reason: cause instanceof Error ? cause.message : String(cause) }));
    } finally {
      if (browseSeq.current === sequence) setBrowseBusy(false);
    }
  };

  const enterDirectory = (entry: BrowseEntry, child: string): void => {
    const next = entry.path === '/' ? `/${child}` : `${entry.path.replace(/\/+$/, '')}/${child}`;
    void openBrowser(next);
  };

  const closeBrowser = (): void => {
    browseSeq.current += 1;
    setBrowse(null);
    setBrowseBusy(false);
    setBrowseError(null);
  };

  const stopAdding = (): void => {
    closeBrowser();
    setAdding(false);
    setError(null);
  };

  const row = (project: ProjectRow): JSX.Element => {
    const waiting = project.pendingDecisions ?? 0;
    const live = project.runningSessions ?? 0;
    const inTabs = projectTabIds.includes(project.projectId);
    return (
      <div key={project.projectId} className="switcher-row-wrap">
        <button
          type="button"
          className={`switcher-row${project.projectId === activeProjectId ? ' on' : ''}`}
          onClick={() => {
            onOpenProject(project);
            onClose();
          }}
        >
          <StateGlyph kind={project.directoryExists ? waiting > 0 ? 'decide' : live > 0 ? 'run' : 'idle' : 'block'} size={13} />
          <span className="col sp" style={{ gap: 1, textAlign: 'left' }}>
            <span className="row" style={{ gap: 6 }}>
              <span className="t13 b5 ell">{baseName(project.realPath)}</span>
              {!project.directoryExists && <span className="t11 c-bad">{t('switcher.directoryMissing')}</span>}
            </span>
            <span className="t12 f3 ell">{displayPath(project.realPath)}</span>
          </span>
          {project.directoryExists && (waiting > 0 ? <span className="t12 f2">{t('switcher.waitingCount', { count: waiting })}</span> : live > 0 ? <span className="t12 f2">{t('switcher.runningCount', { count: live })}</span> : null)}
          <span className="t12 f3" style={{ minWidth: 64, textAlign: 'right' }}>{relativeTime(project.lastActivityAt ?? project.updatedAt, t)}</span>
          <Icon name="chevron" size={12} />
        </button>
        {!inTabs && (
          <button
            type="button"
            className="switcher-add"
            disabled={!canAddProjectTab}
            aria-label={canAddProjectTab ? t('switcher.addToNav') : t('switcher.navFull')}
            title={canAddProjectTab ? t('switcher.addToNavTitle') : t('switcher.navFull')}
            data-testid="v6-add-project-to-nav"
            data-add-project-id={project.projectId}
            onClick={() => onAddProjectTab(project)}
          >
            <Icon name="plus" size={13} />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog switcher" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label={t('switcher.title')}>
        <div className="row" style={{ padding: '12px 14px', borderBottom: '1px solid var(--ln)' }}>
          <span className="b6">{t('switcher.title')}</span>
          <span className="sp" />
          <button type="button" className="btn gh ic sm" aria-label={t('common.close')} onClick={onClose}><Icon name="close" size={13} /></button>
        </div>
        <div className="col" style={{ padding: 12, gap: 8, minHeight: 0, overflow: 'auto' }}>
          <input className="inp" autoFocus placeholder={t('switcher.search')} value={query} onChange={(event) => setQuery(event.target.value)} />
          {running.length > 0 && (
            <div className="col" style={{ gap: 2 }}>
              <span className="cap" style={{ padding: '6px 2px 2px' }}>{t('switcher.running', { count: running.length })}</span>
              {running.map(row)}
            </div>
          )}
          {others.length > 0 && (
            <div className="col" style={{ gap: 2 }}>
              <span className="cap" style={{ padding: '6px 2px 2px' }}>{t('switcher.other', { count: others.length })}</span>
              {others.map(row)}
            </div>
          )}
          {visible.length === 0 && <span className="t12 f3">{t('switcher.noMatch')}</span>}
          {!canAddProjectTab && visible.length > 0 && (
            <span className="t12 f3" style={{ padding: '2px 2px 0' }}>{t('switcher.navFull')}</span>
          )}
        </div>
        <div className="col" style={{ borderTop: '1px solid var(--ln)', padding: 12, gap: 8 }}>
          {adding ? (
            <div className="col" style={{ gap: 6 }}>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <input className="inp sp" style={{ minWidth: 180 }} placeholder={t('switcher.pathPlaceholder')} value={path} onChange={(event) => setPath(event.target.value)} />
                <button type="button" className="btn gh sm" disabled={browseBusy} onClick={() => void openBrowser(path.trim() === '' ? undefined : path.trim())}>
                  {browseBusy ? t('switcher.reading') : t('common.browse')}
                </button>
                <button
                  type="button"
                  className="btn pri sm"
                  disabled={busy || path.trim() === ''}
                  onClick={() => {
                    setBusy(true);
                    setError(null);
                    void onAdd(path.trim())
                      .then(() => { setPath(''); stopAdding(); onClose(); })
                      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
                      .finally(() => setBusy(false));
                  }}
                >
                  {busy ? t('switcher.adding') : t('common.add')}
                </button>
                <button type="button" className="btn gh sm" onClick={stopAdding}>{t('common.cancel')}</button>
              </div>
              {browseError !== null && <span className="err t12">{browseError}</span>}
              {browse !== null && (
                <div className="card col switcher-picker" role="group" aria-label={t('switcher.pickDirectory')}>
                  <div className="row" style={{ gap: 8 }}>
                    <span className="mono t12 f2 ell sp" title={browse.path}>{browse.path}</span>
                    <button type="button" className="btn sm" disabled={browseBusy || browse.parent === null} onClick={() => void openBrowser(browse.parent ?? undefined)}>{t('common.up')}</button>
                  </div>
                  <div className="col switcher-dirs">
                    {browse.directories.length === 0 && <span className="t12 f3">{t('switcher.noSubdirectories')}</span>}
                    {browse.directories.map((child) => (
                      <button key={child} type="button" className="switcher-dir" disabled={browseBusy} onClick={() => enterDirectory(browse, child)}>
                        <Icon name="folder" size={13} />
                        <span className="mono ell">{child}</span>
                      </button>
                    ))}
                  </div>
                  <div className="row">
                    <button type="button" className="btn gh sm" onClick={closeBrowser}>{t('common.back')}</button>
                    <span className="sp" />
                    <button type="button" className="btn pri sm" disabled={browseBusy} onClick={() => { setPath(browse.path); closeBrowser(); }}>{t('switcher.useDirectory')}</button>
                  </div>
                </div>
              )}
              {error !== null && <span className="err t12">{error}</span>}
            </div>
          ) : (
            <div className="row">
              <span className="t12 f3 sp">{t('switcher.addHint')}</span>
              <button type="button" className="btn sm" onClick={() => setAdding(true)}>
                <Icon name="plus" size={13} />{t('switcher.add')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function baseName(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  const index = trimmed.lastIndexOf('/');
  return index >= 0 ? trimmed.slice(index + 1) : trimmed;
}

function displayPath(path: string): string {
  return path.replace(/^\/Users\/[^/]+/, '~').replace(/^\/home\/[^/]+/, '~');
}

function relativeTime(iso: string | null | undefined, t: Translate): string {
  if (iso === null || iso === undefined || iso === '') return '';
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return '';
  const delta = Date.now() - time;
  if (delta < 60_000) return t('common.justNow');
  const minutes = Math.floor(delta / 60_000);
  if (delta < 3_600_000) return minutes === 1 ? t('common.minuteAgo') : t('common.minutesAgo', { count: minutes });
  const hours = Math.floor(delta / 3_600_000);
  if (delta < 86_400_000) return hours === 1 ? t('common.hourAgo') : t('common.hoursAgo', { count: hours });
  if (delta < 172_800_000) return t('common.yesterday');
  const days = Math.floor(delta / 86_400_000);
  if (delta < 7 * 86_400_000) return days === 1 ? t('common.dayAgo') : t('common.daysAgo', { count: days });
  if (delta < 30 * 86_400_000) return t('common.lastWeek');
  const months = Math.max(1, Math.floor(delta / (30 * 86_400_000)));
  return months === 1 ? t('common.monthAgo') : t('common.monthsAgo', { count: months });
}

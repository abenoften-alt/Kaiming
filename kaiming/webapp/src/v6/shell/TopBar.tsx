import type { JSX } from 'react';
import type { ProjectRow } from '../data/useWorkspace';
import type { RuntimeStatus } from '../data/runtime';
import { Icon, StateGlyph } from '../design/Icon';
import { useI18n } from '../i18n/I18nProvider';

export interface TopBarProps {
  readonly projects: readonly ProjectRow[];
  readonly activeProjectId: string | null;
  /** Stable project-tab order. Selecting a project never rewrites this list. */
  readonly projectTabIds: readonly string[];
  readonly runtime: RuntimeStatus;
  readonly onOpenProject: (project: ProjectRow) => void;
  readonly onOpenSwitcher: () => void;
  readonly onAddProjectTab: () => void;
  readonly onRemoveProjectTab: () => void;
  readonly onHome: () => void;
  readonly onSettings: () => void;
}

/**
 * The top bar carries a user-owned, stable set of project tabs. The selected project only changes
 * which tab is highlighted; it never moves to the front, so clicking a project keeps every label
 * where it was. `+ Project` opens the switcher to add one, `− Project` hides one of the other tabs
 * (the project itself, its sessions and its data stay untouched). Everything outside the set
 * remains in the switcher; a long name is the one thing that yields when the bar gets tight.
 */
export function TopBar({
  projects,
  activeProjectId,
  projectTabIds,
  runtime,
  onOpenProject,
  onOpenSwitcher,
  onAddProjectTab,
  onRemoveProjectTab,
  onHome,
  onSettings,
}: TopBarProps): JSX.Element {
  const { t } = useI18n();
  const tabs = stableProjectTabs(projects, projectTabIds);
  const otherCount = Math.max(0, projects.length - tabs.length);
  const removable = tabs.some((project) => project.projectId !== activeProjectId);
  const sandbox = runtime.sandbox;

  return (
    <header className="row" aria-label={t('shell.aria.top')} style={{ height: 48, flex: 'none', padding: '0 16px', gap: 4, background: 'var(--sf)', borderBottom: '1px solid var(--ln)' }} data-testid="v6-top">
      <button type="button" className="row" style={{ gap: 8, padding: '0 14px 0 0', border: 0, background: 'transparent', color: 'var(--fg)' }} onClick={onHome} data-testid="v6-home">
        <span style={{ width: 24, height: 24, borderRadius: 6, background: 'var(--ink)', color: 'var(--inkfg)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 12 }}>{t('brand.mark')}</span>
        <span className="b6 top-brand-name">{t('brand.name')}</span>
      </button>
      <span className="t12 f3 top-project-label" style={{ paddingRight: 6 }}>{t('shell.projects')}</span>
      {tabs.map((project) => {
        const waiting = (project.pendingDecisions ?? 0) > 0;
        return (
          <button
            key={project.projectId}
            type="button"
            className={`row project-tab${project.projectId === activeProjectId ? ' on' : ''}`}
            style={{
              height: 32,
              padding: '0 12px',
              gap: 8,
              borderRadius: 6,
              border: 0,
              background: project.projectId === activeProjectId ? 'var(--sel)' : 'transparent',
              color: 'var(--fg)',
            }}
            onClick={() => onOpenProject(project)}
            aria-current={project.projectId === activeProjectId ? 'page' : undefined}
            title={project.problem ?? project.realPath}
            data-project-id={project.projectId}
          >
            <StateGlyph kind={waiting ? 'decide' : (project.runningSessions ?? 0) > 0 ? 'run' : 'idle'} size={12} />
            <span className="t13 ell">{baseName(project.realPath)}</span>
            {waiting ? <span className="t12 f2">{t('shell.waitingShort')}</span> : (project.runningSessions ?? 0) > 0 ? <span className="t12 f2">{t('shell.runningCount', { count: project.runningSessions ?? 0 })}</span> : null}
          </button>
        );
      })}
      {otherCount > 0 && (
        <button type="button" className="row t12 f3" style={{ border: 0, background: 'transparent', padding: '0 8px', height: 32 }} onClick={onOpenSwitcher} data-testid="v6-other-projects">
          {t('shell.otherProjects', { count: otherCount })}
          <Icon name="chevronDown" size={12} />
        </button>
      )}
      <button
        type="button"
        className="project-tab-action"
        onClick={onAddProjectTab}
        data-testid="v6-add-project-tab"
        aria-label={t('shell.addProjectTabTitle')}
        title={t('shell.addProjectTabTitle')}
      >
        <Icon name="plus" size={12} /><span className="project-tab-action-label">{t('shell.addProjectTab')}</span>
      </button>
      <button
        type="button"
        className="project-tab-action"
        onClick={onRemoveProjectTab}
        disabled={!removable}
        data-testid="v6-remove-project-tab"
        aria-label={removable ? t('shell.removeProjectTabTitle') : t('shell.keepCurrentProjectTitle')}
        title={removable ? t('shell.removeProjectTabTitle') : t('shell.keepCurrentProjectTitle')}
      >
        <span aria-hidden="true">−</span><span className="project-tab-action-label">{t('shell.removeProjectTab')}</span>
      </button>
      <span className="sp" />
      <Capacity runtime={runtime} />
      <span className="row t12 f2 top-sandbox" style={{ gap: 6 }}>
        {sandbox === null ? (
          <>{t('shell.sandboxDash')}</>
        ) : sandbox.active ? (
          <span className="row" style={{ gap: 5, color: 'var(--ok)' }}>
            <span style={{ width: 13, height: 13, borderRadius: 999, background: 'var(--ok)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="check" size={9} />
            </span>
            {t('shell.sandbox', { mode: sandbox.mode })}
          </span>
        ) : (
          <span className="row" style={{ gap: 5, color: 'var(--dec)' }}>
            <StateGlyph kind="decide" size={12} />
            {sandbox.mode === 'off' ? t('shell.protectionOff') : t('shell.sandboxUnavailable')}
          </span>
        )}
      </span>
      <button type="button" className="btn gh ic sm" aria-label={t('shell.aria.settings')} title={t('shell.settings')} onClick={onSettings} data-testid="v6-settings-button">
        <Icon name="gear" size={15} />
      </button>
    </header>
  );
}

/**
 * Resolve the stored ids to rows without reordering. Missing ids are ignored; the caller decides
 * when to append a newly opened project, so a failed read never reshuffles the remaining tabs.
 */
export function stableProjectTabs(projects: readonly ProjectRow[], ids: readonly string[]): ProjectRow[] {
  const byId = new Map(projects.map((project) => [project.projectId, project]));
  return ids.map((id) => byId.get(id)).filter((project): project is ProjectRow => project !== undefined);
}

function Capacity({ runtime }: { runtime: RuntimeStatus }): JSX.Element {
  const { t } = useI18n();
  const { used, max } = runtime.specialists;
  const total = Math.max(max, used, 4);
  return (
    <span className="row t12 f2 top-capacity" style={{ gap: 6 }} title={max === 0 ? t('shell.specialistUnconfigured') : t('shell.specialistRunning', { used, max })}>
      {t('shell.specialists')}
      <span className="row" style={{ gap: 2 }}>
        {Array.from({ length: Math.min(total, 6) }, (_, index) => (
          <span key={index} style={{ width: 5, height: 12, borderRadius: 2, background: index < used ? 'var(--run)' : 'var(--in)' }} />
        ))}
      </span>
      {max === 0 ? t('common.none') : `${used}/${max}`}
    </span>
  );
}

export const MAX_PROJECT_TABS = 4;

/**
 * Add the current project to the user's tab set without moving a tab that is already there. At the
 * cap the last slot yields; existing tabs keep their order and coordinates. A failed open never
 * reaches this helper because the active project does not change.
 */
export function addProjectTab(ids: readonly string[], activeId: string): readonly string[] {
  if (activeId === '' || ids.includes(activeId)) return ids;
  if (ids.length < MAX_PROJECT_TABS) return [...ids, activeId];
  return [...ids.slice(0, MAX_PROJECT_TABS - 1), activeId];
}

/** Hide the rightmost tab that is not the current project; the current tab is never removed. */
export function removeProjectTab(ids: readonly string[], activeId: string): readonly string[] {
  const lastOther = [...ids].reverse().find((id) => id !== activeId);
  return lastOther === undefined ? ids : ids.filter((id) => id !== lastOther);
}

function baseName(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  const index = trimmed.lastIndexOf('/');
  return index >= 0 ? trimmed.slice(index + 1) : trimmed;
}

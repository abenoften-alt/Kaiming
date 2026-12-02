import type { JSX } from 'react';
import type { ProjectRow } from '../data/useWorkspace';
import type { RuntimeStatus } from '../data/runtime';
import { StateGlyph } from '../design/Icon';
import { Icon } from '../design/Icon';

export interface TopBarProps {
  readonly projects: readonly ProjectRow[];
  readonly activeProjectId: string | null;
  readonly runtime: RuntimeStatus;
  readonly onOpenProject: (project: ProjectRow) => void;
  readonly onOpenSwitcher: () => void;
  readonly onHome: () => void;
  readonly onSettings: () => void;
}

export function TopBar({ projects, activeProjectId, runtime, onOpenProject, onOpenSwitcher, onHome, onSettings }: TopBarProps): JSX.Element {
  const tabs = pickProjectTabs(projects, activeProjectId, 3);
  const otherCount = Math.max(0, projects.length - tabs.length);
  const sandbox = runtime.sandbox;

  return (
    <header className="row" style={{ height: 48, flex: 'none', padding: '0 16px', gap: 4, background: 'var(--sf)', borderBottom: '1px solid var(--ln)' }} data-testid="v6-top">
      <button type="button" className="row" style={{ gap: 8, padding: '0 14px 0 0', border: 0, background: 'transparent', color: 'var(--fg)' }} onClick={onHome}>
        <span style={{ width: 24, height: 24, borderRadius: 6, background: 'var(--ink)', color: 'var(--inkfg)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 12 }}>开</span>
        <span className="b6">开明</span>
      </button>
      <span className="t12 f3" style={{ paddingRight: 6 }}>项目</span>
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
          >
            <StateGlyph kind={waiting ? 'decide' : (project.runningSessions ?? 0) > 0 ? 'run' : 'idle'} size={12} />
            <span className={project.projectId === activeProjectId ? 't13 b6 ell' : 't13 ell'}>{baseName(project.realPath)}</span>
            {waiting ? <span className="t12 f2">等你</span> : (project.runningSessions ?? 0) > 0 ? <span className="t12 f2">{project.runningSessions} 在跑</span> : null}
          </button>
        );
      })}
      {otherCount > 0 && (
        <button type="button" className="row t12 f3" style={{ border: 0, background: 'transparent', padding: '0 8px', height: 32 }} onClick={onOpenSwitcher}>
          其他 {otherCount} 个项目
          <Icon name="chevronDown" size={12} />
        </button>
      )}
      <span className="sp" />
      <Capacity runtime={runtime} />
      <span className="row t12 f2" style={{ gap: 6 }}>
        {sandbox === null ? (
          <>沙箱 —</>
        ) : sandbox.active ? (
          <>
            <span className="row" style={{ gap: 5, color: 'var(--ok)' }}>
              <span style={{ width: 13, height: 13, borderRadius: 999, background: 'var(--ok)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="check" size={9} />
              </span>
              沙箱 {sandbox.mode}
            </span>
          </>
        ) : (
          <span className="row" style={{ gap: 5, color: 'var(--dec)' }}>
            <StateGlyph kind="decide" size={12} />
            {sandbox.mode === 'off' ? '保护关闭' : '沙箱不可用'}
          </span>
        )}
      </span>
      <button type="button" className="btn gh ic sm" aria-label="设置" title="设置" onClick={onSettings} data-testid="v6-settings-button">
        <Icon name="gear" size={15} />
      </button>
    </header>
  );
}

/**
 * The top bar carries at most `limit` projects: the open one first, then projects with running or
 * pending work, then the most recently used idle projects. Everything else stays in the switcher;
 * a long project name is the one thing that yields when the bar gets tight.
 */
export function pickProjectTabs(projects: readonly ProjectRow[], activeProjectId: string | null, limit = 3): ProjectRow[] {
  const current = projects.find((project) => project.projectId === activeProjectId) ?? null;
  const active = projects
    .filter((project) => project.projectId !== current?.projectId && ((project.runningSessions ?? 0) > 0 || (project.pendingDecisions ?? 0) > 0))
    .sort((left, right) => activityTime(right) - activityTime(left));
  const recent = projects
    .filter((project) => project.projectId !== current?.projectId && !active.some((entry) => entry.projectId === project.projectId))
    .sort((left, right) => activityTime(right) - activityTime(left));
  const tabs: ProjectRow[] = [];
  for (const project of [current, ...active, ...recent]) {
    if (project !== null && !tabs.some((entry) => entry.projectId === project.projectId)) tabs.push(project);
    if (tabs.length === limit) break;
  }
  return tabs;
}

function activityTime(project: ProjectRow): number {
  const time = Date.parse(project.lastActivityAt ?? project.updatedAt);
  return Number.isNaN(time) ? 0 : time;
}

function Capacity({ runtime }: { runtime: RuntimeStatus }): JSX.Element {
  const { used, max } = runtime.specialists;
  const total = Math.max(max, used, 4);
  return (
    <span className="row t12 f2" style={{ gap: 6 }} title={max === 0 ? '未配置专业名额' : `${used} / ${max} 个专业正在运行`}>
      专业
      <span className="row" style={{ gap: 2 }}>
        {Array.from({ length: Math.min(total, 6) }, (_, index) => (
          <span key={index} style={{ width: 5, height: 12, borderRadius: 2, background: index < used ? 'var(--run)' : 'var(--in)' }} />
        ))}
      </span>
      {max === 0 ? '—' : `${used}/${max}`}
    </span>
  );
}

function baseName(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  const index = trimmed.lastIndexOf('/');
  return index >= 0 ? trimmed.slice(index + 1) : trimmed;
}

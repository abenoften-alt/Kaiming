import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { ProjectRow } from '../../state/useWorkspace';
import type { ConnectionStatus } from '../../state/useSession';
import type { SandboxStatusView } from '../../api/stream';

interface RuntimeStatus {
  readonly specialists: { readonly used: number; readonly max: number };
  readonly sandbox: SandboxStatusView | null;
}

export interface V6TopBarProps {
  readonly projects: readonly ProjectRow[];
  readonly current: ProjectRow | null;
  readonly runtime: RuntimeStatus | null;
  readonly connection: ConnectionStatus;
  readonly globalQuestions: number;
  readonly onSwitch: (project: ProjectRow) => void;
  readonly onOpenSwitcher: () => void;
  readonly onInbox: () => void;
  readonly onSettings: () => void;
  readonly onToggleRail: () => void;
}

function nameOf(project: ProjectRow): string {
  return project.realPath.split('/').filter(Boolean).pop() ?? project.realPath;
}

function stateOf(project: ProjectRow): 'run' | 'dec' | 'idle' {
  if ((project.pendingDecisions ?? 0) > 0) return 'dec';
  if ((project.runningSessions ?? 0) > 0) return 'run';
  return 'idle';
}

function metaOf(project: ProjectRow): string {
  if ((project.pendingDecisions ?? 0) > 0) return `${project.pendingDecisions ?? 0} 等你`;
  if ((project.runningSessions ?? 0) > 0) return `${project.runningSessions ?? 0} 在跑`;
  return '';
}

export function V6TopBar({ projects, current, runtime, connection, globalQuestions, onSwitch, onOpenSwitcher, onInbox, onSettings, onToggleRail }: V6TopBarProps) {
  const { t } = useI18n();
  const [otherOpen, setOtherOpen] = useState(false);
  const otherRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!otherOpen) return;
    const close = (event: MouseEvent): void => {
      if (otherRef.current !== null && !otherRef.current.contains(event.target as Node)) setOtherOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [otherOpen]);

  const running = projects.filter((project) => stateOf(project) !== 'idle');
  const visible = new Map<string, ProjectRow>();
  for (const project of running.slice(0, 3)) visible.set(project.projectId, project);
  if (current !== null) visible.set(current.projectId, current);
  const tabs = [...visible.values()];
  const other = projects.filter((project) => !visible.has(project.projectId));
  const sandbox = runtime?.sandbox;
  const sandboxText =
    sandbox === null || sandbox === undefined
      ? '沙箱 —'
      : sandbox.mode === 'off'
        ? '沙箱 off'
        : sandbox.active
          ? `沙箱 ${sandbox.mode}`
          : '沙箱不可用';
  const specialists = runtime?.specialists;
  const specialistText = specialists === undefined
    ? '专业 —'
    : specialists.max > 0
      ? `专业 ${specialists.used}/${specialists.max}`
      : '专业 —';

  return (
    <header className="v6-top">
      <button type="button" className="v6-brand" onClick={onOpenSwitcher} title={t('project.title')} data-testid="v6-project-switcher">
        <span className="v6-brand-mark">开</span>
        <span className="b6">开明</span>
      </button>
      <span className="v6-top-label">运行中</span>
      {tabs.map((project) => (
        <button
          type="button"
          key={project.projectId}
          className={`v6-project-tab${project.projectId === current?.projectId ? ' on' : ''}${stateOf(project) === 'dec' ? ' dec' : ''}`}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey) {
              window.open(`/v6?project=${encodeURIComponent(project.projectId)}`, '_blank', 'noopener,noreferrer');
              return;
            }
            onSwitch(project);
          }}
          data-testid="v6-project-tab"
        >
          {stateOf(project) !== 'idle' && <span className={`v6-status-dot ${stateOf(project)}`} aria-hidden="true" />}
          <span className="t13 b6 ell">{nameOf(project)}</span>
          {stateOf(project) !== 'idle' && <span className="meta">{metaOf(project)}</span>}
        </button>
      ))}
      {other.length > 0 && (
        <div className="v6-other" ref={otherRef}>
          <button type="button" onClick={() => setOtherOpen((open) => !open)} data-testid="v6-other-projects">
            其他 {other.length} 个项目 <span aria-hidden="true">▾</span>
          </button>
          {otherOpen && (
            <div className="v6-other-menu" role="menu">
              {other.map((project) => (
                <button
                  type="button"
                  key={project.projectId}
                  onClick={() => {
                    setOtherOpen(false);
                    onSwitch(project);
                  }}
                  role="menuitem"
                >
                  <span className={`dot ${stateOf(project)}`} aria-hidden="true">●</span>
                  <span className="ell">{nameOf(project)}</span>
                  <span className="sp" />
                  <span className="f3 t11">{metaOf(project)}</span>
                </button>
              ))}
              <div className="hr" />
              <button type="button" onClick={() => { setOtherOpen(false); onOpenSwitcher(); }} role="menuitem">
                管理项目…
              </button>
            </div>
          )}
        </div>
      )}
      <span className="sp" />
      {globalQuestions > 0 && (
        <button type="button" className="v6-danger-link t12" onClick={onInbox} data-testid="v6-global-inbox">
          <span className="v6-status-diamond" aria-hidden="true">◆</span> {globalQuestions} 件等你决定
        </button>
      )}
      <span className="v6-top-right">
        <span className="v6-prof" title="专业成员并发名额">{specialistText}</span>
        <span className="v6-sandbox" title={sandbox?.reason ?? ''}>{sandboxText}</span>
        <span className="sep" />
        {connection !== 'connected' && (
          <span className="v6-conn" data-state={connection}>
            {connection === 'idle' ? '尚无会话' : connection === 'offline' ? '离线' : connection === 'reconnecting' ? '重连中' : '连接中'}
          </span>
        )}
        <button type="button" className="btn gh ic sm" onClick={onToggleRail} title="会话" aria-label="会话">
          <span aria-hidden="true">≡</span>
        </button>
        <button type="button" className="btn gh ic sm" onClick={onSettings} title="设置" aria-label="设置" data-testid="v6-settings">
          <span aria-hidden="true">⚙</span>
        </button>
      </span>
    </header>
  );
}

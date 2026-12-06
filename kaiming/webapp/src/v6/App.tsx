import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { RpcClient, RpcError } from './data/rpc';
import { I18nProvider, persistLocale, storedLocale, useI18n } from './i18n/I18nProvider';
import { useWorkspace, type ProjectRow, type WorkspaceApi } from './data/useWorkspace';
import { useSession } from './data/useSession';
import { useRuntimeStatus } from './data/runtime';
import { useTheme } from './data/theme';
import { toast } from './data/toast';
import { hrefOf, navigate, projectIdOf, useRoute, type V6Route } from './router';
import { TopBar, MAX_PROJECT_TABS, addProjectTab, addProjectTabToNav as addProjectTabToSet, removeProjectTab } from './shell/TopBar';
import { ProjectRail } from './shell/ProjectRail';
import { MobileNav, type MobileTab } from './shell/MobileNav';
import { useIsMobile, useMobileViewport } from './shell/useMobile';
import { ProjectSwitcher } from './shell/ProjectSwitcher';
import { LoginPage } from './shell/LoginPage';
import { ChatScreen } from './chat/ChatScreen';
import { InboxPage } from './inbox/InboxPage';
import { ProjectPage } from './project/ProjectPage';
import { FilesPage } from './files/FilesPage';
import { WorkspacePage } from './workspace/WorkspacePage';
import { SettingsPage } from './settings/SettingsPage';
import { WelcomePage } from './welcome/WelcomePage';
import { ToastHost } from './design/ToastHost';
import { StateGlyph, Icon } from './design/Icon';
import { readStored, writeStored } from './data/storage';
import './styles.css';

type Auth = 'unknown' | 'ready' | 'required';
const PROJECT_TABS_KEY = 'kaiming.projectTabs';

function storedProjectTabs(): readonly string[] | null {
  const raw = readStored(PROJECT_TABS_KEY);
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((id): id is string => typeof id === 'string');
  } catch {
    return null;
  }
}

function persistProjectTabs(ids: readonly string[]): void {
  writeStored(PROJECT_TABS_KEY, JSON.stringify(ids));
}

export function V6App(): JSX.Element {
  const [locale, setLocaleState] = useState(() => storedLocale());
  const setLocale = useCallback((next: typeof locale): void => {
    setLocaleState(next);
    persistLocale(next);
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return (
    <I18nProvider locale={locale} onLocale={setLocale}>
      <AuthenticatedShell />
    </I18nProvider>
  );
}

function AuthenticatedShell(): JSX.Element {
  const [rpc] = useState(() => new RpcClient());
  const theme = useTheme();
  const [auth, setAuth] = useState<Auth>('unknown');
  useEffect(() => {
    rpc.onUnauthorized = () => setAuth('required');
    return () => {
      rpc.onUnauthorized = null;
    };
  }, [rpc]);
  useEffect(() => {
    if (auth !== 'unknown') return;
    rpc.refreshCsrf();
    let cancelled = false;
    void rpc.call('config.get', { roleId: 'chief' })
      .then(() => { if (!cancelled) setAuth('ready'); })
      .catch((error: unknown) => {
        if (cancelled) return;
        setAuth(error instanceof RpcError && error.code === 'UNAUTHORIZED' ? 'required' : 'ready');
      });
    return () => { cancelled = true; };
  }, [auth, rpc]);

  if (auth === 'unknown') return <div className="v6" style={{ width: '100vw', height: '100vh' }} />;
  if (auth === 'required') return <LoginPage rpc={rpc} onSuccess={() => setAuth('ready')} />;
  return <ReadyShell rpc={rpc} theme={theme} />;
}

function ReadyShell({ rpc, theme }: { rpc: RpcClient; theme: ReturnType<typeof useTheme> }): JSX.Element {
  const workspace = useWorkspace(rpc);
  const route = useRoute();
  const { t } = useI18n();
  const mobile = useIsMobile();
  useMobileViewport(mobile);
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => { setNavOpen(false); }, [route]);
  useEffect(() => { if (!mobile) setNavOpen(false); }, [mobile]);
  useEffect(() => {
    if (!navOpen) return undefined;
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      setNavOpen(false);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [navOpen]);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  /**
   * The visible project tabs are a user-owned set, not a function of activity. `null` means the
   * first paint has not chosen the initial rows yet; an empty list is a real user choice.
   */
  const [projectTabIds, setProjectTabIds] = useState<readonly string[] | null>(null);
  const runtime = useRuntimeStatus(rpc, workspace.sessions.length + workspace.projects.length);
  const sessionRef = useMemo(
    () => workspace.projectId === '' || workspace.sessionId === '' ? null : { projectId: workspace.projectId, sessionId: workspace.sessionId },
    [workspace.projectId, workspace.sessionId],
  );

  const onUnauthorized = useCallback(() => { rpc.onUnauthorized?.(); }, [rpc]);
  const onSessionsChanged = useCallback(() => { void workspace.refreshSessions(); }, [workspace.refreshSessions]);
  const session = useSession(sessionRef, true, rpc, onUnauthorized, onSessionsChanged);
  const opening = useRef<string | null>(null);
  const queryProject = projectIdOf(window.location.search);
  const querySession = new URLSearchParams(window.location.search).get('session');
  useEffect(() => {
    if (workspace.loading) return;
    if (queryProject === null || queryProject === workspace.projectId) return;
    const row = workspace.projects.find((project) => project.projectId === queryProject);
    if (row === undefined || opening.current === queryProject) return;
    opening.current = queryProject;
    void workspace.openProject(row.realPath).finally(() => { opening.current = null; });
  }, [workspace.loading, workspace.projectId, workspace.projects, queryProject, workspace]);

  useEffect(() => {
    if (querySession === null) return;
    const known = workspace.sessionId === querySession || workspace.sessions.some((row) => row.sessionId === querySession);
    if (!known) return;
    if (workspace.sessionId !== querySession) workspace.selectSession(querySession);
    const url = new URL(window.location.href);
    url.searchParams.delete('session');
    window.history.replaceState({}, '', `${url.pathname}${url.search}`);
  }, [querySession, workspace.sessionId, workspace.sessions, workspace.selectSession]);

  useEffect(() => {
    if (workspace.projectId === '') return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('project') === workspace.projectId) return;
    url.searchParams.set('project', workspace.projectId);
    window.history.replaceState({}, '', `${url.pathname}${url.search}`);
  }, [workspace.projectId]);

  useEffect(() => {
    if (workspace.loading || projectTabIds !== null || workspace.projects.length === 0) return;
    const known = new Set(workspace.projects.map((project) => project.projectId));
    const stored = storedProjectTabs();
    const saved = stored === null ? [] : stored.filter((id) => known.has(id)).slice(0, MAX_PROJECT_TABS);
    const initial = saved.length > 0 ? saved : workspace.projects.slice(0, MAX_PROJECT_TABS).map((project) => project.projectId);
    setProjectTabIds(addProjectTab(initial, workspace.projectId));
  }, [workspace.loading, workspace.projects, projectTabIds]);

  useEffect(() => {
    if (projectTabIds !== null) persistProjectTabs(projectTabIds);
  }, [projectTabIds]);

  // A project opened from storage may be outside the first four rows, and a project read can fail
  // after the open succeeded. The active id is the authority: append it without moving any tab.
  useEffect(() => {
    if (projectTabIds === null || workspace.projectId === '' || projectTabIds.includes(workspace.projectId)) return;
    setProjectTabIds((current) => current === null ? current : addProjectTab(current, workspace.projectId));
  }, [projectTabIds, workspace.projectId]);

  const openProject = (project: ProjectRow): Promise<boolean> => {
    // The tab set is only changed by the active-project effect after `project.open` succeeds. Doing
    // it here would leave a tab behind when a missing directory is rejected. Move the URL before
    // opening the directory: the query effect must not see the old project while the new state is
    // already applied, or it opens the old one and the two race forever.
    const previousHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    opening.current = project.projectId;
    navigate(hrefOf({ view: 'chat' }, project.projectId));
    return workspace.openProject(project.realPath)
      .then(() => true)
      .catch((error: unknown) => {
        toast(error instanceof Error ? error.message : String(error), 'error');
        navigate(previousHref, { replace: true });
        return false;
      })
      .finally(() => { opening.current = null; });
  };

  const removeProjectTabById = (projectId: string): void => {
    const current = projectTabIds;
    if (current === null || current.length <= 1) return;
    if (projectId !== workspace.projectId) {
      setProjectTabIds(removeProjectTab(current, projectId));
      return;
    }
    // Closing the active tab first opens a neighbor. The old label stays until that open succeeds,
    // so a rejected directory cannot remove the only usable navigation entry.
    const index = current.indexOf(projectId);
    const targetId = current[index + 1] ?? current[index - 1];
    const target = targetId === undefined ? undefined : workspace.projects.find((project) => project.projectId === targetId);
    if (target === undefined) return;
    void openProject(target).then((opened) => {
      if (!opened) return;
      setProjectTabIds((ids) => ids === null ? ids : removeProjectTab(ids, projectId));
    });
  };

  const addProjectToNav = (projectId: string): void => {
    setProjectTabIds((current) => current === null ? current : addProjectTabToSet(current, projectId));
  };

  const page = route.view === 'welcome' || workspace.project === null
    ? <WelcomePage rpc={rpc} onDone={() => { void workspace.refresh(); }} />
    : route.view === 'settings'
      ? <SettingsPage rpc={rpc} projectId={workspace.projectId} theme={theme.setting} setTheme={theme.setSetting} onNavigate={navigate} />
      : route.view === 'inbox'
        ? <InboxPage rpc={rpc} projectId={workspace.projectId} onNavigate={navigate} />
        : route.view === 'project'
          ? <ProjectPage rpc={rpc} projectId={workspace.projectId} tab={route.tab} selected={route.selected} onNavigate={navigate} />
          : route.view === 'files'
            ? <FilesPage rpc={rpc} projectId={workspace.projectId} onNavigate={navigate} />
            : route.view === 'workspace'
              ? <WorkspacePage rpc={rpc} projectId={workspace.projectId} onNavigate={navigate} />
              : sessionRef === null
                ? <NoSession workspace={workspace} />
                : <ChatScreen rpc={rpc} projectId={workspace.projectId} sessionId={workspace.sessionId} session={session} workspace={workspace} onNavigate={navigate} />;

  const fullWidth = route.view === 'settings' || route.view === 'welcome' || workspace.project === null;
  const railActive = route.view === 'chat' || route.view === 'inbox' || route.view === 'project' || route.view === 'files' || route.view === 'workspace' ? route.view : null;
  const mobileActive: MobileTab = route.view === 'inbox' ? 'inbox' : route.view === 'project' ? 'project' : route.view === 'files' ? 'files' : route.view === 'workspace' ? 'workspace' : 'chat';
  return (
    <div className="v6">
      <div className={`km${theme.mode === 'dark' ? ' dark' : ''}${mobile ? ' mobile' : ''}`}>
        <div className="col app-shell" style={{ width: '100%', height: '100%', minWidth: 0 }}>
          <TopBar
            projects={workspace.projects}
            activeProjectId={workspace.projectId === '' ? null : workspace.projectId}
            projectTabIds={projectTabIds ?? []}
            runtime={runtime}
            onOpenProject={openProject}
            onOpenSwitcher={() => setSwitcherOpen(true)}
            onRemoveProjectTab={removeProjectTabById}
            onHome={() => navigate(hrefOf({ view: 'chat' }, workspace.projectId === '' ? null : workspace.projectId))}
            onSettings={() => navigate(`/v6/settings/providers${workspace.projectId === '' ? '' : `?project=${encodeURIComponent(workspace.projectId)}`}`)}
            mobile={mobile}
            onOpenSessions={() => setNavOpen(true)}
          />
          <div className="row sp shell-body" style={{ minHeight: 0, flex: 1, alignItems: 'stretch' }}>
            {!fullWidth && workspace.project !== null && !mobile && (
              <ProjectRail rpc={rpc} workspace={workspace} active={railActive ?? 'chat'} onNavigate={navigate} onOpenProjectSwitcher={() => setSwitcherOpen(true)} />
            )}
            {page}
          </div>
          {mobile && !fullWidth && workspace.project !== null && (
            <MobileNav active={mobileActive} projectId={workspace.projectId} onNavigate={navigate} />
          )}
        </div>
        <ToastHost lift={mobile ? 96 : 80} />
        {mobile && navOpen && (
          <div className="mobile-drawer-backdrop" onClick={() => setNavOpen(false)}>
            <aside className="mobile-drawer" role="dialog" aria-modal="true" aria-label={t('shell.sessions')} onClick={(event) => event.stopPropagation()}>
              <div className="mobile-drawer-head">
                <span className="b6">{t('shell.sessions')}</span>
                <button type="button" className="btn gh ic sm" autoFocus aria-label={t('common.close')} onClick={() => setNavOpen(false)} data-testid="v6-mobile-sessions-close">
                  <Icon name="close" size={14} />
                </button>
              </div>
              <ProjectRail
                rpc={rpc}
                workspace={workspace}
                active={railActive ?? 'chat'}
                touch
                onNavigate={(path) => { setNavOpen(false); navigate(path); }}
                onOpenProjectSwitcher={() => { setNavOpen(false); setSwitcherOpen(true); }}
              />
            </aside>
          </div>
        )}
        {switcherOpen && (
          <ProjectSwitcher
            rpc={rpc}
            projects={workspace.projects}
            activeProjectId={workspace.projectId === '' ? null : workspace.projectId}
            projectTabIds={projectTabIds ?? []}
            canAddProjectTab={(projectTabIds ?? []).length < MAX_PROJECT_TABS}
            onAddProjectTab={(project) => addProjectToNav(project.projectId)}
            onOpenProject={openProject}
            onAdd={async (path) => { await workspace.openProject(path); }}
            onClose={() => setSwitcherOpen(false)}
          />
        )}
      </div>
    </div>
  );
}

function NoSession({ workspace }: { workspace: WorkspaceApi }): JSX.Element {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  return (
    <main className="col sp" style={{ padding: '42px 48px', gap: 14, minWidth: 0 }} data-testid="v6-no-session">
      <span className="t28 b6">{t('noSession.title')}</span>
      <span className="f2">{t('noSession.body')}</span>
      <div className="col" style={{ gap: 8, maxWidth: 560 }}>
        {(['noSession.example1', 'noSession.example2', 'noSession.example3', 'noSession.example4'] as const).map((key) => (
          <div key={key} className="row card" style={{ padding: '11px 14px', gap: 12 }}>
            <StateGlyph kind="idle" size={14} />
            <span className="b5 sp">{t(key)}</span>
          </div>
        ))}
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn pri" disabled={busy} onClick={() => { setBusy(true); void workspace.createSession().catch((error: unknown) => { toast(error instanceof Error ? error.message : String(error), 'error'); }).finally(() => setBusy(false)); }}>
          {busy ? t('noSession.creating') : t('noSession.newSession')}
        </button>
        <span className="t12 f3">{t('noSession.hint')}</span>
      </div>
    </main>
  );
}

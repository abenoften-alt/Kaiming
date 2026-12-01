import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { RpcClient, RpcError } from './data/rpc';
import { useWorkspace, type ProjectRow, type WorkspaceApi } from './data/useWorkspace';
import { useSession } from './data/useSession';
import { useRuntimeStatus } from './data/runtime';
import { useTheme } from './data/theme';
import { toast } from './data/toast';
import { hrefOf, navigate, projectIdOf, useRoute, type V6Route } from './router';
import { TopBar } from './shell/TopBar';
import { ProjectRail } from './shell/ProjectRail';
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
import { StateGlyph } from './design/Icon';
import './styles.css';

type Auth = 'unknown' | 'ready' | 'required';

export function V6App(): JSX.Element {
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
  const [switcherOpen, setSwitcherOpen] = useState(false);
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

  const openProject = (project: ProjectRow): void => {
    // Move the URL before opening the directory: the query effect must not see the old project
    // while the new state is already applied, or it opens the old one and the two race forever.
    const previousHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    opening.current = project.projectId;
    navigate(hrefOf({ view: 'chat' }, project.projectId));
    void workspace.openProject(project.realPath)
      .catch((error: unknown) => {
        toast(error instanceof Error ? error.message : String(error), 'error');
        opening.current = null;
        navigate(previousHref, { replace: true });
      })
      .finally(() => { opening.current = null; });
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

  return (
    <div className="v6">
      <div className={`km${theme.mode === 'dark' ? ' dark' : ''}`}>
        <div className="col" style={{ width: '100%', height: '100%', minWidth: 0 }}>
          <TopBar
            projects={workspace.projects}
            activeProjectId={workspace.projectId === '' ? null : workspace.projectId}
            runtime={runtime}
            onOpenProject={openProject}
            onOpenSwitcher={() => setSwitcherOpen(true)}
            onHome={() => navigate(hrefOf({ view: 'chat' }, workspace.projectId === '' ? null : workspace.projectId))}
            onSettings={() => navigate(`/v6/settings/providers${workspace.projectId === '' ? '' : `?project=${encodeURIComponent(workspace.projectId)}`}`)}
          />
          <div className="row sp" style={{ minHeight: 0, flex: 1, alignItems: 'stretch' }}>
            {!fullWidth && workspace.project !== null && (
              <ProjectRail rpc={rpc} workspace={workspace} active={railActive ?? 'chat'} onNavigate={navigate} onOpenProjectSwitcher={() => setSwitcherOpen(true)} />
            )}
            {page}
          </div>
        </div>
        <ToastHost lift={80} />
        {switcherOpen && (
          <ProjectSwitcher
            rpc={rpc}
            projects={workspace.projects}
            activeProjectId={workspace.projectId === '' ? null : workspace.projectId}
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
  const [busy, setBusy] = useState(false);
  return (
    <main className="col sp" style={{ padding: '42px 48px', gap: 14, minWidth: 0 }} data-testid="v6-no-session">
      <span className="t28 b6">新会话</span>
      <span className="f2">主管先陪你讨论。只有你明确开口，它才会记待办或开始交付。</span>
      <div className="col" style={{ gap: 8, maxWidth: 560 }}>
        {['“先聊聊有没有必要”', '“记下来”', '“先设计”', '“实施 B-41”'].map((text) => (
          <div key={text} className="row card" style={{ padding: '11px 14px', gap: 12 }}>
            <StateGlyph kind="idle" size={14} />
            <span className="b5 sp">{text}</span>
          </div>
        ))}
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn pri" disabled={busy} onClick={() => { setBusy(true); void workspace.createSession().catch((error: unknown) => { toast(error instanceof Error ? error.message : String(error), 'error'); }).finally(() => setBusy(false)); }}>
          {busy ? '新建中…' : '新建会话'}
        </button>
        <span className="t12 f3">主区空闲时，写代码会自动在新的 Worktree 里进行。</span>
      </div>
    </main>
  );
}

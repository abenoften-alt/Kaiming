import type { JSX } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Api, RpcError, methods, requestId } from './api';
import { projectHref, useRoute } from './router';
import { readStored, removeStored, writeStored } from './storage';
import { ChatScreen } from './chat/ChatScreen';
import { FilesPage } from './files/FilesPage';
import { InboxPage } from './inbox/InboxPage';
import { ProjectPage } from './project/ProjectPage';
import { ProjectRail } from './shell/ProjectRail';
import { TopBar, projectName } from './shell/TopBar';
import { SettingsPage } from './settings/SettingsPage';
import { WelcomePage } from './welcome/WelcomePage';
import { WorkspacePage } from './workspace/WorkspacePage';
import { ErrorNote, Icon } from './ui';
import type { ProjectRow, RuntimeStatus, SessionRow } from './types';
import './v6.css';

export type MenuKind = 'inbox' | 'chat' | 'project' | 'files' | 'workspace';

export function V6App(): JSX.Element {
  const api = useMemo(() => {
    const client = new Api();
    return client;
  }, []);
  const [route, navigate] = useRoute();
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [runtime, setRuntime] = useState<RuntimeStatus | null>(null);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [shellError, setShellError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addPath, setAddPath] = useState('');
  const [adding, setAdding] = useState(false);

  const queryProject = route.query.get('project');
  const storedProject = readStored('v6.projectId');
  const projectId = queryProject ?? storedProject ?? null;

  const refresh = useCallback(() => {
    setRefreshKey((value) => value + 1);
  }, []);

  useEffect(() => {
    api.onUnauthorized = () => setAuthed(false);
    let alive = true;
    const boot = async (): Promise<void> => {
      try {
        const [projectRows, runtimeStatus] = await Promise.all([methods.projectList(api, { limit: 100 }), methods.runtimeStatus(api)]);
        if (!alive) return;
        setProjects(projectRows.projects);
        setRuntime(runtimeStatus);
        setAuthed(true);
        setShellError(null);
      } catch (error) {
        if (error instanceof RpcError && error.code === 'UNAUTHORIZED') {
          setAuthed(false);
          return;
        }
        setShellError(errorText(error));
      }
    };
    void boot();
    return () => {
      alive = false;
    };
  }, [api, refreshKey]);

  useEffect(() => {
    if (authed !== true) return;
    const timer = window.setInterval(() => refresh(), 7000);
    return () => window.clearInterval(timer);
  }, [authed, refresh]);

  const current = useMemo(() => projects.find((row) => row.projectId === projectId) ?? null, [projectId, projects]);

  useEffect(() => {
    if (authed !== true) return;
    if (projectId !== null) {
      writeStored('v6.projectId', projectId, true);
      return;
    }
    if (projects.length === 0) return;
    const remembered = readStored('v6.projectId');
    const chosen = projects.find((row) => row.projectId === remembered)?.projectId ?? projects[0]?.projectId;
    if (chosen !== undefined) selectProject(chosen, { replace: true });
  }, [authed, projectId, projects]);

  const selectProject = useCallback((nextProjectId: string, options: { replace?: boolean } = {}): void => {
    writeStored('v6.projectId', nextProjectId, true);
    const target = window.location.pathname + window.location.search;
    navigate(target, { ...options, project: nextProjectId });
    setSessions([]);
    refresh();
  }, [navigate, refresh]);

  const loadProjectData = useCallback(async () => {
    if (current === null) return;
    try {
      const [sessionRows, runtimeStatus] = await Promise.all([
        methods.sessionList(api, current.projectId, { limit: 100 }),
        methods.runtimeStatus(api),
      ]);
      setSessions(sessionRows.sessions);
      setRuntime(runtimeStatus);
      setShellError(null);
    } catch (error) {
      if (error instanceof RpcError && error.code === 'UNAUTHORIZED') {
        setAuthed(false);
        return;
      }
      setShellError(errorText(error));
    }
  }, [api, current]);

  useEffect(() => {
    if (authed !== true || current === null) return;
    void loadProjectData();
  }, [authed, current, loadProjectData, refreshKey]);

  const storedSession = current === null ? null : readStored(`v6.session.${current.projectId}`);
  const sessionExists = storedSession === null || sessions.some((row) => row.sessionId === storedSession);
  const selectedSessionId = current === null || !sessionExists ? null : storedSession;

  useEffect(() => {
    if (current === null || selectedSessionId !== null || route.segments[1] !== undefined) return;
    const first = sessions.find((row) => row.archivedAt === null)?.sessionId;
    if (first !== undefined) writeStored(`v6.session.${current.projectId}`, first);
  }, [current, route.segments, selectedSessionId, sessions]);

  const selectSession = useCallback((sessionId: string): void => {
    if (current === null) return;
    writeStored(`v6.session.${current.projectId}`, sessionId);
    if (route.segments[1] !== undefined && route.segments[1] !== 'chat') navigate('/v6', { project: current.projectId });
    else refresh();
  }, [current, navigate, refresh, route.segments]);

  const newSession = useCallback(async (): Promise<void> => {
    if (current === null) return;
    try {
      const created = await methods.sessionCreate(api, { projectId: current.projectId });
      writeStored(`v6.session.${current.projectId}`, created.session.sessionId);
      refresh();
      if (route.segments[1] !== undefined && route.segments[1] !== 'chat') navigate('/v6', { project: current.projectId });
    } catch (error) {
      setShellError(errorText(error));
    }
  }, [api, current, navigate, refresh, route.segments]);

  const addProject = useCallback(async (): Promise<void> => {
    if (addPath.trim() === '') return;
    setAdding(true);
    try {
      const opened = await methods.projectOpen(api, addPath.trim());
      const list = await methods.projectList(api, { limit: 100 });
      setProjects(list.projects);
      setAddOpen(false);
      setAddPath('');
      selectProject(opened.project.projectId);
    } catch (error) {
      setShellError(errorText(error));
    } finally {
      setAdding(false);
    }
  }, [addPath, api, selectProject]);

  if (authed === false) {
    return (
      <div className="v6">
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)' }}>
          <form className="card col" style={{ width: 380, padding: 20, gap: 12 }} onSubmit={async (event) => {
            event.preventDefault();
            try {
              await api.login(password);
              setAuthed(true);
              setRefreshKey((value) => value + 1);
            } catch (error) {
              setAuthError(errorText(error));
            }
          }}>
            <div className="row" style={{ gap: 8 }}>
              <span style={{ width: 24, height: 24, borderRadius: 6, background: 'var(--ink)', color: 'var(--inkfg)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 12 }}>开</span>
              <span className="b6">开明</span>
            </div>
            <div className="t13 f2">粘贴启动工作台时打印的访问密码。</div>
            <input className="fld" type="password" value={password} placeholder="Access password" onChange={(event) => setPassword(event.target.value)} data-testid="password" />
            {authError !== null && <ErrorNote>{authError}</ErrorNote>}
            <button className="btn pri" type="submit" data-testid="login">Log in</button>
          </form>
        </div>
      </div>
    );
  }

  if (authed === null) {
    return <div className="v6"><div className="loading" style={{ margin: 'auto' }}>连接工作台…</div></div>;
  }

  const activeMenu: MenuKind = (() => {
    const segment = route.segments[1] ?? 'chat';
    if (segment === 'inbox') return 'inbox';
    if (segment === 'project') return 'project';
    if (segment === 'files') return 'files';
    if (segment === 'workspace') return 'workspace';
    return 'chat';
  })();
  if (authed !== true || current === null) {
    return (
      <div className="v6">
        <TopBar api={api} projects={projects} current={current} runtime={runtime} onSelect={(id, meta) => openProject(selectProject, id, meta)} onAdd={() => setAddOpen(true)} onOpenSettings={() => navigate('/v6/settings/providers', { project: projectId ?? '' })} />
        {shellError !== null && <div className="banner bad"><div className="t13">{shellError}</div></div>}
        <WelcomePage api={api} onChanged={refresh} navigate={navigate} canCreateProject={projects.length === 0} />
        {addOpen && <AddProjectDialog path={addPath} busy={adding} onPath={setAddPath} onCancel={() => setAddOpen(false)} onAdd={addProject} />}
      </div>
    );
  }

  const showSettings = route.segments[1] === 'settings';
  const showWelcome = route.segments[1] === 'welcome';

  return (
    <div className="v6">
      <TopBar
        api={api}
        projects={projects}
        current={current}
        runtime={runtime}
        onSelect={(id, meta) => openProject(selectProject, id, meta)}
        onAdd={() => setAddOpen(true)}
        onOpenSettings={() => navigate(`/v6/settings/providers`, { project: current.projectId })}
      />
      {shellError !== null && <div className="banner bad"><div className="t13 sp">{shellError}</div></div>}
      {showSettings ? (
        <SettingsPage api={api} project={current} section={route.segments[2] ?? 'providers'} />
      ) : showWelcome ? (
        <WelcomePage api={api} onChanged={refresh} navigate={navigate} canCreateProject={projects.length === 0} />
      ) : (
        <div className="app-row">
          <ProjectRail
            api={api}
            project={current}
            sessions={sessions}
            currentSessionId={selectedSessionId}
            menu={activeMenu}
            onMenu={(kind) => navigate(kind === 'chat' ? '/v6' : `/v6/${kind}`, { project: current.projectId })}
            onSession={selectSession}
            onSessionRemoved={(sessionId) => {
              removeStored(`v6.session.${current.projectId}`);
              if (selectedSessionId === sessionId) window.location.reload();
              else refresh();
            }}
            onSessionCreated={(sessionId) => {
              writeStored(`v6.session.${current.projectId}`, sessionId);
              if (route.segments[1] !== undefined && route.segments[1] !== 'chat') navigate('/v6', { project: current.projectId });
              else refresh();
            }}
            onChanged={refresh}
            onNewSession={() => void newSession()}
          />
          <div className="sp" style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            {activeMenu === 'inbox' && (
              <InboxPage api={api} project={current} onChanged={refresh} navigate={(path) => navigate(path, { project: current.projectId })} refreshKey={refreshKey} />
            )}
            {activeMenu === 'project' && (
              <ProjectPage
                api={api}
                project={current}
                tab={route.query.get('tab') === 'tasks' ? 'tasks' : route.query.get('tab') === 'modules' ? 'modules' : 'board'}
                onChanged={refresh}
                navigate={(path) => navigate(path, { project: current.projectId })}
                refreshKey={refreshKey}
              />
            )}
            {activeMenu === 'files' && <FilesPage api={api} project={current} taskId={route.query.get('taskId')} />}
            {activeMenu === 'workspace' && <WorkspacePage api={api} project={current} onChanged={refresh} />}
            {activeMenu === 'chat' && (
              <ChatScreen
                api={api}
                project={current}
                sessionId={selectedSessionId}
                sessionRevision={sessions.find((row) => row.sessionId === selectedSessionId)?.revision ?? null}
                storedTitle={sessions.find((row) => row.sessionId === selectedSessionId)?.title ?? null}
                onSessionCreated={(sessionId) => {
                  writeStored(`v6.session.${current.projectId}`, sessionId);
                  if (route.segments[1] !== undefined && route.segments[1] !== 'chat') navigate('/v6', { project: current.projectId });
                  else refresh();
                }}
                onChanged={refresh}
              />
            )}
          </div>
        </div>
      )}
      {addOpen && <AddProjectDialog path={addPath} busy={adding} onPath={setAddPath} onCancel={() => setAddOpen(false)} onAdd={addProject} />}
    </div>
  );
}

function openProject(selectProject: (projectId: string, options?: { replace?: boolean }) => void, projectId: string, metaKey: boolean): void {
  if (metaKey) {
    window.open(projectHref('/v6', projectId), '_blank');
    return;
  }
  selectProject(projectId);
}

function AddProjectDialog({
  path,
  busy,
  onPath,
  onCancel,
  onAdd,
}: {
  path: string;
  busy: boolean;
  onPath: (value: string) => void;
  onCancel: () => void;
  onAdd: () => Promise<void>;
}): JSX.Element {
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="添加项目" onClick={onCancel}>
      <div className="modal" style={{ width: 620 }} onClick={(event) => event.stopPropagation()}>
        <div className="row" style={{ padding: '16px 22px', borderBottom: '1px solid var(--ln)' }}>
          <div className="b6 t16 sp">添加项目</div>
          <button type="button" className="btn gh ic sm" onClick={onCancel} aria-label="关闭"><Icon name="close" /></button>
        </div>
        <div className="col" style={{ padding: '18px 22px', gap: 12 }}>
          <div className="t13 f2">目录在运行 Server 的这台机器上；只记录路径，不复制项目，添加时不改任何文件。</div>
          <label className="col" style={{ gap: 5 }}>
            <span className="t13 b5">项目目录</span>
            <input className="fld" value={path} onChange={(event) => onPath(event.target.value)} placeholder="/Users/you/work/project" />
          </label>
          <div className="row">
            <div className="sp" />
            <button type="button" className="btn" onClick={onCancel}>取消</button>
            <button type="button" className="btn pri" onClick={() => void onAdd()} disabled={busy || path.trim() === ''}>添加项目</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function errorText(error: unknown): string {
  if (error instanceof RpcError) return `${error.code}: ${error.message}`;
  if (error instanceof Error) return error.message;
  return String(error);
}

// Re-exported for internal navigation helpers without making route logic public API.
export { projectName };
export type { ProjectRow as V6ProjectRow } from './types';
export const navigationRequestPrefix = requestId;

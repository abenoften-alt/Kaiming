import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import { I18nProvider } from '../i18n/I18nProvider';
import { usePreferences, type PreferencesApi } from '../app/usePreferences';
import { RpcClient, RpcError, newRequestId } from '../api/rpc';
import { useWorkspace, type ProjectRow, type SessionRow } from '../state/useWorkspace';
import { useSession, type SessionRef } from '../state/useSession';
import { useSessionReminders } from '../state/reminders';
import { LoginPage } from '../auth/LoginPage';
import { ToastHost } from '../lib/ToastHost';
import { toast } from '../lib/toast';
import { errorText } from '../lib/errors';
import { V6TopBar } from './shell/TopBar';
import { V6ProjectRail } from './shell/ProjectRail';
import { V6ProjectSwitcher } from './ProjectSwitcher';
import { V6ChatScreen } from './chat/ChatScreen';
import { V6InboxPage } from './inbox/InboxPage';
import { V6ProjectPage } from './project/ProjectPage';
import { V6FilesPage } from './files/FilesPage';
import { V6WorkspacePage } from './workspace/WorkspacePage';
import { V6SettingsPage } from './settings/SettingsPage';
import { V6WelcomePage } from './welcome/WelcomePage';
import { ProviderForm } from '../settings/ProviderForm';
import { useCatalog } from '../settings/config-model';
import { goV6, useV6Route, type V6Route } from './routes';
import type { SandboxStatusView } from '../api/stream';
import './v6.css';

interface RuntimeStatus {
  readonly specialists: { readonly used: number; readonly max: number };
  readonly sandbox: SandboxStatusView | null;
}

interface V6Interaction {
  readonly interactionId: string;
  readonly method: 'confirm' | 'select' | 'input';
  readonly title: string;
  readonly message: string | null;
  readonly options: readonly string[] | null;
  readonly placeholder: string | null;
  readonly inputId: string | null;
  readonly taskId: string | null;
  readonly sourceSessionId: string;
  readonly chiefSessionId?: string;
  readonly revision: number;
  readonly createdAt: string;
}

export function V6App() {
  const preferences = usePreferences();
  return (
    <I18nProvider locale={preferences.locale} onLocale={preferences.setLocale}>
      <V6Shell preferences={preferences} />
    </I18nProvider>
  );
}

function V6Shell({ preferences }: { preferences: PreferencesApi }) {
  const { t } = useI18n();
  const route = useV6Route();
  const [rpc] = useState(() => new RpcClient({}));
  const [auth, setAuth] = useState<'unknown' | 'ready' | 'required'>('unknown');
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [providerFormOpen, setProviderFormOpen] = useState(false);
  const [railOpen, setRailOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [runtime, setRuntime] = useState<RuntimeStatus | null>(null);
  const [interactions, setInteractions] = useState<readonly V6Interaction[]>([]);
  const [projects, setProjects] = useState<readonly ProjectRow[]>([]);
  const restoredProject = useRef<string | null>(null);

  const catalog = useCatalog(rpc);
  const workspace = useWorkspace(rpc);
  const sessionRef = useMemo<SessionRef | null>(
    () => (workspace.projectId === '' || workspace.sessionId === '' ? null : { projectId: workspace.projectId, sessionId: workspace.sessionId }),
    [workspace.projectId, workspace.sessionId],
  );
  const onUnauthorized = useCallback(() => setAuth('required'), []);
  const session = useSession(sessionRef, auth === 'ready' && sessionRef !== null, rpc, onUnauthorized, () => {
    void workspace.refreshSessions();
  });
  const notify = useCallback((message: string, kind: 'info' | 'success' | 'error' = 'info') => toast(message, kind), []);

  const rememberedSession = useCallback((projectId: string): string | null => {
    try {
      const all = JSON.parse(sessionStorage.getItem('kaiming.v6.projectSessions') ?? '{}') as Record<string, string>;
      return all[projectId] ?? null;
    } catch {
      return null;
    }
  }, []);

  const rememberSession = useCallback((projectId: string, sessionId: string): void => {
    if (projectId === '' || sessionId === '') return;
    try {
      const all = JSON.parse(sessionStorage.getItem('kaiming.v6.projectSessions') ?? '{}') as Record<string, string>;
      all[projectId] = sessionId;
      sessionStorage.setItem('kaiming.v6.projectSessions', JSON.stringify(all));
    } catch {
      // Remembering is an optimisation; a blocked store must not block the shell.
    }
  }, []);

  useEffect(() => {
    rpc.onUnauthorized = (): void => setAuth('required');
    return () => {
      rpc.onUnauthorized = null;
    };
  }, [rpc]);

  useEffect(() => {
    if (auth !== 'unknown') return;
    rpc.refreshCsrf();
    let cancelled = false;
    void rpc
      .call('config.get', { roleId: 'chief' })
      .then(() => {
        if (!cancelled) setAuth('ready');
      })
      .catch((error: unknown) => {
        if (!cancelled) setAuth(error instanceof RpcError && error.code === 'UNAUTHORIZED' ? 'required' : 'ready');
      });
    return () => {
      cancelled = true;
    };
  }, [auth, rpc]);

  useEffect(() => {
    if (auth !== 'ready') return;
    let cancelled = false;
    const read = (): void => {
      void rpc
        .call<RuntimeStatus>('runtime.status')
        .then((value) => {
          if (!cancelled) setRuntime(value);
        })
        .catch(() => undefined);
    };
    read();
    const timer = window.setInterval(read, 8_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [auth, rpc]);

  useEffect(() => {
    if (auth !== 'ready' || workspace.projectId === '') {
      setInteractions([]);
      return;
    }
    let cancelled = false;
    const read = (): void => {
      void rpc
        .call<{ interactions: readonly V6Interaction[] }>('interaction.list', { projectId: workspace.projectId })
        .then((value) => {
          if (!cancelled) setInteractions(value.interactions);
        })
        .catch(() => undefined);
    };
    read();
    const timer = window.setInterval(read, 5_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [auth, rpc, workspace.projectId]);

  // The backend aggregate is additive; keep the last list until the next project read settles.
  useEffect(() => {
    setProjects(workspace.projects);
  }, [workspace.projects]);

  useEffect(() => {
    if (workspace.sessions.some((row) => row.sessionId === workspace.sessionId)) {
      rememberSession(workspace.projectId, workspace.sessionId);
    }
  }, [rememberSession, workspace.projectId, workspace.sessionId, workspace.sessions]);

  // A v6 project tab may be opened in a new browser tab with a one-shot project id. Adopt it
  // once, then let the address bar return to the ordinary v6 chat path.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const wanted = query.get('project');
    if (wanted === null || projects.length === 0 || restoredProject.current === wanted) return;
    const target = projects.find((project) => project.projectId === wanted);
    if (target === undefined) return;
    restoredProject.current = wanted;
    void workspace.openProject(target.realPath).then(() => {
      window.history.replaceState({}, '', '/v6');
    }).catch(() => undefined);
  }, [projects, workspace]);

  // Restore the session this project had before, once its rows are known.
  useEffect(() => {
    if (workspace.projectId === '' || workspace.sessions.length === 0 || restoredProject.current === workspace.projectId) return;
    const remembered = rememberedSession(workspace.projectId);
    if (remembered === null || remembered === workspace.sessionId) {
      restoredProject.current = workspace.projectId;
      return;
    }
    if (workspace.sessions.some((row) => row.sessionId === remembered)) {
      restoredProject.current = workspace.projectId;
      workspace.selectSession(remembered);
    }
  }, [rememberedSession, workspace]);

  useSessionReminders({
    sessionId: sessionRef?.sessionId ?? null,
    slot: session.slot,
    active: auth === 'ready',
    onScreen: route.view === 'chat',
    onActivate: () => goV6({ view: 'chat' }),
  });

  const startSession = useCallback((): void => {
    void workspace
      .createSession()
      .then(() => notify(t('toast.sessionCreated'), 'success'))
      .catch((error: unknown) => notify(t('toast.sessionCreateFailed', { reason: errorText(error, t) }), 'error'));
  }, [workspace, notify, t]);

  const cleanupSession = useCallback(
    async (sessionId: string, revision: number): Promise<boolean> => {
      try {
        await rpc.call('session.cleanup', { projectId: workspace.projectId, sessionId, expectedRevision: revision }, { requestId: newRequestId('cleanup') });
        await workspace.refreshSessions();
        notify(t('session.cleanupDone'), 'success');
        return true;
      } catch (error) {
        notify(errorText(error, t), 'error');
        return false;
      }
    },
    [rpc, workspace, notify, t],
  );

  const archiveSession = useCallback(
    async (sessionId: string, revision: number, archived: boolean): Promise<boolean> => {
      try {
        await rpc.call('session.archive', { projectId: workspace.projectId, sessionId, expectedRevision: revision, archived }, { requestId: newRequestId('archive') });
        await workspace.refreshSessions();
        return true;
      } catch (error) {
        notify(errorText(error, t), 'error');
        return false;
      }
    },
    [rpc, workspace, notify, t],
  );

  const renameSession = useCallback(
    async (sessionId: string, title: string, revision: number): Promise<boolean> => {
      try {
        const read = await rpc.call<{ session: { revision: number } }>('session.rename', { projectId: workspace.projectId, sessionId, expectedRevision: revision, title }, { requestId: newRequestId('rename') });
        workspace.applySessionRename(sessionId, title.trim() === '' ? null : title.trim(), read.session.revision);
        return true;
      } catch (error) {
        notify(errorText(error, t), 'error');
        return false;
      }
    },
    [rpc, workspace, notify, t],
  );

  const forkSession = useCallback(
    (sessionId: string): void => {
      void rpc
        .call<{ session: { sessionId: string } }>('session.fork', { projectId: workspace.projectId, sessionId }, { requestId: newRequestId('fork') })
        .then(async (read) => {
          await workspace.refreshSessions();
          workspace.selectSession(read.session.sessionId);
          goV6({ view: 'chat' });
        })
        .catch((error: unknown) => notify(errorText(error, t), 'error'));
    },
    [rpc, workspace, notify, t],
  );

  const currentProject = projects.find((project) => project.projectId === workspace.projectId) ?? null;
  const currentSession = workspace.sessions.find((entry) => entry.sessionId === workspace.sessionId) ?? null;
  const questionCount = interactions.filter((entry) => entry.chiefSessionId === workspace.sessionId).length;
  const globalQuestions = interactions.length;

  const openProject = useCallback(
    async (path: string): Promise<void> => {
      await workspace.openProject(path);
      setSwitcherOpen(false);
    },
    [workspace],
  );

  const switchProject = useCallback(
    (project: ProjectRow): void => {
      if (project.projectId === workspace.projectId) return;
      void workspace
        .openProject(project.realPath)
        .then(() => setSwitcherOpen(false))
        .catch((error: unknown) => notify(errorText(error, t), 'error'));
    },
    [workspace, notify, t],
  );

  if (auth === 'unknown') return <div className="v6 v6-loading" />;
  if (auth === 'required') {
    return (
      <div className="v6 v6-auth">
        <LoginPage
          rpc={rpc}
          onSuccess={() => {
            setAuth('ready');
            void workspace.refresh();
          }}
        />
      </div>
    );
  }

  const showWelcome = route.view === 'welcome' || (workspace.projectId === '' && !workspace.loading);
  return (
    <div className="v6">
      <V6TopBar
        projects={projects}
        current={currentProject}
        runtime={runtime}
        connection={session.status}
        globalQuestions={globalQuestions}
        onSwitch={switchProject}
        onOpenSwitcher={() => setSwitcherOpen(true)}
        onInbox={() => goV6({ view: 'inbox' })}
        onSettings={() => goV6({ view: 'settings', settingsTab: 'providers' })}
        onToggleRail={() => setRailOpen((open) => !open)}
      />
      <div className="v6-body">
        {route.view !== 'settings' && route.view !== 'welcome' && !showWelcome && (
          <V6ProjectRail
            project={currentProject}
            sessions={workspace.sessions}
            currentSessionId={workspace.sessionId}
            route={route}
            questionCount={questionCount}
            questions={interactions}
            onSelectSession={(sessionId) => {
              workspace.selectSession(sessionId);
              if (route.view !== 'chat') goV6({ view: 'chat' });
              setRailOpen(false);
            }}
            onNewSession={startSession}
            onOpenInbox={() => goV6({ view: 'inbox' })}
            onOpenChat={() => goV6({ view: 'chat' })}
            onOpenProject={() => goV6({ view: 'project', tab: 'board' })}
            onOpenFiles={() => goV6({ view: 'files' })}
            onOpenWorkspace={() => goV6({ view: 'workspace' })}
            onCleanup={cleanupSession}
            onArchive={archiveSession}
            onRename={renameSession}
            onFork={forkSession}
            open={railOpen}
            hasMore={workspace.hasMoreSessions}
            onLoadMore={() => void workspace.loadMoreSessions()}
          />
        )}
        {showWelcome ? (
          <V6WelcomePage
            projects={projects}
            onAddProject={() => setSwitcherOpen(true)}
            onOpenSettings={() => goV6({ view: 'settings', settingsTab: 'providers' })}
            onAddProvider={() => setProviderFormOpen(true)}
            onStart={() => goV6({ view: 'chat' })}
          />
        ) : route.view === 'settings' ? (
          <V6SettingsPage
            route={route}
            rpc={rpc}
            projectId={workspace.projectId}
            preferences={preferences}
            notify={notify}
          />
        ) : route.view === 'inbox' ? (
          <V6InboxPage
            rpc={rpc}
            projectId={workspace.projectId}
            projectName={currentProject?.realPath.split('/').filter(Boolean).pop() ?? ''}
            interactions={interactions}
            onAnswered={() => {
              void rpc.call<{ interactions: readonly V6Interaction[] }>('interaction.list', { projectId: workspace.projectId }).then((read) => setInteractions(read.interactions)).catch(() => undefined);
            }}
            onOpenSession={(sessionId) => {
              workspace.selectSession(sessionId);
              goV6({ view: 'chat' });
            }}
            onOpenWorkspace={() => goV6({ view: 'workspace' })}
          />
        ) : route.view === 'project' ? (
          <V6ProjectPage
            rpc={rpc}
            workspace={workspace}
            route={route}
            onNavigate={(next) => goV6(next)}
            onOpenSession={(sessionId) => {
              workspace.selectSession(sessionId);
              goV6({ view: 'chat' });
            }}
            onOpenFile={(path, taskId) => goV6({ view: 'files', filePath: path, taskId })}
            onHandOff={(text) => {
              setDraft(text);
              goV6({ view: 'chat' });
            }}
            notify={notify}
          />
        ) : route.view === 'files' ? (
          <V6FilesPage
            rpc={rpc}
            projectId={workspace.projectId}
            realPath={workspace.project?.realPath ?? ''}
            route={route}
            onNavigate={(next) => goV6(next)}
            onOpenSession={(sessionId) => {
              workspace.selectSession(sessionId);
              goV6({ view: 'chat' });
            }}
            notify={notify}
          />
        ) : route.view === 'workspace' ? (
          <V6WorkspacePage
            rpc={rpc}
            projectId={workspace.projectId}
            onOpenSession={(sessionId) => {
              workspace.selectSession(sessionId);
              goV6({ view: 'chat' });
            }}
            onOpenFiles={(taskId) => goV6({ view: 'files', taskId })}
            notify={notify}
          />
        ) : (
          <V6ChatScreen
            session={session}
            sessions={workspace.sessions}
            currentSession={currentSession}
            projectId={workspace.projectId}
            projectRealPath={workspace.project?.realPath ?? ''}
            route={route}
            interactions={interactions}
            draft={draft}
            onDraftConsumed={(inserted) => {
              setDraft(null);
              notify(t(inserted ? 'project.handoffSent' : 'project.handoffKept'), inserted ? 'info' : 'error');
            }}
            onOpenInbox={() => goV6({ view: 'inbox' })}
            onHandOff={(text) => setDraft(text)}
            onOpenWorkspace={() => goV6({ view: 'workspace' })}
            onOpenFile={(path, taskId) => goV6({ view: 'files', filePath: path, taskId })}
            onOpenSettings={() => goV6({ view: 'settings', settingsTab: 'models' })}
            onNewSession={startSession}
            onOpenRail={() => setRailOpen((open) => !open)}
            notify={notify}
          />
        )}
      </div>
      {providerFormOpen && (
        <ProviderForm
          rpc={rpc}
          editing={{ providerId: null, revision: null }}
          provider={undefined}
          catalog={catalog.models}
          onSaved={(message) => {
            notify(message, 'success');
            setProviderFormOpen(false);
          }}
          onClose={() => setProviderFormOpen(false)}
        />
      )}
      {switcherOpen && (
        <V6ProjectSwitcher
          projects={projects}
          current={workspace.project}
          onOpen={openProject}
          onRebind={workspace.rebindProject}
          browse={(path) => rpc.call('fs.browse', path === undefined ? {} : { path })}
          onClose={() => setSwitcherOpen(false)}
          onNotice={notify}
        />
      )}
      <ToastHost lift={route.view === 'chat' ? 88 : 0} />
    </div>
  );
}

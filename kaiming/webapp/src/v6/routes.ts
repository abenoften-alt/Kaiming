import { useCallback, useEffect, useState } from 'react';
import { navigate } from '../app/router';

export type V6View = 'chat' | 'inbox' | 'project' | 'files' | 'workspace' | 'settings' | 'welcome';

export interface V6Route {
  readonly view: V6View;
  readonly tab?: 'board' | 'tasks' | 'modules';
  readonly selected: string | null;
  readonly filePath: string | null;
  readonly taskId: string | null;
  readonly settingsTab: 'providers' | 'models' | 'usage' | 'appearance';
}

const SETTINGS = new Set(['providers', 'models', 'usage', 'appearance']);
const TABS = new Set(['board', 'tasks', 'modules']);

export function parseV6Route(pathname: string, search = ''): V6Route {
  const query = new URLSearchParams(search);
  const parts = pathname.split('/').filter(Boolean);
  const root = parts[0] === 'v6';
  const view = root ? parts[1] ?? 'chat' : 'chat';
  const settingsTab = SETTINGS.has(parts[2] ?? '') ? (parts[2] as V6Route['settingsTab']) : 'providers';
  const tab = TABS.has(query.get('tab') ?? '') ? (query.get('tab') as V6Route['tab']) : 'board';
  return {
    view:
      view === 'inbox' || view === 'project' || view === 'files' || view === 'workspace' || view === 'settings' || view === 'welcome'
        ? view
        : 'chat',
    tab,
    selected: query.get('selected') || null,
    filePath: query.get('path') || null,
    taskId: query.get('taskId') || null,
    settingsTab,
  };
}

export function v6Href(route: Partial<V6Route> & Pick<V6Route, 'view'>): string {
  switch (route.view) {
    case 'project': {
      const query = new URLSearchParams();
      query.set('tab', route.tab ?? 'board');
      if (route.selected) query.set('selected', route.selected);
      return `/v6/project?${query.toString()}`;
    }
    case 'files': {
      const query = new URLSearchParams();
      if (route.filePath) query.set('path', route.filePath);
      if (route.taskId) query.set('taskId', route.taskId);
      return query.size > 0 ? `/v6/files?${query.toString()}` : '/v6/files';
    }
    case 'settings':
      return `/v6/settings/${route.settingsTab ?? 'providers'}`;
    case 'inbox':
      return '/v6/inbox';
    case 'workspace':
      return '/v6/workspace';
    case 'welcome':
      return '/v6/welcome';
    default:
      return '/v6';
  }
}

export function goV6(route: Partial<V6Route> & Pick<V6Route, 'view'>, replace = false): void {
  navigate(v6Href(route), { replace });
}

export function useV6Route(): V6Route {
  const [route, setRoute] = useState<V6Route>(() => parseV6Route(window.location.pathname, window.location.search));
  const onPop = useCallback(() => setRoute(parseV6Route(window.location.pathname, window.location.search)), []);
  useEffect(() => {
    window.addEventListener('popstate', onPop);
    const parsed = parseV6Route(window.location.pathname, window.location.search);
    if (parsed.view === 'chat' && window.location.pathname !== '/v6' && window.location.pathname !== '/v6/') {
      window.history.replaceState({}, '', '/v6');
    }
    setRoute(parsed);
    return () => window.removeEventListener('popstate', onPop);
  }, [onPop]);
  return route;
}

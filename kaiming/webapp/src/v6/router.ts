import { useCallback, useEffect, useState } from 'react';

export type ProjectTab = 'board' | 'tasks' | 'modules';
export type SettingsTab = 'providers' | 'models' | 'usage' | 'appearance';

export type V6Route =
  | { readonly view: 'chat' }
  | { readonly view: 'inbox' }
  | { readonly view: 'project'; readonly tab: ProjectTab; readonly selected: string | null }
  | { readonly view: 'files' }
  | { readonly view: 'workspace' }
  | { readonly view: 'settings'; readonly tab: SettingsTab }
  | { readonly view: 'welcome' };

const SETTINGS_TABS: readonly SettingsTab[] = ['providers', 'models', 'usage', 'appearance'];
const PROJECT_TABS: readonly ProjectTab[] = ['board', 'tasks', 'modules'];

export function parsePath(pathname: string, search = ''): V6Route {
  const path = pathname.replace(/^\/v6(?=\/|$)/, '') || '/';
  const params = new URLSearchParams(search);
  if (path === '/' || path === '') return { view: 'chat' };
  if (path === '/inbox') return { view: 'inbox' };
  if (path === '/files') return { view: 'files' };
  if (path === '/workspace') return { view: 'workspace' };
  if (path === '/welcome') return { view: 'welcome' };
  if (path === '/project' || path.startsWith('/project/')) {
    const tab = params.get('tab');
    const selected = params.get('selected');
    return {
      view: 'project',
      tab: tab !== null && PROJECT_TABS.includes(tab as ProjectTab) ? (tab as ProjectTab) : 'board',
      selected: selected === null || selected === '' ? null : selected,
    };
  }
  if (path === '/settings' || path.startsWith('/settings/')) {
    const tab = path.split('/')[2] as SettingsTab | undefined;
    return { view: 'settings', tab: tab !== undefined && SETTINGS_TABS.includes(tab) ? tab : 'providers' };
  }
  return { view: 'chat' };
}

export function projectIdOf(search = ''): string | null {
  const value = new URLSearchParams(search).get('project');
  return value === null || value === '' ? null : value;
}

export function hrefOf(route: V6Route, projectId: string | null): string {
  const query = projectId === null ? '' : `?project=${encodeURIComponent(projectId)}`;
  switch (route.view) {
    case 'chat':
      return `/v6${query}`;
    case 'inbox':
      return `/v6/inbox${query}`;
    case 'files':
      return `/v6/files${query}`;
    case 'workspace':
      return `/v6/workspace${query}`;
    case 'welcome':
      return `/v6/welcome${query}`;
    case 'project': {
      const params = new URLSearchParams();
      if (projectId !== null) params.set('project', projectId);
      if (route.tab !== 'board') params.set('tab', route.tab);
      if (route.selected !== null) params.set('selected', route.selected);
      const suffix = params.toString();
      return `/v6/project${suffix === '' ? '' : `?${suffix}`}`;
    }
    case 'settings':
      return `/v6/settings/${route.tab}${query}`;
  }
}

export function navigate(path: string, options: { replace?: boolean } = {}): void {
  const current = `${window.location.pathname}${window.location.search}`;
  if (current === path) return;
  window.history[options.replace === true ? 'replaceState' : 'pushState']({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function useRoute(): V6Route {
  const [route, setRoute] = useState<V6Route>(() => parsePath(window.location.pathname, window.location.search));
  const onPop = useCallback(() => setRoute(parsePath(window.location.pathname, window.location.search)), []);
  useEffect(() => {
    window.addEventListener('popstate', onPop);
    const parsed = parsePath(window.location.pathname, window.location.search);
    const path = window.location.pathname;
    const known =
      /^\/v6\/?$/.test(path) ||
      /^\/v6\/(inbox|files|workspace|welcome)\/?$/.test(path) ||
      /^\/v6\/project\/?$/.test(path) ||
      /^\/v6\/settings\/[^/]+\/?$/.test(path);
    if (!known) {
      const canonical = hrefOf(parsed, projectIdOf(window.location.search));
      const current = `${window.location.pathname}${window.location.search}`;
      if (canonical !== current) window.history.replaceState({}, '', canonical);
    }
    setRoute(parsed);
    return () => window.removeEventListener('popstate', onPop);
  }, [onPop]);
  return route;
}

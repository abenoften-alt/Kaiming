import { useCallback, useEffect, useState } from 'react';

export interface Route {
  path: string;
  segments: string[];
  query: URLSearchParams;
}

function parse(): Route {
  const path = window.location.pathname.startsWith('/v6') ? window.location.pathname : '/v6';
  return { path, segments: path.split('/').filter(Boolean), query: new URLSearchParams(window.location.search) };
}
export function useRoute(): [Route, (next: string, options?: { replace?: boolean; project?: string }) => void] {
  const [route, setRoute] = useState<Route>(parse());
  useEffect(() => {
    const update = (): void => setRoute(parse());
    window.addEventListener('popstate', update);
    return () => window.removeEventListener('popstate', update);
  }, []);

  const navigate = useCallback((next: string, options: { replace?: boolean; project?: string } = {}) => {
    const target = options.project === undefined ? next : withProject(next, options.project);
    if (options.replace === true) window.history.replaceState(null, '', target);
    else window.history.pushState(null, '', target);
    setRoute(parse());
  }, []);

  return [route, navigate];
}

export function withProject(path: string, projectId: string): string {
  const [pathname, existingQuery = ''] = path.split('?');
  const query = new URLSearchParams(existingQuery);
  query.set('project', projectId);
  return `${pathname ?? path}?${query.toString()}`;
}

export function projectHref(path: string, projectId: string): string {
  return withProject(path, projectId);
}

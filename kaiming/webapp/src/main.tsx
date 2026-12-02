import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { V6App } from './v6/App';
import { AppErrorBoundary } from './app/ErrorBoundary';
import './theme/tokens.css';
import './theme/base.css';

const pathname = window.location.pathname;
// v6 is the default shell at `/`. The classic shell stays reachable at `/classic` and on its own
// business routes so old bookmarks keep working; it is no longer what a fresh visit lands on.
const classic =
  pathname === '/classic' ||
  pathname.startsWith('/classic/') ||
  pathname === '/project' ||
  pathname.startsWith('/project/') ||
  pathname === '/requirements' ||
  pathname.startsWith('/requirements/') ||
  pathname === '/settings' ||
  pathname.startsWith('/settings/') ||
  pathname === '/files';
const Root = classic ? App : V6App;

const rootElement = document.getElementById('root');
if (rootElement === null) {
  throw new Error('the #root element is missing');
}
createRoot(rootElement).render(
  <StrictMode>
    <AppErrorBoundary>
      <Root />
    </AppErrorBoundary>
  </StrictMode>,
);

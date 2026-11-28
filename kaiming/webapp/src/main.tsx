import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { V6App } from './v6/App';
import { AppErrorBoundary } from './app/ErrorBoundary';
import './theme/tokens.css';
import './theme/base.css';

const v6 = window.location.pathname === '/v6' || window.location.pathname.startsWith('/v6/');
const Root = v6 ? V6App : App;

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

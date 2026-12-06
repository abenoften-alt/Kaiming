import type { JSX } from 'react';
import { Icon, type IconName } from '../design/Icon';
import { useI18n } from '../i18n/I18nProvider';

export type MobileTab = 'chat' | 'inbox' | 'project' | 'files' | 'workspace';

const ITEMS: ReadonlyArray<{ readonly tab: MobileTab; readonly icon: IconName; readonly label: 'rail.chat' | 'rail.inbox' | 'rail.project' | 'rail.files' | 'rail.gitWorkspace'; readonly path: string }> = [
  { tab: 'chat', icon: 'chat', label: 'rail.chat', path: '/v6' },
  { tab: 'inbox', icon: 'inbox', label: 'rail.inbox', path: '/v6/inbox' },
  { tab: 'project', icon: 'project', label: 'rail.project', path: '/v6/project' },
  { tab: 'files', icon: 'files', label: 'rail.files', path: '/v6/files' },
  { tab: 'workspace', icon: 'branch', label: 'rail.gitWorkspace', path: '/v6/workspace' },
];

export function MobileNav({
  active,
  projectId,
  onNavigate,
}: {
  readonly active: MobileTab;
  readonly projectId: string;
  readonly onNavigate: (path: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  const query = `?project=${encodeURIComponent(projectId)}`;
  return (
    <nav className="tbar mobile-nav" aria-label={t('shell.aria.mobileNav')} data-testid="v6-mobile-nav">
      {ITEMS.map((item) => {
        const href = `${item.path}${query}`;
        return (
          <a
            key={item.tab}
            className={`tbi${active === item.tab ? ' on' : ''}`}
            href={href}
            aria-current={active === item.tab ? 'page' : undefined}
            data-testid={`v6-mobile-nav-${item.tab}`}
            onClick={(event) => { event.preventDefault(); onNavigate(href); }}
          >
            <Icon name={item.icon} size={18} />
            <span>{t(item.label)}</span>
          </a>
        );
      })}
    </nav>
  );
}

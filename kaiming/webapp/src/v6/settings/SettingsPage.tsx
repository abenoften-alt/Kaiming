import type { RpcClient } from '../../api/rpc';
import type { PreferencesApi } from '../../app/usePreferences';
import type { V6Route } from '../routes';
import { goV6 } from '../routes';
import { ProvidersPage } from '../../settings/ProvidersPage';
import { ModelsPage } from '../../settings/ModelsPage';
import { UsagePage } from '../../settings/UsagePage';
import { AppearancePage } from '../../settings/AppearancePage';

export interface V6SettingsPageProps {
  readonly route: V6Route;
  readonly rpc: RpcClient;
  readonly projectId: string;
  readonly preferences: PreferencesApi;
  readonly notify: (message: string, kind?: 'info' | 'success' | 'error') => void;
}

const TABS = [
  ['providers', 'Providers'],
  ['models', '模型'],
  ['usage', '用量'],
  ['appearance', '外观'],
] as const;

export function V6SettingsPage({ route, rpc, projectId, preferences, notify }: V6SettingsPageProps) {
  return (
    <div className="v6-settings" data-testid="v6-settings-page">
      <aside className="v6-settings-rail" aria-label="设置">
        <div className="h">设置</div>
        {TABS.map(([tab, label]) => (
          <button type="button" key={tab} className={`v6-ri${route.settingsTab === tab ? ' on' : ''}`} onClick={() => goV6({ view: 'settings', settingsTab: tab })}>
            <span className="ico" aria-hidden="true">·</span>
            <span className="sp">{label}</span>
          </button>
        ))}
      </aside>
      <div className="v6-settings-main">
        {route.settingsTab === 'appearance' && <div className="v6-alert" style={{ margin: '16px 32px 0' }}>V6 预览使用浅色主题；主题设置只作用于经典界面。</div>}
        {route.settingsTab === 'providers' && <ProvidersPage rpc={rpc} projectId={projectId} onSaved={(message) => notify(message, 'success')} />}
        {route.settingsTab === 'models' && (
          <ModelsPage rpc={rpc} projectId={projectId} onSaved={(message) => notify(message, 'success')} onError={(message) => notify(message, 'error')} />
        )}
        {route.settingsTab === 'usage' && <UsagePage rpc={rpc} projectId={projectId} />}
        {route.settingsTab === 'appearance' && (
          <AppearancePage
            locale={preferences.locale}
            onLocale={preferences.setLocale}
            theme={preferences.themePreference}
            onTheme={preferences.setThemePreference}
            density={preferences.density}
            onDensity={preferences.setDensity}
          />
        )}
      </div>
    </div>
  );
}

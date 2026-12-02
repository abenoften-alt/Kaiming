import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type ReactNode,
} from 'react';
import { newRequestId, type RpcClient } from '../data/rpc';
import type { RuntimeStatus } from '../data/runtime';
import type { ThemeSetting } from '../data/theme';
import { toast } from '../data/toast';
import { useRoute } from '../router';
import { Icon, StateGlyph } from '../design/Icon';
import { useI18n, type Translate } from '../i18n/I18nProvider';
import { LOCALES, LOCALE_LABELS, type MessageKey } from '../i18n/catalog';
import { roleLabel } from '../chat/task-view';
import {
  ProviderForm,
  apiLabel,
  isConflictError,
  providerErrorText,
  type CatalogModel,
  type ProviderView,
} from './ProviderForm';
import './settings.css';

interface Assignment {
  readonly providerId: string;
  readonly modelId: string;
  /** Pi thinking level saved with this model; empty means the row never set one. */
  readonly thinkingLevel?: string;
  readonly revision: number;
}

interface ConfigView {
  readonly roleId: string;
  readonly effective: {
    readonly providerId: string;
    readonly modelId: string;
    readonly thinkingLevel: string;
    readonly thinkingLevels?: readonly string[];
    readonly source: string;
  };
  /** What each layer stores — an inherited model is not a saved choice. */
  readonly overrides: {
    readonly role: Assignment | null;
    readonly project: Assignment | null;
    readonly projectRole: Assignment | null;
  };
  readonly providers: readonly ProviderView[];
}

interface CompactionConfig {
  readonly auto: boolean;
  readonly thresholdPercent: number;
  readonly revision: number;
}

interface UsageFigures {
  readonly responses: number;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly cacheReadTokens: number | null;
  readonly cacheWriteTokens: number | null;
  readonly reasoningTokens: number | null;
  readonly costTotal: number | null;
}

interface UsageReport {
  readonly scope: 'project' | 'all';
  readonly totals: UsageFigures;
  readonly byRole: ReadonlyArray<UsageFigures & { readonly roleId: string }>;
  readonly byModel: ReadonlyArray<UsageFigures & { readonly providerId: string; readonly modelId: string }>;
}

interface EditingProvider {
  readonly providerId: string | null;
  readonly revision: number | null;
}

type SettingsTab = 'providers' | 'models' | 'usage' | 'appearance';
type Scope = 'global' | 'project';

interface SettingsPageProps {
  readonly rpc: RpcClient;
  readonly projectId: string;
  readonly theme: ThemeSetting;
  readonly setTheme: (value: ThemeSetting) => void;
  readonly onNavigate: (path: string) => void;
}

const TABS: ReadonlyArray<{ tab: SettingsTab; label: MessageKey }> = [
  { tab: 'providers', label: 'settings.tab.providers' },
  { tab: 'models', label: 'settings.tab.models' },
  { tab: 'usage', label: 'settings.tab.usage' },
  { tab: 'appearance', label: 'settings.tab.appearance' },
];

/** The server accepts any integer 50–95; the select offers the usual steps. */
const THRESHOLD_OPTIONS: readonly number[] = [50, 55, 60, 65, 70, 75, 80, 85, 90, 95];

const ROLES = ['chief', 'designer', 'developer', 'reviewer', 'tester', 'settler', 'investigator'] as const;
type RoleId = (typeof ROLES)[number];

const LEVEL_KEYS: Record<string, MessageKey> = {
  off: 'settings.level.off',
  minimal: 'settings.level.minimal',
  low: 'settings.level.low',
  medium: 'settings.level.medium',
  high: 'settings.level.high',
  xhigh: 'settings.level.xhigh',
  max: 'settings.level.max',
};

const SOURCE_KEYS: Record<string, MessageKey> = {
  'project-role': 'models.source.projectRole',
  role: 'models.source.role',
  project: 'models.source.project',
  server: 'models.source.server',
};

const SOURCE_TITLE_KEYS: Record<string, MessageKey> = {
  'project-role': 'models.sourceTitle.projectRole',
  role: 'models.sourceTitle.role',
  project: 'models.sourceTitle.project',
  server: 'models.sourceTitle.server',
};

/**
 * Settings: one left menu and one pane, both owned by this page. The shell hides its project rail
 * for `/v6/settings/*`, so this page supplies the 264px rail from the prototype and fills the rest
 * of the height under the top bar.
 */
export function SettingsPage({ rpc, projectId, theme, setTheme, onNavigate }: SettingsPageProps): JSX.Element {
  const route = useRoute();
  const { t } = useI18n();
  const tab: SettingsTab = route.view === 'settings' ? route.tab : 'providers';
  const { projectName, runtime } = useSettingsChrome(rpc, projectId);
  const projectQuery = projectId === '' ? '' : `?project=${encodeURIComponent(projectId)}`;
  const label =
    projectName === null ? t('common.reading') : projectName === '' ? t('settings.noProject') : projectName;
  const sandbox =
    runtime === undefined
      ? t('common.reading')
      : runtime === null || runtime.sandbox === null
        ? t('common.unknown')
        : runtime.sandbox.mode;
  const quota =
    runtime === undefined
      ? t('common.reading')
      : runtime === null || runtime.specialists.max <= 0
        ? t('settings.quotaUnconfigured')
        : String(runtime.specialists.max);

  return (
    <div className="sp stg-shell" data-testid="v6-settings">
      <nav className="rail stg-rail" aria-label={t('settings.title')}>
        <div className="col stg-rail-head">
          <span className="b6" style={{ fontSize: 15 }}>{t('settings.title')}</span>
          <span className="t12 f2 ell" data-testid="settings-project" title={label}>
            {t('settings.project', { name: label })}
          </span>
        </div>
        <div className="col stg-tabs">
          {TABS.map((entry) => (
            <a
              key={entry.tab}
              className={`ri${tab === entry.tab ? ' on' : ''}`}
              href={`/v6/settings/${entry.tab}${projectQuery}`}
              aria-current={tab === entry.tab ? 'page' : undefined}
              onClick={(event) => {
                event.preventDefault();
                onNavigate(`/v6/settings/${entry.tab}${projectQuery}`);
              }}
              data-testid={`settings-tab-${entry.tab}`}
            >
              {t(entry.label)}
            </a>
          ))}
        </div>
        <span className="sp" />
        <div className="col stg-rail-note">
          <span className="b6" style={{ color: 'var(--fg)' }}>{t('settings.envHeading')}</span>
          <span>{t('settings.sandboxMode', { value: sandbox })}</span>
          <span className="stg-mono stg-env" title={t('settings.sandboxTitle')}>KAIMING_SANDBOX</span>
          <span>{t('settings.specialistsMax', { value: quota })}</span>
          <span className="stg-mono stg-env" title={t('settings.specialistsTitle')}>KAIMING_MAX_CONCURRENT_SPECIALISTS</span>
          {runtime === null && <span className="c-dec">{t('settings.runtimeFailed')}</span>}
          <span className="f3">{t('settings.envHint')}</span>
        </div>
        <a
          className="ri f2"
          href={`/v6${projectQuery}`}
          onClick={(event) => {
            event.preventDefault();
            onNavigate(`/v6${projectQuery}`);
          }}
          data-testid="settings-back"
        >
          <Icon name="chevron" size={14} />
          <span className="sp">{t('settings.backToProject')}</span>
        </a>
      </nav>
      <main className="col sp stg-main">
        {tab === 'providers' && <ProvidersPane rpc={rpc} projectId={projectId} />}
        {tab === 'models' && (
          <ModelsPane rpc={rpc} projectId={projectId} projectName={label} onNavigate={onNavigate} />
        )}
        {tab === 'usage' && <UsagePane rpc={rpc} projectId={projectId} />}
        {tab === 'appearance' && <AppearancePane theme={theme} setTheme={setTheme} />}
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Shared reads
 * ---------------------------------------------------------------------------------------------- */

function useSettingsChrome(
  rpc: RpcClient,
  projectId: string,
): { readonly projectName: string | null; readonly runtime: RuntimeStatus | null | undefined } {
  const [projectName, setProjectName] = useState<string | null>(null);
  const [runtime, setRuntime] = useState<RuntimeStatus | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    setRuntime(undefined);
    if (projectId === '') {
      setProjectName('');
    } else {
      setProjectName(null);
      void rpc
        .call<{ project: { realPath: string } }>('project.get', { projectId })
        .then((read) => {
          if (!cancelled) setProjectName(baseName(read.project.realPath));
        })
        .catch(() => {
          // The technical identity is still truthful when the summary read fails.
          if (!cancelled) setProjectName(projectId);
        });
    }
    void rpc
      .call<RuntimeStatus>('runtime.status', {})
      .then((read) => {
        if (!cancelled) setRuntime(read);
      })
      .catch(() => {
        if (!cancelled) setRuntime(null);
      });
    return () => {
      cancelled = true;
    };
  }, [rpc, projectId]);
  return { projectName, runtime };
}

function useProviders(
  rpc: RpcClient,
  projectId: string,
): {
  readonly providers: readonly ProviderView[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly reload: () => Promise<void>;
} {
  const [providers, setProviders] = useState<readonly ProviderView[]>([]);
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const sequence = useRef(0);
  const reload = useCallback(async (): Promise<void> => {
    const ticket = sequence.current + 1;
    sequence.current = ticket;
    setLoading(true);
    setError(null);
    try {
      const read = await rpc.call<ConfigView>('config.get', {
        roleId: 'chief',
        ...(projectId === '' ? {} : { projectId }),
      });
      if (sequence.current !== ticket) return;
      setProviders(read.providers);
      setError(null);
    } catch (cause) {
      if (sequence.current !== ticket) return;
      setProviders([]);
      setError(providerErrorText(cause, t));
    } finally {
      if (sequence.current === ticket) setLoading(false);
    }
  }, [rpc, projectId, t]);
  useEffect(() => {
    // The previous project's providers must not survive a project switch while the read is in flight.
    setProviders([]);
    setError(null);
    void reload();
    return () => {
      sequence.current += 1;
    };
  }, [reload]);
  return { providers, loading, error, reload };
}

/**
 * The catalogue is read only when the editor needs it: it is a long list, and the list page itself
 * never renders a picker. A failed read is retriable without reopening the dialog.
 */
function useCatalog(
  rpc: RpcClient,
  enabled: boolean,
): {
  readonly models: readonly CatalogModel[];
  readonly loading: boolean;
  readonly failed: boolean;
  readonly retry: () => void;
} {
  const [models, setModels] = useState<readonly CatalogModel[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const loaded = useRef(false);
  const lastAttempt = useRef(-1);
  useEffect(() => {
    if (!enabled) return;
    if (loaded.current && lastAttempt.current === attempt) return;
    lastAttempt.current = attempt;
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    void rpc
      .call<{
        providers: Array<{
          providerId: string;
          models: Array<{
            modelId: string;
            name: string;
            api: string;
            reasoning: boolean;
            thinkingLevels: readonly string[];
            contextWindow: number;
            maxTokens: number;
          }>;
        }>;
      }>('config.catalog', {})
      .then((read) => {
        if (cancelled) return;
        const next = read.providers.flatMap((provider) =>
          provider.models.map((model) => ({
            providerId: provider.providerId,
            id: model.modelId,
            name: model.name,
            api: model.api,
            reasoning: model.reasoning,
            thinkingLevels: model.thinkingLevels,
            contextWindow: model.contextWindow,
            maxTokens: model.maxTokens,
          })),
        );
        loaded.current = true;
        setModels(next);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) {
          loaded.current = false;
          setFailed(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [rpc, enabled, attempt]);
  const retry = useCallback((): void => setAttempt((current) => current + 1), []);
  return { models, loading, failed, retry };
}

/**
 * Every role's effective configuration for one scope, read in parallel. A partial failure is still an
 * error page: a missing row would otherwise look like "inherits the default" when it is unknown.
 */
function useRoleConfigs(
  rpc: RpcClient,
  projectId: string | undefined,
): {
  readonly configs: readonly ConfigView[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly reload: () => Promise<void>;
} {
  const [configs, setConfigs] = useState<readonly ConfigView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { t } = useI18n();
  const sequence = useRef(0);
  const reload = useCallback(async (): Promise<void> => {
    const ticket = sequence.current + 1;
    sequence.current = ticket;
    setLoading(true);
    setError(null);
    const reads = await Promise.all(
      ROLES.map(async (roleId) => {
        try {
          const config = await rpc.call<ConfigView>('config.get', {
            roleId,
            ...(projectId === undefined ? {} : { projectId }),
          });
          return { config, error: null as string | null };
        } catch (cause) {
          return { config: null, error: providerErrorText(cause, t) };
        }
      }),
    );
    if (sequence.current !== ticket) return;
    const failures = reads
      .map((read) => read.error)
      .filter((message): message is string => message !== null);
    const good = reads
      .map((read) => read.config)
      .filter((config): config is ConfigView => config !== null);
    setConfigs(good);
    setError(
      failures.length === 0
        ? null
        : failures.length === ROLES.length
          ? failures[0] ?? t('settings.readFailed')
          : t('settings.partialRoleReadFailed', { reason: failures[0] ?? t('settings.readFailed') }),
    );
    setLoading(false);
  }, [rpc, projectId, t]);
  useEffect(() => {
    // A scope switch must not leave the other scope's rows selectable while its read is in flight.
    setConfigs([]);
    setError(null);
    void reload();
    return () => {
      sequence.current += 1;
    };
  }, [reload]);
  return { configs, loading, error, reload };
}

function useCompaction(
  rpc: RpcClient,
): {
  readonly compaction: CompactionConfig | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly reload: () => Promise<void>;
} {
  const [compaction, setCompaction] = useState<CompactionConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { t } = useI18n();
  const sequence = useRef(0);
  const reload = useCallback(async (): Promise<void> => {
    const ticket = sequence.current + 1;
    sequence.current = ticket;
    setLoading(true);
    setError(null);
    try {
      const read = await rpc.call<{ config: CompactionConfig }>('compaction.get', {});
      if (sequence.current !== ticket) return;
      setCompaction(read.config);
      setError(null);
    } catch (cause) {
      if (sequence.current !== ticket) return;
      setError(providerErrorText(cause, t));
    } finally {
      if (sequence.current === ticket) setLoading(false);
    }
  }, [rpc, t]);
  useEffect(() => {
    void reload();
    return () => {
      sequence.current += 1;
    };
  }, [reload]);
  return { compaction, loading, error, reload };
}

/* ------------------------------------------------------------------------------------------------
 * Providers
 * ---------------------------------------------------------------------------------------------- */

function ProvidersPane({ rpc, projectId }: { rpc: RpcClient; projectId: string }): JSX.Element {
  const { providers, loading, error, reload } = useProviders(rpc, projectId);
  const [editing, setEditing] = useState<EditingProvider | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [result, setResult] = useState<{ providerId: string; ok: boolean; detail: string } | null>(null);
  const { t } = useI18n();
  const catalog = useCatalog(rpc, editing !== null);
  const edited = editing === null ? undefined : providers.find((entry) => entry.providerId === editing.providerId);

  // The provider may disappear while its dialog is open (another tab edited the list). Close it
  // rather than leave a form editing an identity that no longer exists.
  useEffect(() => {
    if (editing === null || editing.providerId === null || loading || error !== null) return;
    if (!providers.some((entry) => entry.providerId === editing.providerId)) setEditing(null);
  }, [editing, providers, loading, error]);

  const test = async (provider: ProviderView): Promise<void> => {
    setTesting(provider.providerId);
    setResult(null);
    try {
      const read = await rpc.call<{ available: boolean; detail: string }>(
        'config.test',
        {
          providerId: provider.providerId,
          modelId: provider.models[0]?.id ?? '',
          ...(projectId === '' ? {} : { projectId }),
        },
        { requestId: newRequestId('provider-test') },
      );
      setResult({ providerId: provider.providerId, ok: read.available, detail: read.detail ?? '' });
    } catch (cause) {
      setResult({ providerId: provider.providerId, ok: false, detail: providerErrorText(cause, t) });
    } finally {
      setTesting(null);
    }
  };

  return (
    <section className="col stg-pane" data-testid="providers">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="col sp" style={{ gap: 4 }}>
          <span className="t20 b6">{t('providers.title')}</span>
          <span className="t13 f2">{t('providers.intro')}</span>
        </div>
        <button
          type="button"
          className="btn pri"
          onClick={() => setEditing({ providerId: null, revision: null })}
          data-testid="add-provider"
        >
          {t('providers.add')}
        </button>
      </div>

      {error !== null && (
        <div className="stg-error" data-testid="providers-failed">
          <span className="sp">{error}</span>
          <button type="button" className="stg-link" onClick={() => void reload()}>
            {t('common.retry')}
          </button>
        </div>
      )}

      {error === null && providers.length === 0 && (
        <div className="col card stg-empty">
          <span className="b5">{loading ? t('providers.loading') : t('providers.empty')}</span>
          {!loading && (
            <span className="t12 f2">
              {t('providers.emptyHint')}
            </span>
          )}
        </div>
      )}

      <div className="col stg-provider-list">
      {error === null &&
        providers.map((provider) => (
          <div className="col card stg-provider" key={provider.providerId} data-testid="provider-row">
            <div className="row stg-provider-head">
              <span className="b6">{provider.name}</span>
              <span className="stg-mono t12 f2">{provider.providerId}</span>
              {provider.credentialConfigured ? (
                <span className="st ok">
                  <StateGlyph kind="done" size={12} />
                  {t('providers.credentialConfigured')}
                </span>
              ) : (
                <span className="st bad">
                  <StateGlyph kind="block" size={12} />
                  {t('providers.credentialMissing')}
                </span>
              )}
              <span className="sp" />
              <button
                type="button"
                className="btn sm"
                onClick={() => setEditing({ providerId: provider.providerId, revision: provider.revision })}
                data-testid="provider-edit"
              >
                {t('providers.edit')}
              </button>
              <button
                type="button"
                className="btn sm"
                disabled={testing !== null}
                onClick={() => void test(provider)}
                data-testid="provider-test"
              >
                {testing === provider.providerId ? t('providers.testing') : t('providers.test')}
              </button>
            </div>
            <div className="row t12 f2 stg-provider-meta">
              <span>{apiLabel(provider.api, t)}</span>
              <span className="stg-mono">{provider.baseUrl}</span>
              <span className="stg-mono">
                {provider.models.length === 0
                  ? t('providers.noModels')
                  : provider.models.map((model) => model.id).join(' · ')}
              </span>
            </div>
            {result !== null && result.providerId === provider.providerId && (
              <div
                className={result.ok ? 'row t12 c-ok' : 'row t12 c-bad'}
                data-testid={result.ok ? 'provider-test-ok' : 'provider-test-failed'}
              >
                {result.ok ? <StateGlyph kind="done" size={12} /> : <StateGlyph kind="block" size={12} />}
                <span title={result.ok ? result.detail : undefined}>
                  {result.ok
                    ? t('providers.reachableName', { name: provider.name })
                    : t('providers.unreachableName', {
                        name: provider.name,
                        reason: result.detail !== '' ? result.detail : t('providers.testFailedNoDetail'),
                      })}
                </span>
              </div>
            )}
          </div>
        ))}
      </div>

      <span className="t12 f3">
        {t('providers.footer')}
      </span>

      {editing !== null && (editing.providerId === null || edited !== undefined) && (
        <ProviderForm
          key={editing.providerId ?? 'new'}
          rpc={rpc}
          projectId={projectId}
          editing={editing}
          provider={edited}
          catalog={catalog.models}
          catalogLoading={catalog.loading}
          catalogFailed={catalog.failed}
          onRetryCatalog={catalog.retry}
          onSaved={async () => {
            toast(t('settings.saved'), 'success');
            setResult(null);
            await reload();
          }}
          onConflict={() => reload()}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Models
 * ---------------------------------------------------------------------------------------------- */

function ModelsPane({
  rpc,
  projectId,
  projectName,
  onNavigate,
}: {
  rpc: RpcClient;
  projectId: string;
  projectName: string;
  onNavigate: (path: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  const [scope, setScope] = useState<Scope>(projectId === '' ? 'global' : 'project');
  const scopedProject = scope === 'project' && projectId !== '' ? projectId : undefined;
  const { configs, loading, error, reload } = useRoleConfigs(rpc, scopedProject);
  const compaction = useCompaction(rpc);
  const [saving, setSaving] = useState<string | null>(null);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [compactionError, setCompactionError] = useState<string | null>(null);
  const providers = configs[0]?.providers ?? [];
  const allModels = useMemo(
    () => providers.flatMap((provider) => provider.models.map((model) => ({ provider, model }))),
    [providers],
  );
  const currentCompaction = compaction.compaction;
  const projectQuery = projectId === '' ? '' : `?project=${encodeURIComponent(projectId)}`;

  const commit = async (key: string, run: () => Promise<unknown>): Promise<void> => {
    setSaving(key);
    setModelsError(null);
    try {
      await run();
      await reload();
      toast(t('settings.saved'), 'success');
    } catch (cause) {
      const message = providerErrorText(cause, t);
      setModelsError(isConflictError(cause) ? t('models.saveConflict', { message }) : message);
      toast(message, 'error');
      if (isConflictError(cause)) void reload();
    } finally {
      setSaving(null);
    }
  };

  const assign = async (
    key: string,
    layer: { roleId?: RoleId; projectId?: string },
    value: string,
    own: Assignment | null | undefined,
  ): Promise<void> => {
    if (value === '') {
      await commit(key, () =>
        rpc.call('config.clear', layer, { requestId: newRequestId('config-clear') }),
      );
      return;
    }
    const chosen = parseModelKey(value);
    if (chosen === null) return;
    const entry = allModels.find(
      (candidate) => candidate.provider.providerId === chosen.providerId && candidate.model.id === chosen.modelId,
    );
    if (entry === undefined) return;
    const kept = own?.thinkingLevel ?? '';
    const levels = entry.model.thinkingLevels ?? ['off'];
    // Keep the level only when the new model still accepts it: a level belongs to a model, and
    // carrying one over silently would either be clamped or rejected without the user seeing why.
    const thinkingLevel = kept !== '' && levels.includes(kept) ? kept : '';
    await commit(key, () =>
      rpc.call(
        'config.save',
        {
          ...layer,
          // The revision of the row being changed: null creates, a number updates.
          expectedRevision: own?.revision ?? null,
          value: { kind: 'model', providerId: chosen.providerId, modelId: chosen.modelId, thinkingLevel },
        },
        { requestId: newRequestId('config-assign') },
      ),
    );
  };

  /** The level is a field of the row that already exists: only its value changes. */
  const assignLevel = async (
    key: string,
    layer: { roleId?: RoleId; projectId?: string },
    own: Assignment,
    thinkingLevel: string,
  ): Promise<void> => {
    await commit(key, () =>
      rpc.call(
        'config.save',
        {
          ...layer,
          expectedRevision: own.revision,
          value: {
            kind: 'model',
            providerId: own.providerId,
            modelId: own.modelId,
            thinkingLevel,
          },
        },
        { requestId: newRequestId('config-level') },
      ),
    );
  };

  const saveCompaction = async (next: { auto: boolean; thresholdPercent: number }): Promise<void> => {
    const current = compaction.compaction;
    if (current === null) return;
    setSaving('compaction');
    setCompactionError(null);
    try {
      await rpc.call(
        'compaction.save',
        { ...next, expectedRevision: current.revision },
        { requestId: newRequestId('compaction-save') },
      );
      await compaction.reload();
      toast(t('settings.saved'), 'success');
    } catch (cause) {
      const message = providerErrorText(cause, t);
      setCompactionError(message);
      toast(message, 'error');
      if (isConflictError(cause)) void compaction.reload();
    } finally {
      setSaving(null);
    }
  };

  const optionsFor = (own: Assignment | null | undefined, effectiveModelId: string): ReactNode => {
    const offered = new Set(allModels.map((entry) => `${entry.provider.providerId}\u0000${entry.model.id}`));
    const ownKey = own === undefined || own === null ? '' : `${own.providerId}/${own.modelId}`;
    return (
      <>
        <option value="">{effectiveModelId === '' ? t('models.defaultOption') : t('models.defaultOptionWith', { model: effectiveModelId })}</option>
        {allModels.map((entry) => (
          <option
            key={`${entry.provider.providerId}/${entry.model.id}`}
            value={`${entry.provider.providerId}/${entry.model.id}`}
          >
            {entry.provider.providerId}/{entry.model.id}
          </option>
        ))}
        {/* A saved model the provider no longer offers must stay visible, or the row would look like
            it inherited the default while a run would still try the missing model. */}
        {own !== undefined && own !== null && !offered.has(`${own.providerId}\u0000${own.modelId}`) && (
          <option value={ownKey}>{t('models.modelGone', { model: own.modelId })}</option>
        )}
      </>
    );
  };

  /**
   * The level control for one row, in three honest shapes:
   * - the row owns its model and Pi offers choices → a select of exactly those choices;
   * - the row owns a model that declares no reasoning → the model simply has no levels to pick;
   * - the row inherits its model → the level that will really run, not a choice the row does not hold.
   */
  const levelCell = (
    key: string,
    layer: { roleId?: RoleId; projectId?: string },
    own: Assignment | null | undefined,
    effective: ConfigView['effective'],
    testId: string,
  ): ReactNode => {
    if (own === undefined || own === null) {
      const known = allModels.some(
        (entry) =>
          entry.provider.providerId === effective.providerId && entry.model.id === effective.modelId,
      );
      return (
        <span className="t12 f2" title={t('models.inheritedTitle')} data-testid={`${testId}-inherited`}>
          {known ? levelLabel(effective.thinkingLevel, t) : '—'}
        </span>
      );
    }
    const entry = allModels.find(
      (candidate) => candidate.provider.providerId === own.providerId && candidate.model.id === own.modelId,
    );
    if (entry === undefined) {
      return <span className="t12 c-dec">{t('models.modelGoneShort')}</span>;
    }
    const levels = entry.model.thinkingLevels ?? ['off'];
    const stored = own.thinkingLevel ?? '';
    if (levels.every((level) => level === 'off')) {
      return (
        <span className="row t12 f2" style={{ gap: 4 }} title={t('models.noReasoningTitle')} data-testid={`${testId}-unsupported`}>
          {t('models.noReasoning')}
          <button
            type="button"
            className="stg-link"
            onClick={() => onNavigate(`/v6/settings/providers${projectQuery}`)}
          >
            {t('models.declareInProviders', { providers: t('settings.tab.providers') })}
          </button>
        </span>
      );
    }
    return (
      <select
        className="inp stg-level stg-mono"
        aria-label={t('models.levelAria')}
        title={t('models.levelTitle')}
        value={stored}
        onChange={(event) => void assignLevel(key, layer, own, event.target.value)}
        disabled={loading || saving !== null}
        data-testid={testId}
      >
        <option value="">{t('models.levelUnset')}</option>
        {stored !== '' && stored !== 'off' && !levels.includes(stored) && (
          <option value={stored}>{levelLabel(stored, t)}</option>
        )}
        {stored === 'off' && <option value="off">{levelLabel('off', t)}</option>}
        {levels
          .filter((level) => level !== 'off')
          .map((level) => (
            <option key={level} value={level}>
              {levelLabel(level, t)}
            </option>
          ))}
      </select>
    );
  };

  const roleConfig = (role: RoleId): ConfigView | undefined =>
    configs.find((config) => config.roleId === role);

  const projectRow = (): ReactNode => {
    const config = roleConfig('chief');
    const own = config?.overrides.project;
    const effective = config?.effective ?? {
      providerId: '',
      modelId: '',
      thinkingLevel: '',
      source: '',
    };
    return (
      <tr>
        <td className="td b5" style={{ width: 160 }}>{t('models.projectDefault')}</td>
        <td className="td">
          <select
            className="inp stg-model-select stg-mono"
            aria-label={t('models.projectDefault')}
            value={own === null || own === undefined ? '' : `${own.providerId}/${own.modelId}`}
            onChange={(event) => void assign('project', { projectId }, event.target.value, own)}
            disabled={loading || saving !== null || allModels.length === 0}
            data-testid="model-project"
          >
            {optionsFor(own, '')}
          </select>
        </td>
        <td className="td" style={{ width: 190 }}>
          {own === null || own === undefined ? (
            <span className="t12 f2">—</span>
          ) : (
            levelCell('project', { projectId }, own, effective, 'level-project')
          )}
        </td>
        <td className="td" style={{ width: 150 }}>
          {own === null || own === undefined ? (
            <span className="tag">{t('models.levelUnset')}</span>
          ) : (
            <span className="tag new" title={t('models.projectDefault')}>{t('models.projectOverride')}</span>
          )}
        </td>
      </tr>
    );
  };

  return (
    <section className="col stg-pane models" data-testid="models">
      <div className="col" style={{ gap: 4 }}>
        <span className="t20 b6">{t('models.title')}</span>
        <span className="t13 f2">
          {t('models.intro')}
        </span>
      </div>

      <div className="col card stg-cmp" data-testid="compaction-settings">
        <div className="row">
          <span className="b6 sp">{t('models.compaction')}</span>
          {saving === 'compaction' && <span className="t12 f3">{t('common.saving')}</span>}
          <span className="tag">{t('models.global')}</span>
        </div>
        {compaction.error !== null ? (
          <div className="stg-error">
            <span className="sp">{compaction.error}</span>
            <button type="button" className="stg-link" onClick={() => void compaction.reload()}>
              {t('common.retry')}
            </button>
          </div>
        ) : currentCompaction === null ? (
          <span className="t12 f3">{compaction.loading ? t('models.compactionLoading') : t('models.compactionUnknown')}</span>
        ) : (
          <>
            <div className="row t13 stg-cmp-row">
              <label className="row stg-check">
                <input
                  type="checkbox"
                  checked={currentCompaction.auto}
                  disabled={saving !== null || compaction.loading}
                  onChange={(event) =>
                    void saveCompaction({
                      auto: event.target.checked,
                      thresholdPercent: currentCompaction.thresholdPercent,
                    })
                  }
                  data-testid="compaction-auto"
                />
                {t('models.compactionAuto')}
              </label>
              <span className="row" style={{ gap: 8 }}>
                {t('models.compactionThreshold')}
                <select
                  className="inp stg-threshold stg-mono"
                  value={currentCompaction.thresholdPercent}
                  disabled={saving !== null || compaction.loading}
                  onChange={(event) =>
                    void saveCompaction({
                      auto: currentCompaction.auto,
                      thresholdPercent: Number(event.target.value),
                    })
                  }
                  data-testid="compaction-threshold"
                >
                  {!THRESHOLD_OPTIONS.includes(currentCompaction.thresholdPercent) && (
                    <option value={currentCompaction.thresholdPercent}>
                      {currentCompaction.thresholdPercent}%
                    </option>
                  )}
                  {THRESHOLD_OPTIONS.map((value) => (
                    <option key={value} value={value}>
                      {value}%
                    </option>
                  ))}
                </select>
              </span>
            </div>
            <span className="t12 f2">
              {t('models.compactionHint')}
            </span>
          </>
        )}
        {compactionError !== null && <div className="stg-error">{compactionError}</div>}
      </div>

      <div className="row stg-scope-row">
        <span className="stg-seg" role="group" aria-label={t('models.scopeAria')}>
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed={scope === 'global'}
            onClick={() => setScope('global')}
            disabled={saving !== null}
            data-testid="scope-global"
          >
            {t('models.global')}
          </button>
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed={scope === 'project'}
            onClick={() => setScope('project')}
            disabled={projectId === '' || saving !== null}
            data-testid="scope-project"
          >
            {t('models.scopeProject')}
          </button>
        </span>
        <span className="sp" />
        {saving !== null && <span className="t12 f3">{t('common.saving')}</span>}
        <span className="t12 f3">{t('models.scopeProjectLabel', { name: projectName })}</span>
      </div>

      {error !== null && (
        <div className="stg-error" data-testid="models-failed">
          <span className="sp">{error}</span>
          <button type="button" className="stg-link" onClick={() => void reload()}>
            {t('common.retry')}
          </button>
        </div>
      )}
      {modelsError !== null && (
        <div className="stg-error" data-testid="models-save-failed">
          <span className="sp">{modelsError}</span>
          <button type="button" className="stg-link" onClick={() => setModelsError(null)}>
            {t('common.close')}
          </button>
        </div>
      )}
      {error === null && allModels.length === 0 && !loading && (
        <div className="row t12 f2">
          {t('models.noModels', { providers: t('settings.tab.providers') })}
          <button
            type="button"
            className="stg-link"
            onClick={() => onNavigate(`/v6/settings/providers${projectQuery}`)}
          >
            {t('models.goProviders', { providers: t('settings.tab.providers') })}
          </button>
        </div>
      )}

      {error === null && (
        <div className="card stg-table-card">
          <div className="stg-table-wrap">
            <table className="stg-table" data-testid="models-table">
              <thead>
                <tr>
                  <th className="th">{t('models.colRole')}</th>
                  <th className="th">{t('models.colModel')}</th>
                  <th className="th">{t('models.colLevel')}</th>
                  <th className="th">{t('models.colSource')}</th>
                </tr>
              </thead>
              <tbody>
                {scope === 'project' && projectRow()}
                {ROLES.map((role) => {
                  const config = roleConfig(role);
                  const own = scope === 'global' ? config?.overrides.role : config?.overrides.projectRole;
                  const layer: { roleId?: RoleId; projectId?: string } =
                    scope === 'global' ? { roleId: role } : { roleId: role, projectId };
                  const effective = config?.effective ?? {
                    providerId: '',
                    modelId: '',
                    thinkingLevel: '',
                    source: '',
                  };
                  const source = config?.effective.source ?? '';
                  return (
                    <tr key={`${scope}-${role}`}>
                      <td className="td b5" style={{ width: 160 }}>
                        {roleLabel(role, t)}
                      </td>
                      <td className="td">
                        <select
                          className="inp stg-model-select stg-mono"
                          aria-label={t('models.roleModelAria', { role: roleLabel(role, t) })}
                          value={own === null || own === undefined ? '' : `${own.providerId}/${own.modelId}`}
                          onChange={(event) =>
                            void assign(`${scope}-${role}`, layer, event.target.value, own)
                          }
                          disabled={loading || saving !== null || allModels.length === 0}
                          data-testid={scope === 'global' ? `model-${role}` : `model-project-${role}`}
                        >
                          {optionsFor(own, own === null || own === undefined ? effective.modelId : '')}
                        </select>
                      </td>
                      <td className="td" style={{ width: 190 }}>
                        {levelCell(
                          `${scope}-${role}`,
                          layer,
                          own,
                          effective,
                          scope === 'global' ? `level-${role}` : `level-project-${role}`,
                        )}
                      </td>
                      <td className="td" style={{ width: 150 }}>
                        {loading ? (
                          <span className="t12 f3">{t('common.reading')}</span>
                        ) : source === '' ? (
                          <span className="tag">{t('common.unknown')}</span>
                        ) : (
                          <span
                            className={
                              source === 'project-role' || source === 'project' ? 'tag new' : 'tag'
                            }
                            title={sourceTitle(source, t)}
                          >
                            {sourceLabel(source, t)}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="col t12 f2" style={{ gap: 4 }}>
        <span>{t('models.orderHint')}</span>
        <span>{t('models.inheritedHint')}</span>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Usage
 * ---------------------------------------------------------------------------------------------- */

function UsagePane({ rpc, projectId }: { rpc: RpcClient; projectId: string }): JSX.Element {
  const [scope, setScope] = useState<'project' | 'all'>(projectId === '' ? 'all' : 'project');
  const [report, setReport] = useState<UsageReport | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const { t } = useI18n();

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    setReport(null);
    setFailure(null);
    setLoading(true);
    const read = (): void => {
      if (inFlight) return;
      inFlight = true;
      void rpc
        .call<UsageReport>('usage.report', scope === 'project' && projectId !== '' ? { projectId } : {})
        .then((next) => {
          if (cancelled) return;
          setReport(next);
          setFailure(null);
          setLoading(false);
        })
        .catch((cause: unknown) => {
          if (cancelled) return;
          setReport(null);
          setFailure(providerErrorText(cause, t));
          setLoading(false);
        })
        .finally(() => {
          inFlight = false;
        });
    };
    read();
    // A delegated member can run for minutes and its ledger grows with every response. Reading once
    // would show a stale number that looks like "nothing is being counted", so reread while visible.
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') read();
    }, 10_000);
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') read();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [rpc, scope, projectId, attempt, t]);

  const totals = report?.totals ?? null;
  const reportedTokens = totals === null ? null : tokensOf(totals);
  const totalTokens = reportedTokens ?? 0;
  const share = (figures: UsageFigures): number | null =>
    totalTokens === 0 ? null : Math.min(1, (tokensOf(figures) ?? 0) / totalTokens);

  return (
    <section className="col stg-pane usage" data-testid="usage">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="col sp" style={{ gap: 4 }}>
          <span className="t20 b6">{t('usage.title')}</span>
          <span className="t13 f2">{t('usage.intro')}</span>
        </div>
        <span className="stg-seg" role="group" aria-label={t('usage.scopeAria')}>
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed={scope === 'project'}
            onClick={() => setScope('project')}
            disabled={projectId === ''}
            data-testid="usage-scope-project"
          >
            {t('usage.scopeProject')}
          </button>
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed={scope === 'all'}
            onClick={() => setScope('all')}
            data-testid="usage-scope-all"
          >
            {t('usage.scopeAll')}
          </button>
        </span>
      </div>

      {failure !== null && (
        <div className="stg-error" data-testid="usage-failed">
          <span className="sp">{failure}</span>
          <button type="button" className="stg-link" onClick={() => setAttempt((value) => value + 1)}>
            {t('common.retry')}
          </button>
        </div>
      )}

      {failure === null && loading && report === null && <span className="t12 f3">{t('usage.loading')}</span>}

      {failure === null && report !== null && totals !== null && totals.responses === 0 && (
        <div className="col card stg-empty" data-testid="usage-empty">
          <span className="b5">{t('usage.empty')}</span>
          <span className="t12 f2">{t('usage.emptyHint')}</span>
        </div>
      )}

      {failure === null && report !== null && totals !== null && totals.responses > 0 && (
        <>
          <div className="card stg-usage-sum" data-testid="usage-totals">
            <div className="row stg-figs">
              <Figure label={t('usage.responses')} value={compactCount(totals.responses)} />
              <Figure label={t('usage.tokens')} value={reportedTokens === null ? '—' : compactCount(reportedTokens)} />
              <Figure label={t('usage.costEstimate')} value={money(totals.costTotal)} />
            </div>
            <span className="t12 f2">
              {[
                t('usage.inputValue', { value: optionalCount(totals.inputTokens) }),
                t('usage.outputValue', { value: optionalCount(totals.outputTokens) }),
                t('usage.cacheReadValue', { value: optionalCount(totals.cacheReadTokens) }),
                t('usage.cacheWriteValue', { value: optionalCount(totals.cacheWriteTokens) }),
                t('usage.reasoningValue', { value: optionalCount(totals.reasoningTokens) }),
              ].join(' · ')}
            </span>
          </div>

          <div className="stg-usage-panels">
            <UsagePanel
              title={t('usage.byRole')}
              testId="usage-by-role"
              head={t('usage.headRole')}
              empty={t('usage.emptyByRole')}
              rows={report.byRole.map((row) => ({
                key: `role-${row.roleId}`,
                label: roleLabel(row.roleId, t),
                figures: row,
                share: share(row),
              }))}
            />
            <UsagePanel
              title={t('usage.byModel')}
              testId="usage-by-model"
              head={t('usage.headModel')}
              empty={t('usage.emptyByModel')}
              rows={report.byModel.map((row) => ({
                key: `model-${row.providerId}-${row.modelId}`,
                label: row.modelId,
                detail: row.providerId,
                figures: row,
                share: share(row),
              }))}
            />
          </div>
        </>
      )}

      <span className="t12 f3">
        {t('usage.footer')}
      </span>
    </section>
  );
}

function Figure({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="col stg-fig">
      <span className="stg-fig-v">{value}</span>
      <span className="t12 f2">{label}</span>
    </div>
  );
}

interface UsagePanelRow {
  readonly key: string;
  readonly label: string;
  readonly detail?: string;
  readonly figures: UsageFigures;
  readonly share: number | null;
}

function UsagePanel({
  title,
  testId,
  head,
  empty,
  rows,
}: {
  title: string;
  testId: string;
  head: string;
  empty: string;
  rows: readonly UsagePanelRow[];
}): JSX.Element {
  const { t } = useI18n();
  return (
    <section className="card stg-usage-panel">
      <div className="row stg-panel-head">
        <span className="b6 sp">{title}</span>
        <span className="t12 f2">{t('usage.count', { count: rows.length })}</span>
      </div>
      {rows.length === 0 ? (
        <span className="t12 f3 stg-panel-empty">{empty}</span>
      ) : (
        <div className="stg-table-wrap">
          <table className="stg-table stg-usage-table" data-testid={testId}>
            <thead>
              <tr>
                <th className="th">{head}</th>
                <th className="th">{t('usage.tokenShare')}</th>
                <th className="th stg-num">{t('usage.responses')}</th>
                <th className="th stg-num">{t('usage.inputLabel')}</th>
                <th className="th stg-num">{t('usage.outputLabel')}</th>
                <th className="th stg-num">{t('usage.cost')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <th scope="row" className="td stg-usage-name">
                    <span className="b5 ell" title={row.label}>{row.label}</span>
                    {row.detail !== undefined && <span className="t11 f3 stg-mono">{row.detail}</span>}
                  </th>
                  <td className="td">
                    <span
                      className="stg-bar"
                      title={row.share === null ? t('usage.shareNone') : t('usage.shareValue', { percent: Math.round(row.share * 100) })}
                    >
                      <span
                        className="stg-bar-fill"
                        style={{ width: `${String(Math.round((row.share ?? 0) * 100))}%` }}
                      />
                    </span>
                  </td>
                  <td className="td stg-num stg-mono">{compactCount(row.figures.responses)}</td>
                  <td className="td stg-num stg-mono">{optionalCount(row.figures.inputTokens)}</td>
                  <td className="td stg-num stg-mono">{optionalCount(row.figures.outputTokens)}</td>
                  <td className="td stg-num stg-mono" title={t('usage.costTitle')}>
                    {money(row.figures.costTotal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Appearance
 * ---------------------------------------------------------------------------------------------- */

function AppearancePane({
  theme,
  setTheme,
}: {
  theme: ThemeSetting;
  setTheme: (value: ThemeSetting) => void;
}): JSX.Element {
  const { t, locale, setLocale } = useI18n();
  return (
    <section className="col stg-pane narrow" data-testid="appearance">
      <div className="col" style={{ gap: 4 }}>
        <span className="t20 b6">{t('settings.appearance')}</span>
        <span className="t13 f2">{t('settings.appearanceHint')}</span>
      </div>
      <div className="col card stg-appearance-card">
        <span className="b6">{t('settings.theme')}</span>
        <span className="stg-seg" role="group" aria-label={t('settings.theme')}>
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed={theme === 'dark'}
            onClick={() => setTheme('dark')}
            data-testid="theme-dark"
          >
            {t('settings.themeDark')}
          </button>
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed={theme === 'light'}
            onClick={() => setTheme('light')}
            data-testid="theme-light"
          >
            {t('settings.themeLight')}
          </button>
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed={theme === 'system'}
            onClick={() => setTheme('system')}
            data-testid="theme-system"
          >
            {t('settings.themeSystem')}
          </button>
        </span>
      </div>
      <div className="col card stg-appearance-card">
        <span className="b6">{t('settings.language')}</span>
        <span className="stg-seg" role="group" aria-label={t('settings.language')}>
          {LOCALES.map((entry) => (
            <button
              key={entry}
              type="button"
              className="stg-seg-btn"
              aria-pressed={locale === entry}
              onClick={() => setLocale(entry)}
              data-testid={`language-${entry === 'zh-CN' ? 'zh' : 'en'}`}
            >
              {LOCALE_LABELS[entry]}
            </button>
          ))}
        </span>
        <span className="t12 f2">{t('settings.languageHint')}</span>
      </div>
      <div className="col card stg-appearance-card">
        <span className="b6">{t('settings.density')}</span>
        <span className="stg-seg" role="group" aria-label={t('settings.density')}>
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed
            disabled
            data-testid="density-comfortable"
          >
            {t('settings.densityComfortable')}
          </button>
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed={false}
            disabled
            data-testid="density-compact"
          >
            {t('settings.densityCompact')}
          </button>
        </span>
        <span className="t12 f2">{t('settings.densityHint')}</span>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Small helpers
 * ---------------------------------------------------------------------------------------------- */

function baseName(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  const index = trimmed.lastIndexOf('/');
  return index >= 0 ? trimmed.slice(index + 1) : trimmed;
}

function levelLabel(level: string, t: Translate): string {
  if (level === '') return '—';
  const key = LEVEL_KEYS[level];
  return key === undefined ? level : t(key);
}

function sourceLabel(source: string, t: Translate): string {
  const key = SOURCE_KEYS[source];
  return key === undefined ? source : t(key);
}

function sourceTitle(source: string, t: Translate): string {
  const key = SOURCE_TITLE_KEYS[source];
  return key === undefined ? source : t(key);
}

/** Provider ids cannot contain `/`; the first slash therefore separates provider from model. */
function parseModelKey(value: string): { providerId: string; modelId: string } | null {
  const separator = value.indexOf('/');
  if (separator <= 0 || separator === value.length - 1) return null;
  return { providerId: value.slice(0, separator), modelId: value.slice(separator + 1) };
}

function tokensOf(figures: UsageFigures): number | null {
  if (figures.inputTokens === null && figures.outputTokens === null) return null;
  return (figures.inputTokens ?? 0) + (figures.outputTokens ?? 0);
}

const COUNT_FORMAT = new Intl.NumberFormat('en-US');

/** Counts are read at a glance: 1.2M and 480k, never 1200000. */
function compactCount(value: number): string {
  if (value >= 1_000_000_000) return `${Number((value / 1_000_000_000).toFixed(1))}B`;
  if (value >= 1_000_000) return `${Number((value / 1_000_000).toFixed(1))}M`;
  return COUNT_FORMAT.format(value);
}

/** A figure the provider may never have reported prints as a dash, not as a free request. */
function optionalCount(value: number | null): string {
  return value === null ? '—' : compactCount(value);
}

function money(value: number | null): string {
  if (value === null) return '—';
  return value > 0 && value < 0.01 ? `$${value.toFixed(4)}` : `$${value.toFixed(2)}`;
}


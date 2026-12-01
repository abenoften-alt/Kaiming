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

const TABS: ReadonlyArray<{ tab: SettingsTab; label: string }> = [
  { tab: 'providers', label: 'Providers' },
  { tab: 'models', label: '模型' },
  { tab: 'usage', label: '用量' },
  { tab: 'appearance', label: '外观' },
];

/** The server accepts any integer 50–95; the select offers the usual steps. */
const THRESHOLD_OPTIONS: readonly number[] = [50, 55, 60, 65, 70, 75, 80, 85, 90, 95];

const ROLES = ['chief', 'designer', 'developer', 'reviewer', 'tester', 'settler', 'investigator'] as const;
type RoleId = (typeof ROLES)[number];

const ROLE_LABELS: Record<string, string> = {
  chief: '主管',
  designer: '设计',
  developer: '开发',
  reviewer: '审核',
  tester: '测试',
  settler: '结算',
  investigator: '调查',
};

const LEVEL_LABELS: Record<string, string> = {
  off: '关闭',
  minimal: '最低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '很高',
  max: '最高',
};

const SOURCE_LABELS: Record<string, string> = {
  'project-role': '项目内角色',
  role: '角色覆盖',
  project: '本项目覆盖',
  server: '全局',
};

const SOURCE_TITLES: Record<string, string> = {
  'project-role': '项目内角色覆盖（最优先）',
  role: '角色覆盖（全局）',
  project: '本项目默认',
  server: '全局默认',
};

/**
 * Settings: one left menu and one pane, both owned by this page. The shell hides its project rail
 * for `/v6/settings/*`, so this page supplies the 264px rail from the prototype and fills the rest
 * of the height under the top bar.
 */
export function SettingsPage({ rpc, projectId, theme, setTheme, onNavigate }: SettingsPageProps): JSX.Element {
  const route = useRoute();
  const tab: SettingsTab = route.view === 'settings' ? route.tab : 'providers';
  const { projectName, runtime } = useSettingsChrome(rpc, projectId);
  const projectQuery = projectId === '' ? '' : `?project=${encodeURIComponent(projectId)}`;
  const label = projectName ?? '读取中…';
  const sandbox =
    runtime === undefined
      ? '读取中…'
      : runtime === null || runtime.sandbox === null
        ? '未知'
        : runtime.sandbox.mode;
  const quota =
    runtime === undefined
      ? '读取中…'
      : runtime === null || runtime.specialists.max <= 0
        ? '未配置'
        : String(runtime.specialists.max);

  return (
    <div className="sp stg-shell" data-testid="v6-settings">
      <nav className="rail stg-rail" aria-label="设置">
        <div className="col stg-rail-head">
          <span className="b6" style={{ fontSize: 15 }}>设置</span>
          <span className="t12 f2 ell" data-testid="settings-project" title={label}>
            当前项目：{label}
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
              {entry.label}
            </a>
          ))}
        </div>
        <span className="sp" />
        <div className="col stg-rail-note">
          <span className="b6" style={{ color: 'var(--fg)' }}>启动时的环境变量，界面只读</span>
          <span>沙箱模式：{sandbox}</span>
          <span className="stg-mono stg-env" title="控制 bash 是否在操作系统沙箱内执行：auto / strict / off">KAIMING_SANDBOX</span>
          <span>专业并发上限：{quota}</span>
          <span className="stg-mono stg-env" title="同时运行的专业会话上限；主管与调查恢复不占名额">KAIMING_MAX_CONCURRENT_SPECIALISTS</span>
          {runtime === null && <span className="c-dec">运行参数读取失败</span>}
          <span className="f3">沙箱限制命令执行边界；专业并发上限控制同时运行的专业会话数。修改后重启工作台生效；当前状态见顶栏。</span>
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
          <span className="sp">回到项目</span>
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
      setProjectName('未打开项目');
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
      setError(providerErrorText(cause));
    } finally {
      if (sequence.current === ticket) setLoading(false);
    }
  }, [rpc, projectId]);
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
          return { config: null, error: providerErrorText(cause) };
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
          ? failures[0] ?? '读取失败'
          : `部分角色读取失败：${failures[0] ?? '读取失败'}`,
    );
    setLoading(false);
  }, [rpc, projectId]);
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
      setError(providerErrorText(cause));
    } finally {
      if (sequence.current === ticket) setLoading(false);
    }
  }, [rpc]);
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
      setResult({ providerId: provider.providerId, ok: false, detail: providerErrorText(cause) });
    } finally {
      setTesting(null);
    }
  };

  return (
    <section className="col stg-pane" data-testid="providers">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="col sp" style={{ gap: 4 }}>
          <span className="t20 b6">Providers</span>
          <span className="t13 f2">可用的模型接入点。密钥只保存在服务端，界面中只显示是否已配置。</span>
        </div>
        <button
          type="button"
          className="btn pri"
          onClick={() => setEditing({ providerId: null, revision: null })}
          data-testid="add-provider"
        >
          ＋ 添加服务
        </button>
      </div>

      {error !== null && (
        <div className="stg-error" data-testid="providers-failed">
          <span className="sp">{error}</span>
          <button type="button" className="stg-link" onClick={() => void reload()}>
            重试
          </button>
        </div>
      )}

      {error === null && providers.length === 0 && (
        <div className="col card stg-empty">
          <span className="b5">{loading ? '正在读取接入点…' : '还没有配置模型接入点'}</span>
          {!loading && (
            <span className="t12 f2">
              填写名称、协议、地址和模型后保存；保存后角色才能使用这些模型。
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
                  已配置
                </span>
              ) : (
                <span className="st bad">
                  <StateGlyph kind="block" size={12} />
                  未配置
                </span>
              )}
              <span className="sp" />
              <button
                type="button"
                className="btn sm"
                onClick={() => setEditing({ providerId: provider.providerId, revision: provider.revision })}
                data-testid="provider-edit"
              >
                修改
              </button>
              <button
                type="button"
                className="btn sm"
                disabled={testing !== null}
                onClick={() => void test(provider)}
                data-testid="provider-test"
              >
                {testing === provider.providerId ? '试连中…' : '试连'}
              </button>
            </div>
            <div className="row t12 f2 stg-provider-meta">
              <span>{apiLabel(provider.api)}</span>
              <span className="stg-mono">{provider.baseUrl}</span>
              <span className="stg-mono">
                {provider.models.length === 0
                  ? '没有模型'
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
                    ? `${provider.name}：可达`
                    : `${provider.name}：${result.detail !== '' ? result.detail : '试连失败（服务端未返回原因）'}`}
                </span>
              </div>
            )}
          </div>
        ))}
      </div>

      <span className="t12 f3">
        填写名称、协议与地址后保存；保存后可随时试连。试连发的是一次真实请求。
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
            toast('已保存', 'success');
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
      toast('已保存', 'success');
    } catch (cause) {
      const message = providerErrorText(cause);
      setModelsError(
        isConflictError(cause) ? `${message}（该配置已在别处修改，已重新读取；请再试一次）` : message,
      );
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
      toast('已保存', 'success');
    } catch (cause) {
      const message = providerErrorText(cause);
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
        <option value="">{effectiveModelId === '' ? '默认' : `默认（${effectiveModelId}）`}</option>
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
          <option value={ownKey}>{own.modelId}（接入点已无此模型）</option>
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
        <span className="t12 f2" title="继承自更具体的层" data-testid={`${testId}-inherited`}>
          {known ? levelLabel(effective.thinkingLevel) : '—'}
        </span>
      );
    }
    const entry = allModels.find(
      (candidate) => candidate.provider.providerId === own.providerId && candidate.model.id === own.modelId,
    );
    if (entry === undefined) {
      return <span className="t12 c-dec">接入点已无此模型</span>;
    }
    const levels = entry.model.thinkingLevels ?? ['off'];
    const stored = own.thinkingLevel ?? '';
    if (levels.every((level) => level === 'off')) {
      return (
        <span className="row t12 f2" style={{ gap: 4 }} title="该模型未声明支持推理" data-testid={`${testId}-unsupported`}>
          不支持推理 ·
          <button
            type="button"
            className="stg-link"
            onClick={() => onNavigate(`/v6/settings/providers${projectQuery}`)}
          >
            去 Providers 声明
          </button>
        </span>
      );
    }
    return (
      <select
        className="inp stg-level stg-mono"
        aria-label="思考等级"
        title="思考等级只列出该模型真正接受的级别"
        value={stored}
        onChange={(event) => void assignLevel(key, layer, own, event.target.value)}
        disabled={loading || saving !== null}
        data-testid={testId}
      >
        <option value="">未设置</option>
        {stored !== '' && stored !== 'off' && !levels.includes(stored) && (
          <option value={stored}>{levelLabel(stored)}</option>
        )}
        {stored === 'off' && <option value="off">关闭</option>}
        {levels
          .filter((level) => level !== 'off')
          .map((level) => (
            <option key={level} value={level}>
              {levelLabel(level)}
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
        <td className="td b5" style={{ width: 160 }}>本项目默认</td>
        <td className="td">
          <select
            className="inp stg-model-select stg-mono"
            aria-label="本项目默认"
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
            <span className="tag">未设置</span>
          ) : (
            <span className="tag new" title="本项目默认">本项目覆盖</span>
          )}
        </td>
      </tr>
    );
  };

  return (
    <section className="col stg-pane models" data-testid="models">
      <div className="col" style={{ gap: 4 }}>
        <span className="t20 b6">模型</span>
        <span className="t13 f2">
          每个角色使用的模型。修改只影响之后开始的工作；审核、测试始终在独立会话中进行。
        </span>
      </div>

      <div className="col card stg-cmp" data-testid="compaction-settings">
        <div className="row">
          <span className="b6 sp">上下文压缩</span>
          {saving === 'compaction' && <span className="t12 f3">保存中…</span>}
          <span className="tag">全局</span>
        </div>
        {compaction.error !== null ? (
          <div className="stg-error">
            <span className="sp">{compaction.error}</span>
            <button type="button" className="stg-link" onClick={() => void compaction.reload()}>
              重试
            </button>
          </div>
        ) : currentCompaction === null ? (
          <span className="t12 f3">{compaction.loading ? '正在读取压缩策略…' : '压缩策略未知'}</span>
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
                下一条消息前压缩
              </label>
              <span className="row" style={{ gap: 8 }}>
                当窗口占用达到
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
              开启后，下一条消息执行前若占用达到阈值，先用 Pi 的原生压缩生成摘要再运行；关闭后，Pi
              仍会在窗口剩余不足 16k tokens 时兜底压缩。
            </span>
          </>
        )}
        {compactionError !== null && <div className="stg-error">{compactionError}</div>}
      </div>

      <div className="row stg-scope-row">
        <span className="stg-seg" role="group" aria-label="作用域">
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed={scope === 'global'}
            onClick={() => setScope('global')}
            disabled={saving !== null}
            data-testid="scope-global"
          >
            全局
          </button>
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed={scope === 'project'}
            onClick={() => setScope('project')}
            disabled={projectId === '' || saving !== null}
            data-testid="scope-project"
          >
            本项目
          </button>
        </span>
        <span className="sp" />
        {saving !== null && <span className="t12 f3">保存中…</span>}
        <span className="t12 f3">本项目 = {projectName}</span>
      </div>

      {error !== null && (
        <div className="stg-error" data-testid="models-failed">
          <span className="sp">{error}</span>
          <button type="button" className="stg-link" onClick={() => void reload()}>
            重试
          </button>
        </div>
      )}
      {modelsError !== null && (
        <div className="stg-error" data-testid="models-save-failed">
          <span className="sp">{modelsError}</span>
          <button type="button" className="stg-link" onClick={() => setModelsError(null)}>
            关闭
          </button>
        </div>
      )}
      {error === null && allModels.length === 0 && !loading && (
        <div className="row t12 f2">
          还没有可分配的模型。先到 Providers 添加服务与模型。
          <button
            type="button"
            className="stg-link"
            onClick={() => onNavigate(`/v6/settings/providers${projectQuery}`)}
          >
            去 Providers
          </button>
        </div>
      )}

      {error === null && (
        <div className="card stg-table-card">
          <div className="stg-table-wrap">
            <table className="stg-table" data-testid="models-table">
              <thead>
                <tr>
                  <th className="th">角色</th>
                  <th className="th">模型</th>
                  <th className="th">思考等级</th>
                  <th className="th">来源</th>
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
                        {ROLE_LABELS[role] ?? role}
                      </td>
                      <td className="td">
                        <select
                          className="inp stg-model-select stg-mono"
                          aria-label={`${ROLE_LABELS[role] ?? role}的模型`}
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
                          <span className="t12 f3">读取中…</span>
                        ) : source === '' ? (
                          <span className="tag">未知</span>
                        ) : (
                          <span
                            className={
                              source === 'project-role' || source === 'project' ? 'tag new' : 'tag'
                            }
                            title={SOURCE_TITLES[source] ?? source}
                          >
                            {SOURCE_LABELS[source] ?? source}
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
        <span>生效顺序：项目内角色 → 角色覆盖（全局）→ 本项目默认 → 全局默认。选“默认”即移除这一层、回到继承。</span>
        <span>灰色的模型和思考等级是继承来的，不是这一行保存的选择；思考等级只列出该模型真正接受的级别。</span>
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
          setFailure(providerErrorText(cause));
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
  }, [rpc, scope, projectId, attempt]);

  const totals = report?.totals ?? null;
  const reportedTokens = totals === null ? null : tokensOf(totals);
  const totalTokens = reportedTokens ?? 0;
  const share = (figures: UsageFigures): number | null =>
    totalTokens === 0 ? null : Math.min(1, (tokensOf(figures) ?? 0) / totalTokens);

  return (
    <section className="col stg-pane usage" data-testid="usage">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="col sp" style={{ gap: 4 }}>
          <span className="t20 b6">用量统计</span>
          <span className="t13 f2">服务方在响应里真实上报的用量；没上报的显示 —，不按 0 计。</span>
        </div>
        <span className="stg-seg" role="group" aria-label="用量作用域">
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed={scope === 'project'}
            onClick={() => setScope('project')}
            disabled={projectId === ''}
            data-testid="usage-scope-project"
          >
            本项目
          </button>
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed={scope === 'all'}
            onClick={() => setScope('all')}
            data-testid="usage-scope-all"
          >
            全部项目
          </button>
        </span>
      </div>

      {failure !== null && (
        <div className="stg-error" data-testid="usage-failed">
          <span className="sp">{failure}</span>
          <button type="button" className="stg-link" onClick={() => setAttempt((value) => value + 1)}>
            重试
          </button>
        </div>
      )}

      {failure === null && loading && report === null && <span className="t12 f3">正在读取用量…</span>}

      {failure === null && report !== null && totals !== null && totals.responses === 0 && (
        <div className="col card stg-empty" data-testid="usage-empty">
          <span className="b5">还没有用量记录</span>
          <span className="t12 f2">服务商上报一次响应后，这里才会出现数字。</span>
        </div>
      )}

      {failure === null && report !== null && totals !== null && totals.responses > 0 && (
        <>
          <div className="card stg-usage-sum" data-testid="usage-totals">
            <div className="row stg-figs">
              <Figure label="请求数" value={compactCount(totals.responses)} />
              <Figure label="Tokens" value={reportedTokens === null ? '—' : compactCount(reportedTokens)} />
              <Figure label="成本 · 按目录价估算" value={money(totals.costTotal)} />
            </div>
            <span className="t12 f2">
              {[
                `输入 ${optionalCount(totals.inputTokens)}`,
                `输出 ${optionalCount(totals.outputTokens)}`,
                `缓存读取 ${optionalCount(totals.cacheReadTokens)}`,
                `缓存写入 ${optionalCount(totals.cacheWriteTokens)}`,
                `其中推理 ${optionalCount(totals.reasoningTokens)}`,
              ].join(' · ')}
            </span>
          </div>

          <div className="stg-usage-panels">
            <UsagePanel
              title="按角色"
              testId="usage-by-role"
              head="角色"
              empty="这个作用域还没有按角色的记录。"
              rows={report.byRole.map((row) => ({
                key: `role-${row.roleId}`,
                label: ROLE_LABELS[row.roleId] ?? row.roleId,
                figures: row,
                share: share(row),
              }))}
            />
            <UsagePanel
              title="按模型"
              testId="usage-by-model"
              head="模型"
              empty="这个作用域还没有按模型的记录。"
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
        成本按模型目录价格估算，网关的实际计费可能不同；从启用统计之时开始记录，不回填历史。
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
  return (
    <section className="card stg-usage-panel">
      <div className="row stg-panel-head">
        <span className="b6 sp">{title}</span>
        <span className="t12 f2">共 {rows.length} 项</span>
      </div>
      {rows.length === 0 ? (
        <span className="t12 f3 stg-panel-empty">{empty}</span>
      ) : (
        <div className="stg-table-wrap">
          <table className="stg-table stg-usage-table" data-testid={testId}>
            <thead>
              <tr>
                <th className="th">{head}</th>
                <th className="th">Token 占比</th>
                <th className="th stg-num">请求数</th>
                <th className="th stg-num">输入</th>
                <th className="th stg-num">输出</th>
                <th className="th stg-num">成本</th>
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
                      title={row.share === null ? 'Token 占比 —' : `Token 占比 ${Math.round(row.share * 100)}%`}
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
                  <td className="td stg-num stg-mono" title="按模型目录价格估算">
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
  return (
    <section className="col stg-pane narrow" data-testid="appearance">
      <div className="col" style={{ gap: 4 }}>
        <span className="t20 b6">外观</span>
        <span className="t13 f2">主题只保存在这台浏览器；界面语言与密度由当前构建固定。</span>
      </div>
      <div className="col card stg-appearance-card">
        <span className="b6">主题</span>
        <span className="stg-seg" role="group" aria-label="主题">
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed={theme === 'dark'}
            onClick={() => setTheme('dark')}
            data-testid="theme-dark"
          >
            深色
          </button>
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed={theme === 'light'}
            onClick={() => setTheme('light')}
            data-testid="theme-light"
          >
            浅色
          </button>
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed={theme === 'system'}
            onClick={() => setTheme('system')}
            data-testid="theme-system"
          >
            跟随系统
          </button>
        </span>
      </div>
      <div className="col card stg-appearance-card">
        <span className="b6">语言</span>
        <span className="stg-seg" role="group" aria-label="语言">
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed
            disabled
            data-testid="language-zh"
          >
            中文
          </button>
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed={false}
            disabled
            data-testid="language-en"
          >
            English
          </button>
        </span>
        <span className="t12 f2">v6 当前只有中文界面；语言随构建固定，不提供页面内切换。</span>
      </div>
      <div className="col card stg-appearance-card">
        <span className="b6">密度</span>
        <span className="stg-seg" role="group" aria-label="密度">
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed
            disabled
            data-testid="density-comfortable"
          >
            舒适
          </button>
          <button
            type="button"
            className="stg-seg-btn"
            aria-pressed={false}
            disabled
            data-testid="density-compact"
          >
            紧凑
          </button>
        </span>
        <span className="t12 f2">v6 当前只有舒适密度；紧凑尚未提供。</span>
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

function levelLabel(level: string): string {
  if (level === '') return '—';
  return LEVEL_LABELS[level] ?? level;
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


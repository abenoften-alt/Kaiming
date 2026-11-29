import type { JSX } from 'react';
import { Api, methods, RpcError } from '../api';
import { useCallback, useEffect, useState } from 'react';
import { ErrorNote, Icon, StateGlyph, tokenLabel } from '../ui';
import type { ConfigGet, ConfigProvider, ConfigProviderModel, ProjectRow, RuntimeStatus } from '../types';

/* Design pages 13–17. Sections share one rail; the URL keeps the active section. */

const SETTING_SECTIONS = [
  { id: 'providers', label: 'Providers' },
  { id: 'models', label: '模型' },
  { id: 'usage', label: '用量' },
  { id: 'appearance', label: '外观' },
] as const;

type SectionId = (typeof SETTING_SECTIONS)[number]['id'];

const ROLES = ['chief', 'designer', 'developer', 'reviewer', 'tester', 'settler', 'investigator'] as const;
type RoleId = (typeof ROLES)[number];

const ROLE_NAMES: Record<string, string> = {
  chief: '主管',
  designer: '设计',
  developer: '开发',
  reviewer: '审核',
  tester: '测试',
  settler: '结算',
  investigator: '调查',
};

const API_LABELS: Record<string, string> = {
  'openai-completions': 'OpenAI chat/completions',
  'openai-responses': 'OpenAI responses',
  'anthropic-messages': 'Anthropic messages',
};

const LEVEL_NAMES: Record<string, string> = { off: '关闭', low: '低', medium: '中', high: '高' };

const THRESHOLDS = [50, 55, 60, 65, 70, 75, 80, 85, 90, 95];

interface ConfigLayer {
  providerId: string;
  modelId: string;
  thinkingLevel: string;
  revision: number;
}

interface CatalogEntry {
  providerId: string;
  modelId: string;
  name: string | null;
  reasoning: boolean;
  thinkingLevels: string[];
  contextWindow: number | null;
  maxTokens: number | null;
}

interface TestResult {
  ok: boolean;
  detail: string;
}

interface UsageFigures {
  responses: number;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  reasoningTokens: number | null;
  costTotal: number | null;
}

interface UsageReportView {
  scope: 'project' | 'all';
  totals: UsageFigures;
  byRole: Array<UsageFigures & { roleId: string }>;
  byModel: Array<UsageFigures & { providerId: string; modelId: string }>;
}

function describeError(error: unknown): string {
  if (error instanceof RpcError) return error.message;
  if (error instanceof Error) return error.message;
  return String(error);
}

function pathLabel(path: string): string {
  const parts = path.split('/').filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

function asLayer(value: unknown): ConfigLayer | null {
  if (typeof value !== 'object' || value === null) return null;
  const row = value as Record<string, unknown>;
  if (typeof row['providerId'] !== 'string' || typeof row['modelId'] !== 'string' || typeof row['revision'] !== 'number') {
    return null;
  }
  return {
    providerId: row['providerId'],
    modelId: row['modelId'],
    thinkingLevel: typeof row['thinkingLevel'] === 'string' ? row['thinkingLevel'] : '',
    revision: row['revision'],
  };
}

function levelLabel(level: string | null | undefined): string {
  if (level === null || level === undefined || level === '') return '默认';
  return LEVEL_NAMES[level] ?? level;
}

function fmtLimit(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  if (value >= 1000) return `${Math.round(value / 1000)}k`;
  return String(value);
}

function costLabel(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `$${value.toFixed(2)}`;
}

function usageTotal(figures: UsageFigures): number | null {
  const parts = [figures.inputTokens, figures.outputTokens, figures.cacheReadTokens, figures.cacheWriteTokens];
  if (parts.every((part) => part === null)) return null;
  return parts.reduce<number>((sum, part) => sum + (part ?? 0), 0);
}

/** Client-side route change: the shell listens to popstate and re-parses the URL. */
function nav(path: string): void {
  window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function SettingsPage({ api, project, section }: { api: Api; project: ProjectRow; section: string }): JSX.Element {
  const known = SETTING_SECTIONS.some((entry) => entry.id === section);
  const active: SectionId = known ? (section as SectionId) : 'providers';
  const [runtime, setRuntime] = useState<RuntimeStatus | null>(null);

  useEffect(() => {
    let alive = true;
    methods
      .runtimeStatus(api)
      .then((status) => {
        if (alive) setRuntime(status);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [api, project.projectId]);

  return (
    <div className="settings-shell" data-testid="v6-settings-page">
      <nav className="settings-rail" aria-label="设置">
        <div className="col" style={{ padding: '4px 10px 12px', gap: 2 }}>
          <span className="b6" style={{ fontSize: 15 }}>设置</span>
          <span className="t12 f2 ell">当前项目:{pathLabel(project.realPath)}</span>
        </div>
        {SETTING_SECTIONS.map((entry) => {
          const itemHref = `/v6/settings/${entry.id}?project=${encodeURIComponent(project.projectId)}`;
          return (
            <a
              key={entry.id}
              className={entry.id === active ? 'ri on' : 'ri'}
              href={itemHref}
              onClick={(event) => {
                event.preventDefault();
                nav(itemHref);
              }}
            >
              {entry.label}
            </a>
          );
        })}
        <div className="sp" />
        <div className="col t12 f2" style={{ gap: 4, padding: 10, borderTop: '1px solid var(--ln)' }}>
          <span className="b6" style={{ color: 'var(--fg)' }}>启动时设定,界面只读</span>
          <span>沙箱:{runtime?.sandbox ? runtime.sandbox.mode : '关闭'}</span>
          <span className="t11 f3 ell" style={{ fontFamily: 'var(--mono)' }}>KAIMING_SANDBOX</span>
          <span>专业名额:{runtime ? runtime.specialists.max : '—'}</span>
          <span className="t11 f3 ell" style={{ fontFamily: 'var(--mono)' }}>KAIMING_MAX_CONCURRENT_SPECIALISTS</span>
          <span className="f3">修改后重启工作台生效;当前状态见顶栏。</span>
        </div>
        <a
          className="ri f2"
          href={`/v6?project=${encodeURIComponent(project.projectId)}`}
          onClick={(event) => {
            event.preventDefault();
            nav(`/v6?project=${encodeURIComponent(project.projectId)}`);
          }}
        >
          <Icon name="back" />
          回到项目
        </a>
      </nav>
      <div className="settings-main" key={active}>
        {active === 'providers' && <ProvidersSection api={api} />}
        {active === 'models' && (
          <ModelsSection api={api} project={project} onGoProviders={() => nav(`/v6/settings/providers?project=${encodeURIComponent(project.projectId)}`)} />
        )}
        {active === 'usage' && <UsageSection api={api} project={project} />}
        {active === 'appearance' && <AppearanceSection />}
      </div>
    </div>
  );
}
/* --------------------------------------------------------------- providers */

function ProvidersSection({ api }: { api: Api }): JSX.Element {
  const [providers, setProviders] = useState<ConfigProvider[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editor, setEditor] = useState<ConfigProvider | null | undefined>(undefined);
  const [tests, setTests] = useState<Record<string, TestResult>>({});
  const [testing, setTesting] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<void> => {
    const config = await methods.configGet(api, { roleId: 'chief' });
    setProviders(config.providers);
  }, [api]);

  useEffect(() => {
    let alive = true;
    reload()
      .catch((loadError: unknown) => {
        if (alive) setError(describeError(loadError));
      });
    return () => {
      alive = false;
    };
  }, [reload]);

  const testProvider = async (provider: ConfigProvider): Promise<void> => {
    const modelId = provider.models[0]?.id ?? '';
    if (modelId === '') {
      setTests((prev) => ({ ...prev, [provider.providerId]: { ok: false, detail: '该服务还没有已保存的模型' } }));
      return;
    }
    setTesting(provider.providerId);
    try {
      const result = (await methods.configTest(api, { providerId: provider.providerId, modelId })) as {
        available: boolean;
        detail: string;
      };
      setTests((prev) => ({ ...prev, [provider.providerId]: { ok: result.available, detail: result.detail } }));
    } catch (testError) {
      setTests((prev) => ({ ...prev, [provider.providerId]: { ok: false, detail: describeError(testError) } }));
    } finally {
      setTesting(null);
    }
  };

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="col sp" style={{ gap: 4 }}>
          <span className="t20 b6">Providers</span>
          <span className="t13 f2">可用的模型接入点。密钥只保存在服务端,界面中只显示是否已配置。</span>
        </div>
        <button className="btn pri" onClick={() => setEditor(null)}>＋ 添加服务</button>
      </div>
      {error !== null && <ErrorNote>{error}</ErrorNote>}
      {providers === null ? (
        <div className="loading">读取中…</div>
      ) : providers.length === 0 ? (
        <div className="col card" style={{ padding: 16, gap: 6, maxWidth: 980 }}>
          <div className="b6">还没有 Provider</div>
          <div className="t13 f2">添加一个模型服务后,会话里的消息才会被执行。</div>
        </div>
      ) : (
        <div className="col" style={{ gap: 10, maxWidth: 980 }}>
          {providers.map((provider) => {
            const test = tests[provider.providerId];
            return (
              <div className="col card" style={{ padding: '14px 16px', gap: 6 }} key={provider.providerId}>
                <div className="row" style={{ gap: 10 }}>
                  <span className="b6">{provider.name}</span>
                  <span className="t12 f2" style={{ fontFamily: 'var(--mono)' }}>{provider.providerId}</span>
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
                  <button className="btn sm" onClick={() => setEditor(provider)}>修改</button>
                  <button
                    className="btn sm"
                    disabled={testing === provider.providerId}
                    onClick={() => void testProvider(provider)}
                  >
                    {testing === provider.providerId ? '试连中…' : '试连'}
                  </button>
                </div>
                <div className="row t12 f2" style={{ gap: 14, flexWrap: 'wrap' }}>
                  <span>{API_LABELS[provider.api] ?? provider.api}</span>
                  <span className="t12 f2" style={{ fontFamily: 'var(--mono)' }}>{provider.baseUrl}</span>
                  {provider.models.length > 0 && (
                    <span className="t12 f2" style={{ fontFamily: 'var(--mono)' }}>
                      {provider.models.map((model) => model.id).join(' · ')}
                    </span>
                  )}
                </div>
                {test !== undefined && (
                  <div className={`row t12 ${test.ok ? 'c-ok' : 'c-bad'}`} style={{ gap: 6 }}>
                    <StateGlyph kind={test.ok ? 'done' : 'block'} size={12} />
                    {provider.name}:{test.ok ? '可达' : test.detail}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <span className="t12 f3">填写名称、协议与地址后保存;保存后可随时试连。试连发的是一次真实请求。</span>
      {editor !== undefined && (
        <ProviderEditorModal
          api={api}
          provider={editor}
          onClose={() => setEditor(undefined)}
          onSaved={() => {
            setEditor(undefined);
            void reload().catch((saveError: unknown) => setError(describeError(saveError)));
          }}
        />
      )}
    </div>
  );
}

interface ProviderDraftModel {
  id: string;
  catalog: string;
  reasoning: boolean;
}

interface ProviderDraft {
  providerId: string;
  name: string;
  baseUrl: string;
  api: string;
  apiKey: string;
  models: ProviderDraftModel[];
}

function draftFrom(provider: ConfigProvider | null): ProviderDraft {
  if (provider === null) {
    return { providerId: '', name: '', baseUrl: '', api: 'openai-completions', apiKey: '', models: [{ id: '', catalog: '', reasoning: false }] };
  }
  return {
    providerId: provider.providerId,
    name: provider.name,
    baseUrl: provider.baseUrl,
    api: provider.api,
    apiKey: '',
    models: provider.models.map((model) => ({ id: model.id, catalog: model.upstream ?? '', reasoning: model.reasoning === true })),
  };
}

function ProviderEditorModal({
  api,
  provider,
  onClose,
  onSaved,
}: {
  api: Api;
  provider: ConfigProvider | null;
  onClose: () => void;
  onSaved: () => void;
}): JSX.Element {
  const [draft, setDraft] = useState<ProviderDraft>(() => draftFrom(provider));
  const [catalog, setCatalog] = useState<CatalogEntry[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    methods
      .configCatalog(api)
      .then((result) => {
        if (!alive) return;
        const entries: CatalogEntry[] = [];
        for (const group of result.providers) {
          for (const model of group.models) {
            entries.push({
              providerId: group.providerId,
              modelId: model.modelId,
              name: model.name,
              reasoning: model.reasoning,
              thinkingLevels: model.thinkingLevels,
              contextWindow: model.contextWindow,
              maxTokens: model.maxTokens,
            });
          }
        }
        setCatalog(entries);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [api]);

  const patch = (changes: Partial<ProviderDraft>): void => setDraft((prev) => ({ ...prev, ...changes }));
  const patchModel = (index: number, changes: Partial<ProviderDraftModel>): void =>
    setDraft((prev) => ({
      ...prev,
      models: prev.models.map((model, position) => (position === index ? { ...model, ...changes } : model)),
    }));

  const usableModels = draft.models.filter((model) => model.id.trim() !== '' || model.catalog !== '');

  const payloadModels = (): unknown[] =>
    usableModels.map((model) => {
      const id = model.id.trim();
      const catalogKey = model.catalog.trim();
      if (catalogKey !== '' && id === '') return { catalog: catalogKey };
      if (catalogKey !== '') return { id, baseModel: catalogKey };
      return { id, reasoning: model.reasoning };
    });

  const save = async (): Promise<void> => {
    const providerId = draft.providerId.trim();
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(providerId)) {
      setError('provider 标识只能包含字母、数字、点、下划线和连字符,最长 64 字符。');
      return;
    }
    if (draft.baseUrl.trim() === '') {
      setError('地址不能为空。');
      return;
    }
    if (usableModels.length === 0) {
      setError('至少要保存一个模型。');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await methods.configSave(api, {
        expectedRevision: provider === null ? null : provider.revision,
        value: {
          kind: 'provider',
          providerId,
          name: draft.name.trim() === '' ? providerId : draft.name.trim(),
          baseUrl: draft.baseUrl.trim(),
          api: draft.api,
          models: payloadModels(),
          ...(draft.apiKey.trim() === '' ? {} : { apiKey: draft.apiKey.trim() }),
        },
      });
      onSaved();
    } catch (saveError) {
      setError(describeError(saveError));
    } finally {
      setSaving(false);
    }
  };

  const runTest = async (): Promise<void> => {
    const first = usableModels[0];
    const modelId = first === undefined ? '' : first.id.trim() !== '' ? first.id.trim() : first.catalog.trim().slice(first.catalog.trim().indexOf('/') + 1);
    if (draft.providerId.trim() === '' || modelId === '') {
      setTest({ ok: false, detail: '试连需要 provider 标识和至少一个模型。' });
      return;
    }
    setTesting(true);
    setTest(null);
    try {
      const result = (await methods.configTest(api, { providerId: draft.providerId.trim(), modelId })) as {
        available: boolean;
        detail: string;
      };
      setTest({ ok: result.available, detail: result.detail });
    } catch (testError) {
      setTest({ ok: false, detail: describeError(testError) });
    } finally {
      setTesting(false);
    }
  };

  const catalogFacts = (catalogKey: string): CatalogEntry | undefined =>
    catalog?.find((entry) => `${entry.providerId}/${entry.modelId}` === catalogKey);

  return (
    <div className="overlay">
      <div className="modal col" role="dialog" aria-modal="true" aria-label={provider === null ? '添加 Provider' : '修改 Provider'}>
        <div className="row" style={{ padding: '16px 22px', borderBottom: '1px solid var(--ln)' }}>
          <span className="b6 t16 sp">
            {provider === null ? '添加 Provider' : '修改 Provider'} ·{' '}
            <span className="t12" style={{ fontFamily: 'var(--mono)' }}>{draft.providerId || '新服务'}</span>
          </span>
          <button className="btn gh ic sm" aria-label="关闭" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        <div className="col" style={{ padding: '16px 22px', gap: 12 }}>
          <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
            <div className="col sp" style={{ gap: 4, minWidth: 200 }}>
              <label className="t12 f2" htmlFor="provider-name">名称</label>
              <input
                id="provider-name"
                className="fld"
                value={draft.name}
                onChange={(event) => patch({ name: event.target.value })}
                placeholder="工作台里显示的名字"
              />
            </div>
            <div className="col sp" style={{ gap: 4, minWidth: 200 }}>
              <label className="t12 f2" htmlFor="provider-id">provider 标识</label>
              <input
                id="provider-id"
                className="fld"
                style={{ background: provider === null ? 'var(--sf)' : 'var(--bg)' }}
                value={draft.providerId}
                readOnly={provider !== null}
                onChange={(event) => patch({ providerId: event.target.value })}
                placeholder="例如 mygw"
              />
              <span className="t11 f3">技术身份,创建后不再改变</span>
            </div>
          </div>
          <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
            <div className="col" style={{ gap: 4, width: 300 }}>
              <label className="t12 f2" htmlFor="provider-api">协议 · 必选</label>
              <select
                id="provider-api"
                className="fld"
                style={{ width: 300 }}
                value={draft.api}
                onChange={(event) => patch({ api: event.target.value })}
              >
                {Object.entries(API_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
              <span className="t11 f3">按端点实际支持的协议选择;不根据地址推断</span>
            </div>
            <div className="col sp" style={{ gap: 4, minWidth: 240 }}>
              <label className="t12 f2" htmlFor="provider-url">地址</label>
              <input
                id="provider-url"
                className="fld"
                style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
                value={draft.baseUrl}
                onChange={(event) => patch({ baseUrl: event.target.value })}
                placeholder="https://gateway.example.com/v1"
              />
            </div>
          </div>
          <div className="col sp" style={{ gap: 4 }}>
            <label className="t12 f2" htmlFor="provider-key">密钥</label>
            <input
              id="provider-key"
              className="fld"
              type="password"
              style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
              value={draft.apiKey}
              onChange={(event) => patch({ apiKey: event.target.value })}
              placeholder={provider !== null && provider.credentialConfigured ? '已配置 · 留空表示不变' : '只保存在服务端,不会再次显示'}
            />
            <span className="t11 f3">保存在服务端,不会再次显示</span>
          </div>
          <div className="col" style={{ gap: 0 }}>
            <div className="row">
              <span className="t12 f2 b6 sp">模型 · {usableModels.length}</span>
              <span className="t11 f3">端点 id 留空即用目录模型原名;能力事实随目录项一起写入</span>
            </div>
            {draft.models.map((model, index) => {
              const facts = model.catalog === '' ? undefined : catalogFacts(model.catalog.trim());
              return (
                <div className="col" style={{ gap: 4, padding: '10px 0', borderBottom: '1px solid var(--ln)' }} key={index}>
                  <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                    <input
                      className="fld"
                      style={{ width: 240, fontFamily: 'var(--mono)', fontSize: 12 }}
                      value={model.id}
                      onChange={(event) => patchModel(index, { id: event.target.value })}
                      placeholder="端点 id(留空用目录名)"
                      aria-label={`模型 ${index + 1} 端点 id`}
                    />
                    <select
                      className="fld"
                      style={{ width: 360, fontFamily: 'var(--mono)', fontSize: 12 }}
                      value={model.catalog}
                      onChange={(event) => patchModel(index, { catalog: event.target.value })}
                      aria-label={`模型 ${index + 1} 目录来源`}
                    >
                      <option value="">(不在模型目录里)</option>
                      {(catalog ?? []).map((entry) => (
                        <option key={`${entry.providerId}/${entry.modelId}`} value={`${entry.providerId}/${entry.modelId}`}>
                          {entry.providerId}/{entry.modelId}
                          {entry.name !== null && entry.name !== entry.modelId ? ` · ${entry.name}` : ''}
                        </option>
                      ))}
                    </select>
                    <button
                      className="btn gh sm"
                      onClick={() => setDraft((prev) => ({ ...prev, models: prev.models.filter((_, position) => position !== index) }))}
                    >
                      移除
                    </button>
                  </div>
                  {model.catalog === '' ? (
                    <div className="row t12" style={{ gap: 10 }}>
                      <label className="row" style={{ gap: 6 }}>
                        <input
                          type="checkbox"
                          checked={model.reasoning}
                          onChange={(event) => patchModel(index, { reasoning: event.target.checked })}
                        />
                        <span className="f2">声明支持推理</span>
                      </label>
                      <span className="c-dec" style={{ fontFamily: 'var(--mono)', fontSize: 12 }}>
                        不在模型目录里:没有推理与窗口事实
                      </span>
                    </div>
                  ) : (
                    <span className="t12 f2" style={{ fontFamily: 'var(--mono)', fontSize: 12 }}>
                      {facts === undefined
                        ? '读取目录中…'
                        : `${facts.providerId} · ${facts.thinkingLevels.map(levelLabel).join(' / ')} · 上下文 ${fmtLimit(facts.contextWindow)} · 输出 ${fmtLimit(facts.maxTokens)}`}
                    </span>
                  )}
                </div>
              );
            })}
            <button
              className="btn gh sm"
              style={{ alignSelf: 'flex-start', marginTop: 8 }}
              onClick={() => setDraft((prev) => ({ ...prev, models: [...prev.models, { id: '', catalog: '', reasoning: false }] }))}
            >
              ＋ 添加模型
            </button>
          </div>
          {error !== null && <ErrorNote>{error}</ErrorNote>}
        </div>
        <div className="row" style={{ padding: '14px 22px', borderTop: '1px solid var(--ln)', gap: 10 }}>
          <button className="btn" disabled={testing} onClick={() => void runTest()}>
            {testing ? '试连中…' : '试连'}
          </button>
          {test !== null && (
            <span className={`row t13 ${test.ok ? 'c-ok' : 'c-bad'}`} style={{ gap: 6 }}>
              <StateGlyph kind={test.ok ? 'done' : 'block'} size={13} />
              {test.ok ? `${draft.providerId}:可达` : `${draft.providerId}:${test.detail}`}
            </span>
          )}
          {provider === null && test === null && <span className="t12 f3">试连测试的是已保存的配置;新服务请先保存。</span>}
          <span className="sp" />
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn pri" disabled={saving} onClick={() => void save()}>
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ models */

interface ModelOption {
  key: string;
  providerId: string;
  modelId: string;
}

function ModelsSection({
  api,
  project,
  onGoProviders,
}: {
  api: Api;
  project: ProjectRow;
  onGoProviders: () => void;
}): JSX.Element {
  const [scope, setScope] = useState<'project' | 'global'>('project');
  const [configs, setConfigs] = useState<ConfigGet[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [compaction, setCompaction] = useState<{ auto: boolean; thresholdPercent: number; revision: number } | null>(null);

  const load = useCallback(async (): Promise<void> => {
    const projectId = scope === 'project' ? project.projectId : undefined;
    const readConfigs = await Promise.all(
      ROLES.map((role) =>
        methods.configGet(api, projectId === undefined ? { roleId: role } : { roleId: role, projectId }),
      ),
    );
    setConfigs(readConfigs);
    try {
      const read = await methods.compactionGet(api);
      setCompaction(read.config);
    } catch {
      setCompaction(null);
    }
  }, [api, project.projectId, scope]);

  useEffect(() => {
    setConfigs(null);
    load().catch((loadError: unknown) => setError(describeError(loadError)));
  }, [load]);

  const reload = useCallback((): Promise<void> => load().catch((loadError: unknown) => {
    setError(describeError(loadError));
  }), [load]);

  const providers: ConfigProvider[] = configs?.[0]?.providers ?? [];
  const models: ModelOption[] = providers.flatMap((provider) =>
    provider.models.map((model) => ({ key: `${provider.providerId}/${model.id}`, providerId: provider.providerId, modelId: model.id })),
  );

  const levelsOf = (providerId: string, modelId: string): string[] =>
    providers
      .find((provider) => provider.providerId === providerId)
      ?.models.find((model) => model.id === modelId)?.thinkingLevels ?? [];

  const commit = async (key: string, run: () => Promise<unknown>): Promise<void> => {
    setSaving(key);
    setError(null);
    try {
      await run();
      await reload();
    } catch (commitError) {
      setError(describeError(commitError));
    } finally {
      setSaving(null);
    }
  };

  const assign = async (
    key: string,
    layer: { roleId?: string; projectId?: string },
    own: ConfigLayer | null,
    selectValue: string,
  ): Promise<void> => {
    if (selectValue === '') {
      await commit(key, () => methods.configClear(api, layer));
      return;
    }
    const slash = selectValue.indexOf('/');
    const providerId = slash === -1 ? '' : selectValue.slice(0, slash);
    const modelId = slash === -1 ? '' : selectValue.slice(slash + 1);
    const offered = models.some((model) => model.key === selectValue);
    if (!offered) return;
    // A level belongs to a model: keep it only when the new model still accepts it.
    const kept = (own?.thinkingLevel ?? '') !== '' && levelsOf(providerId, modelId).includes(own?.thinkingLevel ?? '')
      ? (own?.thinkingLevel ?? '')
      : '';
    await commit(
      key,
      () =>
        methods.configSave(api, {
          ...layer,
          expectedRevision: own?.revision ?? null,
          value: { kind: 'model', providerId, modelId, thinkingLevel: kept },
        }),
    );
  };

  const assignLevel = async (
    key: string,
    layer: { roleId?: string; projectId?: string },
    own: ConfigLayer,
    thinkingLevel: string,
  ): Promise<void> => {
    await commit(
      key,
      () =>
        methods.configSave(api, {
          ...layer,
          expectedRevision: own.revision,
          value: { kind: 'model', providerId: own.providerId, modelId: own.modelId, thinkingLevel },
        }),
    );
  };

  const saveCompaction = async (next: { auto: boolean; thresholdPercent: number }): Promise<void> => {
    if (compaction === null) return;
    await commit('compaction', async () => {
      const saved = await methods.compactionSave(api, { ...next, expectedRevision: compaction.revision });
      setCompaction(saved.config);
    });
  };

  const sourceTag = (source: unknown, hasOwn: boolean): JSX.Element => {
    const value = typeof source === 'string' ? source : '';
    const label = hasOwn
      ? scope === 'project'
        ? '项目内角色'
        : '角色覆盖'
      : value === 'project'
        ? '本项目覆盖'
        : value === 'role'
          ? '角色覆盖'
          : '全局默认';
    const highlighted = hasOwn || value === (scope === 'project' ? 'project' : 'role');
    return <span className={highlighted ? 'tag new' : 'tag'}>{label}</span>;
  };

  const modelCell = (rowKey: string, layer: { roleId?: string; projectId?: string }, own: ConfigLayer | null, inheritedModelId: string): JSX.Element => {
    const stored = own === null ? '' : `${own.providerId}/${own.modelId}`;
    return (
      <select
        className="fld"
        style={{ width: 240, fontFamily: 'var(--mono)', fontSize: 12, maxWidth: '100%' }}
        value={stored}
        aria-label="模型"
        disabled={saving !== null || models.length === 0}
        onChange={(event) => void assign(rowKey, layer, own, event.target.value)}
      >
        <option value="">{stored === '' && inheritedModelId !== '' ? `默认(${inheritedModelId})` : '默认'}</option>
        {models.map((model) => (
          <option key={model.key} value={model.key}>{model.key}</option>
        ))}
        {stored !== '' && !models.some((model) => model.key === stored) && (
          <option value={stored}>{own?.modelId ?? ''}(已保存,但服务不再提供)</option>
        )}
      </select>
    );
  };

  const levelCell = (rowKey: string, layer: { roleId?: string; projectId?: string }, own: ConfigLayer | null, config: ConfigGet): JSX.Element => {
    if (own === null) {
      const effective = config.effective;
      const known = models.some((model) => model.key === `${effective.providerId}/${effective.modelId}`);
      return (
        <span className="t12 f2" title="继承自更具体的层">
          {known ? levelLabel(effective.thinkingLevel) : '—'}
        </span>
      );
    }
    const levels = levelsOf(own.providerId, own.modelId);
    if (levels.length <= 1) {
      return (
        <span className="t12 f3" title="该模型未声明支持推理">
          不支持推理 ·{' '}
          <a style={{ textDecoration: 'underline' }} href="#providers" onClick={(event) => { event.preventDefault(); onGoProviders(); }}>
            去 Providers 声明
          </a>
        </span>
      );
    }
    const stored = own.thinkingLevel;
    return (
      <select
        className="fld"
        style={{ width: 150, maxWidth: '100%' }}
        value={stored}
        aria-label="思考等级"
        disabled={saving !== null}
        onChange={(event) => void assignLevel(rowKey, layer, own, event.target.value)}
      >
        <option value="">默认</option>
        {stored !== '' && !levels.includes(stored) && <option value={stored}>{levelLabel(stored)}</option>}
        {levels.filter((level) => level !== 'off').map((level) => (
          <option key={level} value={level}>{levelLabel(level)}</option>
        ))}
      </select>
    );
  };

  const roleConfig = (role: RoleId): ConfigGet | undefined => configs?.find((config) => config.roleId === role);

  const rows: JSX.Element[] = [];
  const chief = roleConfig('chief');
  if (scope === 'project' && chief !== undefined) {
    const own = asLayer(chief.overrides.project);
    const layer = { projectId: project.projectId };
    rows.push(
      <tr key="project-default">
        <td className="td b5" style={{ width: 160 }}>本项目默认</td>
        <td className="td">{modelCell('project-default', layer, own, '')}</td>
        <td className="td" style={{ width: 190 }}>
          {own === null ? (
            <span className="t12 f2">继承各角色的默认</span>
          ) : (
            levelCell('project-default', layer, own, chief)
          )}
        </td>
        <td className="td" style={{ width: 150 }}>
          {own === null ? <span className="tag">未设置</span> : <span className="tag new">本项目覆盖</span>}
        </td>
      </tr>,
    );
  }
  for (const role of ROLES) {
    const config = roleConfig(role);
    if (config === undefined) continue;
    const own = asLayer(scope === 'project' ? config.overrides.projectRole : config.overrides.role);
    const layer = scope === 'project' ? { projectId: project.projectId, roleId: role } : { roleId: role };
    const rowKey = `${scope}-${role}`;
    rows.push(
      <tr key={rowKey}>
        <td className="td b5" style={{ width: 160 }}>{ROLE_NAMES[role] ?? role}</td>
        <td className="td">{modelCell(rowKey, layer, own, config.effective.modelId)}</td>
        <td className="td" style={{ width: 190 }}>{levelCell(rowKey, layer, own, config)}</td>
        <td className="td" style={{ width: 150 }}>{sourceTag(config.effective.source, own !== null)}</td>
      </tr>,
    );
  }

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="col sp" style={{ gap: 4 }}>
          <span className="t20 b6">模型</span>
          <span className="t13 f2">每个角色使用的模型。修改只影响之后开始的工作;审核、测试始终在独立会话中进行。</span>
        </div>
      </div>
      <div className="col card" style={{ padding: '14px 16px', gap: 8 }}>
        <div className="row">
          <span className="b6 sp">上下文压缩</span>
          <span className="tag">全局</span>
        </div>
        {compaction === null ? (
          <span className="t12 f3">压缩设置不可用。</span>
        ) : (
          <>
            <div className="row t13" style={{ gap: 16, flexWrap: 'wrap' }}>
              <label className="row" style={{ gap: 8 }}>
                <input
                  type="checkbox"
                  checked={compaction.auto}
                  disabled={saving !== null}
                  onChange={(event) => void saveCompaction({ auto: event.target.checked, thresholdPercent: compaction.thresholdPercent })}
                />
                下一条消息前压缩
              </label>
              <span className="row" style={{ gap: 8 }}>
                当窗口占用达到
                <select
                  className="fld"
                  style={{ width: 90 }}
                  value={compaction.thresholdPercent}
                  disabled={saving !== null}
                  aria-label="压缩阈值"
                  onChange={(event) => void saveCompaction({ auto: compaction.auto, thresholdPercent: Number(event.target.value) })}
                >
                  {THRESHOLDS.map((value) => (
                    <option key={value} value={value}>{value}%</option>
                  ))}
                </select>
              </span>
            </div>
            <span className="t12 f2">
              开启后,下一条消息执行前若占用达到阈值,先用原生压缩生成摘要再运行;关闭后,仍会在窗口剩余不足时兜底压缩。
            </span>
          </>
        )}
      </div>
      <div className="row">
        <span className="scope-switch">
          <button aria-pressed={scope === 'global'} onClick={() => setScope('global')}>全局</button>
          <button aria-pressed={scope === 'project'} onClick={() => setScope('project')}>本项目</button>
        </span>
        <span className="sp" />
        <span className="t12 f3">本项目 = {pathLabel(project.realPath)}</span>
      </div>
      {error !== null && <ErrorNote>{error}</ErrorNote>}
      {configs === null ? (
        <div className="loading">读取中…</div>
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <table>
            <thead>
              <tr>
                <th className="th">角色</th>
                <th className="th">模型</th>
                <th className="th">思考等级</th>
                <th className="th">来源</th>
              </tr>
            </thead>
            <tbody>{rows}</tbody>
          </table>
        </div>
      )}
      <div className="col t12 f2" style={{ gap: 4 }}>
        <span>生效顺序:项目内角色 → 角色覆盖(全局) → 本项目默认 → 全局默认。选“默认”即移除这一层、回到继承。</span>
        <span>灰色的模型和思考等级是继承来的,不是这一行保存的选择;思考等级只列出该模型真正接受的级别。</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- usage */

function UsageSection({ api, project }: { api: Api; project: ProjectRow }): JSX.Element {
  const [scope, setScope] = useState<'project' | 'all'>('project');
  const [report, setReport] = useState<UsageReportView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setReport(null);
    methods
      .usageReport(api, scope === 'project' ? project.projectId : undefined)
      .then((result) => {
        if (alive) setReport(result as UsageReportView);
      })
      .catch((loadError: unknown) => {
        if (alive) setError(describeError(loadError));
      });
    return () => {
      alive = false;
    };
  }, [api, project.projectId, scope]);

  const totals = report?.totals;

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="col sp" style={{ gap: 4 }}>
          <span className="t20 b6">用量统计</span>
          <span className="t13 f2">服务方在响应里真实上报的用量;没上报的显示 —,不按 0 计。</span>
        </div>
        <span className="scope-switch">
          <button aria-pressed={scope === 'project'} onClick={() => setScope('project')}>本项目</button>
          <button aria-pressed={scope === 'all'} onClick={() => setScope('all')}>全部项目</button>
        </span>
      </div>
      {error !== null && <ErrorNote>{error}</ErrorNote>}
      <div className="col card" style={{ padding: '16px 18px', gap: 8 }}>
        <div className="row" style={{ gap: 48, flexWrap: 'wrap' }}>
          <div className="col">
            <span style={{ fontSize: 28, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
              {totals === undefined ? '—' : totals.responses.toLocaleString('zh-CN')}
            </span>
            <span className="t12 f2">请求数</span>
          </div>
          <div className="col">
            <span style={{ fontSize: 28, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
              {totals === undefined ? '—' : tokenLabel(usageTotal(totals))}
            </span>
            <span className="t12 f2">Tokens</span>
          </div>
          <div className="col">
            <span style={{ fontSize: 28, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
              {totals === undefined ? '—' : costLabel(totals.costTotal)}
            </span>
            <span className="t12 f2">成本 · 按目录价估算</span>
          </div>
        </div>
        {totals !== undefined && (
          <span className="t12 f2">
            输入 {tokenLabel(totals.inputTokens)} · 输出 {tokenLabel(totals.outputTokens)} · 缓存读取{' '}
            {tokenLabel(totals.cacheReadTokens)} · 缓存写入 {tokenLabel(totals.cacheWriteTokens)} · 其中推理{' '}
            {tokenLabel(totals.reasoningTokens)}
          </span>
        )}
      </div>
      <div className="row" style={{ gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <UsageTable
          className="sp"
          title="按角色"
          rows={(report?.byRole ?? []).map((row) => ({
            label: ROLE_NAMES[row.roleId] ?? row.roleId,
            figures: row,
          }))}
        />
        <UsageTable
          className="sp"
          title="按模型"
          rows={(report?.byModel ?? []).map((row) => ({
            label: `${row.providerId}/${row.modelId}`,
            figures: row,
          }))}
        />
      </div>
      <span className="t12 f3">成本按模型目录价格估算,网关的实际计费可能不同;从启用统计之时开始记录,不回填历史。</span>
    </div>
  );
}

function UsageTable({
  title,
  rows,
  className = '',
}: {
  title: string;
  rows: Array<{ label: string; figures: UsageFigures }>;
  className?: string;
}): JSX.Element {
  const sums = rows.map((row) => usageTotal(row.figures) ?? 0);
  const max = Math.max(1, ...sums);
  return (
    <div className={className} style={{ minWidth: 320 }}>
      <div className="col card" style={{ overflow: 'hidden' }}>
        <div className="row" style={{ padding: '10px 14px', background: 'var(--in)', borderBottom: '1px solid var(--ln)' }}>
          <span className="b6 sp">{title}</span>
          <span className="t12 f2">共 {rows.length} 项</span>
        </div>
        {rows.length === 0 ? (
          <div className="t13 f3" style={{ padding: '14px 16px' }}>暂无记录</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th className="th">{title === '按角色' ? '角色' : '模型'}</th>
                <th className="th">Token 占比</th>
                <th className="th" style={{ textAlign: 'right' }}>请求数</th>
                <th className="th" style={{ textAlign: 'right' }}>输入</th>
                <th className="th" style={{ textAlign: 'right' }}>输出</th>
                <th className="th" style={{ textAlign: 'right' }}>成本</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={row.label}>
                  <td className="td b5" style={{ width: '30%' }}>{row.label}</td>
                  <td className="td">
                    <span style={{ display: 'block', height: 6, borderRadius: 3, background: 'var(--in)' }}>
                      <span
                        style={{
                          display: 'block',
                          height: 6,
                          borderRadius: 3,
                          width: `${Math.max(2, Math.round(((sums[index] ?? 0) / max) * 100))}%`,
                          background: 'var(--f2)',
                        }}
                      />
                    </span>
                  </td>
                  <td className="td" style={{ fontFamily: 'var(--mono)', fontSize: 12, textAlign: 'right' }}>
                    {row.figures.responses.toLocaleString('zh-CN')}
                  </td>
                  <td className="td" style={{ fontFamily: 'var(--mono)', fontSize: 12, textAlign: 'right' }}>
                    {tokenLabel(row.figures.inputTokens)}
                  </td>
                  <td className="td" style={{ fontFamily: 'var(--mono)', fontSize: 12, textAlign: 'right' }}>
                    {tokenLabel(row.figures.outputTokens)}
                  </td>
                  <td className="td" style={{ fontFamily: 'var(--mono)', fontSize: 12, textAlign: 'right' }}>
                    {costLabel(row.figures.costTotal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- appearance */

type ThemePref = 'dark' | 'light' | 'system';
type DensityPref = 'comfortable' | 'compact';

const DARK_VARS: Record<string, string> = {
  '--bg': '#0E1013',
  '--sf': '#14171B',
  '--in': '#1B1F24',
  '--ln': '#252A31',
  '--ln2': '#39404A',
  '--fg': '#E4E7EB',
  '--f2': '#A9B1BC',
  '--f3': '#8A93A1',
  '--ink': '#E4E7EB',
  '--inkfg': '#0E1013',
  '--sel': '#1F242B',
  '--run': '#74B3FF',
  '--runbg': '#132338',
  '--dec': '#F0B656',
  '--decbg': '#2E2413',
  '--ok': '#63CF8D',
  '--okbg': '#12281B',
  '--bad': '#FF8279',
  '--badbg': '#321715',
  '--unk': '#B9A0FF',
  '--unkbg': '#211A36',
};

function applyAppearance(theme: ThemePref, density: DensityPref): void {
  const root = document.querySelector('.v6');
  if (!(root instanceof HTMLElement)) return;
  const dark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  for (const [key, value] of Object.entries(DARK_VARS)) {
    if (dark) root.style.setProperty(key, value);
    else root.style.removeProperty(key);
  }
  root.style.fontSize = density === 'compact' ? '13px' : '';
}

function AppearanceSection(): JSX.Element {
  const [theme, setTheme] = useState<ThemePref>(() => {
    const stored = localStorage.getItem('v6.theme');
    return stored === 'dark' || stored === 'light' || stored === 'system' ? stored : 'light';
  });
  const [density, setDensity] = useState<DensityPref>(() => (localStorage.getItem('v6.density') === 'compact' ? 'compact' : 'comfortable'));
  const [language, setLanguage] = useState<string>(() => (localStorage.getItem('v6.lang') === 'en' ? 'en' : 'zh'));

  useEffect(() => {
    applyAppearance(theme, density);
    if (theme !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (): void => applyAppearance(theme, density);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [theme, density]);

  const store = (key: string, value: string): void => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Private mode may reject persistence; the switch still works for this visit.
    }
  };

  const pickTheme = (next: ThemePref): void => {
    setTheme(next);
    store('v6.theme', next);
  };
  const pickDensity = (next: DensityPref): void => {
    setDensity(next);
    store('v6.density', next);
  };
  const pickLanguage = (next: string): void => {
    setLanguage(next);
    store('v6.lang', next);
  };

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="col sp" style={{ gap: 4 }}>
          <span className="t20 b6">外观</span>
          <span className="t13 f2">主题、界面语言与密度。只保存在这台浏览器。</span>
        </div>
      </div>
      <div className="col" style={{ gap: 12, maxWidth: 640 }}>
        <div className="col card" style={{ padding: '16px 18px', gap: 10 }}>
          <span className="b6">主题</span>
          <span className="scope-switch">
            <button aria-pressed={theme === 'dark'} onClick={() => pickTheme('dark')}>深色</button>
            <button aria-pressed={theme === 'light'} onClick={() => pickTheme('light')}>浅色</button>
            <button aria-pressed={theme === 'system'} onClick={() => pickTheme('system')}>跟随系统</button>
          </span>
        </div>
        <div className="col card" style={{ padding: '16px 18px', gap: 10 }}>
          <span className="b6">语言</span>
          <span className="scope-switch">
            <button aria-pressed={language === 'zh'} onClick={() => pickLanguage('zh')}>中文</button>
            <button aria-pressed={language === 'en'} onClick={() => pickLanguage('en')}>English</button>
          </span>
          <span className="t12 f2">偏好保存在这台浏览器;当前版本的界面文案为中文。</span>
        </div>
        <div className="col card" style={{ padding: '16px 18px', gap: 10 }}>
          <span className="b6">密度</span>
          <span className="scope-switch">
            <button aria-pressed={density === 'comfortable'} onClick={() => pickDensity('comfortable')}>舒适</button>
            <button aria-pressed={density === 'compact'} onClick={() => pickDensity('compact')}>紧凑</button>
          </span>
          <span className="t12 f2">紧凑模式整体缩小一档间距</span>
        </div>
      </div>
    </div>
  );
}

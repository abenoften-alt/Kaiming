import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { Api, methods, RpcError } from '../api';
import { ErrorNote, StateGlyph } from '../ui';
import type { ConfigGet, ConfigProvider } from '../types';

/* Design page 18: two steps — add a model service, add a project directory. */

const API_LABELS: Record<string, string> = {
  'openai-completions': 'OpenAI chat/completions',
  'openai-responses': 'OpenAI responses',
  'anthropic-messages': 'Anthropic messages',
};

interface CatalogEntry {
  providerId: string;
  modelId: string;
  name: string | null;
  reasoning: boolean;
  contextWindow: number | null;
  maxTokens: number | null;
}

interface ProviderForm {
  name: string;
  providerId: string;
  api: string;
  baseUrl: string;
  apiKey: string;
  modelKey: string;
}

interface ProbeResult {
  ok: boolean;
  detail: string;
  seconds: string;
}

interface BrowseState {
  path: string;
  parent: string | null;
  directories: string[];
}

function describeError(error: unknown): string {
  if (error instanceof RpcError) return error.message;
  if (error instanceof Error) return error.message;
  return String(error);
}

function fmtLimit(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  if (value >= 1000) return `${Math.round(value / 1000)}k`;
  return String(value);
}


export function WelcomePage({
  api,
  onChanged,
  navigate,
  canCreateProject,
}: {
  api: Api;
  onChanged: () => void;
  navigate: (path: string) => void;
  canCreateProject?: boolean;
}): JSX.Element {
  const [info, setInfo] = useState<ConfigGet | null>(null);
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<ProviderForm>({
    name: '',
    providerId: '',
    api: 'openai-completions',
    baseUrl: '',
    apiKey: '',
    modelKey: '',
  });
  const [probe, setProbe] = useState<ProbeResult | null>(null);
  const [busy, setBusy] = useState<'test' | 'save' | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [path, setPath] = useState('');
  const [browse, setBrowse] = useState<BrowseState | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([methods.configGet(api, { roleId: 'chief' }), methods.configCatalog(api)])
      .then(([config, catalogResult]) => {
        if (!alive) return;
        setInfo(config);
        const entries: CatalogEntry[] = [];
        for (const group of catalogResult.providers) {
          for (const model of group.models) {
            entries.push({
              providerId: group.providerId,
              modelId: model.modelId,
              name: model.name,
              reasoning: model.reasoning,
              contextWindow: model.contextWindow,
              maxTokens: model.maxTokens,
            });
          }
        }
        setCatalog(entries);
      })
      .catch((error: unknown) => {
        if (alive) setLoadError(describeError(error));
      });
    return () => {
      alive = false;
    };
  }, [api]);

  const patchForm = (changes: Partial<ProviderForm>): void => setForm((prev) => ({ ...prev, ...changes }));

  const selected =
    form.modelKey === '' ? undefined : catalog.find((entry) => `${entry.providerId}/${entry.modelId}` === form.modelKey);
  const modelId = form.modelKey === '' ? '' : form.modelKey.slice(form.modelKey.indexOf('/') + 1);

  /** A provider id suggestion derived from the display name, editable afterwards. */
  const suggestProviderId = (name: string): string =>
    name
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64);

  const validateForm = (): string | null => {
    const providerId = form.providerId.trim();
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(providerId)) {
      return 'provider 标识只能包含字母、数字、点、下划线和连字符,最长 64 字符。';
    }
    if (form.baseUrl.trim() === '') return '地址不能为空。';
    if (form.modelKey === '') return '请从目录选择一个模型。';
    return null;
  };

  const saveProvider = async (): Promise<void> => {
    await methods.configSave(api, {
      expectedRevision: null,
      value: {
        kind: 'provider',
        providerId: form.providerId.trim(),
        name: form.name.trim() === '' ? form.providerId.trim() : form.name.trim(),
        baseUrl: form.baseUrl.trim(),
        api: form.api,
        models: [{ catalog: form.modelKey }],
        ...(form.apiKey.trim() === '' ? {} : { apiKey: form.apiKey.trim() }),
      },
    });
  };

  const runProbe = async (): Promise<void> => {
    setFormError(null);
    setProbe(null);
    const invalid = validateForm();
    if (invalid !== null) {
      setFormError(invalid);
      return;
    }
    setBusy('test');
    try {
      await saveProvider();
      const started = performance.now();
      const result = (await methods.configTest(api, {
        providerId: form.providerId.trim(),
        modelId,
      })) as { available: boolean; detail: string };
      setProbe({
        ok: result.available,
        detail: result.detail,
        seconds: `${((performance.now() - started) / 1000).toFixed(1)}s`,
      });
      setSavedNote(`已保存服务 ${form.providerId.trim()}。`);
    } catch (error) {
      setFormError(describeError(error));
    } finally {
      setBusy(null);
    }
  };

  const saveAsDefault = async (): Promise<void> => {
    setFormError(null);
    setProbe(null);
    setSavedNote(null);
    const invalid = validateForm();
    if (invalid !== null) {
      setFormError(invalid);
      return;
    }
    setBusy('save');
    try {
      await saveProvider();
      await methods.configSave(api, {
        roleId: 'chief',
        expectedRevision: null,
        value: { kind: 'model', providerId: form.providerId.trim(), modelId, thinkingLevel: '' },
      });
      setSavedNote(`已保存,主管默认模型设为 ${form.providerId.trim()}/${modelId}。用“试连”确认它真的可达。`);
      onChanged();
    } catch (error) {
      setFormError(describeError(error));
    } finally {
      setBusy(null);
    }
  };

  const openBrowser = async (target: string): Promise<void> => {
    setBrowsing(true);
    try {
      const listing = await methods.fsBrowse(api, target.trim() === '' ? undefined : target.trim());
      setBrowse({ path: listing.path, parent: listing.parent, directories: listing.directories });
    } catch (error) {
      setAddError(describeError(error));
      setBrowse(null);
    } finally {
      setBrowsing(false);
    }
  };

  const browseInto = (target: string): void => {
    setPath(target);
    void openBrowser(target);
  };

  const addProject = async (): Promise<void> => {
    if (path.trim() === '') {
      setAddError('请填写项目目录路径。');
      return;
    }
    setAdding(true);
    setAddError(null);
    try {
      const opened = await methods.projectOpen(api, path.trim());
      onChanged();
      navigate(`/v6?project=${opened.project.projectId}`);
    } catch (error) {
      setAddError(describeError(error));
    } finally {
      setAdding(false);
    }
  };

  const existing = info?.providers ?? [];

  const grouped = new Map<string, CatalogEntry[]>();
  for (const entry of catalog) {
    const list = grouped.get(entry.providerId) ?? [];
    list.push(entry);
    grouped.set(entry.providerId, list);
  }

  return (
    <main className="page" style={{ alignItems: 'center' }} data-testid="v6-welcome">
      <div className="col" style={{ width: 'min(760px, 100%)', gap: 26 }}>
        <div className="col" style={{ gap: 6 }}>
          <span className="t28 b6">两步开始</span>
          <span className="f2">没有模型也能先看项目、待办和报告,只是消息不会被执行。</span>
        </div>
        {loadError !== null && <ErrorNote>{loadError}</ErrorNote>}
        {canCreateProject === false && (
          <span className="t13 f2">已有项目在顶栏;本页用于继续添加模型服务或另一个项目目录。</span>
        )}

        <div className="row" style={{ alignItems: 'flex-start', gap: 14 }}>
          <span style={{ paddingTop: 3 }}>
            <StateGlyph kind="run" size={16} />
          </span>
          <div className="col sp" style={{ gap: 4 }}>
            <span className="b6 t16">1 · 添加一个模型服务</span>
            <span className="t13 f2">
              和 设置 › Providers 里的表单相同:选协议、填地址和密钥、从目录选模型,用一次真实请求确认能用。
            </span>
            {existing.length > 0 && (
              <span className="row t12" style={{ gap: 8, marginTop: 4 }}>
                <span className="st ok">
                  <StateGlyph kind="done" size={12} />
                  已有模型服务
                </span>
                <span className="t12 f2">{existing.map((provider: ConfigProvider) => provider.name).join(' · ')}</span>
              </span>
            )}
            <div className="col card" style={{ padding: 16, gap: 12, marginTop: 8 }} data-testid="provider-form">
              <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
                <div className="col sp" style={{ gap: 4, minWidth: 160 }}>
                  <label className="t12 f2" htmlFor="welcome-name">名称</label>
                  <input
                    id="welcome-name"
                    className="fld"
                    value={form.name}
                    onChange={(event) => patchForm({ name: event.target.value })}
                    onBlur={(event) => {
                      if (form.providerId.trim() === '') patchForm({ providerId: suggestProviderId(event.target.value) });
                    }}
                    placeholder="我的网关"
                  />
                </div>
                <div className="col sp" style={{ gap: 4, minWidth: 160 }}>
                  <label className="t12 f2" htmlFor="welcome-id">provider 标识</label>
                  <input
                    id="welcome-id"
                    className="fld"
                    style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
                    value={form.providerId}
                    onChange={(event) => patchForm({ providerId: event.target.value })}
                    placeholder="mygw"
                  />
                  <span className="t11 f3">技术身份,创建后不可改</span>
                </div>
                <div className="col sp" style={{ gap: 4, minWidth: 200 }}>
                  <label className="t12 f2" htmlFor="welcome-api">协议(必选)</label>
                  <select
                    id="welcome-api"
                    className="fld"
                    value={form.api}
                    onChange={(event) => patchForm({ api: event.target.value })}
                  >
                    {Object.entries(API_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="col" style={{ gap: 4 }}>
                <label className="t12 f2" htmlFor="welcome-url">地址</label>
                <input
                  id="welcome-url"
                  className="fld"
                  style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
                  value={form.baseUrl}
                  onChange={(event) => patchForm({ baseUrl: event.target.value })}
                  placeholder="https://gateway.example.com/v1"
                />
              </div>
              <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
                <div className="col sp" style={{ gap: 4, minWidth: 160 }}>
                  <label className="t12 f2" htmlFor="welcome-key">API key</label>
                  <input
                    id="welcome-key"
                    className="fld"
                    type="password"
                    style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
                    value={form.apiKey}
                    onChange={(event) => patchForm({ apiKey: event.target.value })}
                    placeholder="••••••••••••"
                  />
                  <span className="t11 f3">只保存在本机数据目录</span>
                </div>
                <div className="col sp" style={{ gap: 4, minWidth: 220 }}>
                  <label className="t12 f2" htmlFor="welcome-model">模型(来自目录)</label>
                  <select
                    id="welcome-model"
                    className="fld"
                    style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
                    value={form.modelKey}
                    onChange={(event) => patchForm({ modelKey: event.target.value })}
                  >
                    <option value="">从目录选择…</option>
                    {[...grouped].map(([providerId, entries]) => (
                      <optgroup key={providerId} label={providerId}>
                        {entries.map((entry) => (
                          <option key={`${entry.providerId}/${entry.modelId}`} value={`${entry.providerId}/${entry.modelId}`}>
                            {entry.modelId}
                            {entry.name !== null && entry.name !== entry.modelId ? ` · ${entry.name}` : ''}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  <span className="t11 f3">
                    {selected === undefined
                      ? '模型的能力事实随目录项一起写入'
                      : `${selected.providerId} · 上下文 ${fmtLimit(selected.contextWindow)} · 输出 ${fmtLimit(selected.maxTokens)} · ${selected.reasoning ? '支持推理' : '不支持推理'}`}
                  </span>
                </div>
              </div>
              <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                <button className="btn" disabled={busy !== null} onClick={() => void runProbe()}>
                  {busy === 'test' ? '测试中…' : '试连(先保存再测)'}
                </button>
                {probe !== null && (
                  <span className={`row t13 ${probe.ok ? 'c-ok' : 'c-bad'}`} style={{ gap: 6 }}>
                    <StateGlyph kind={probe.ok ? 'done' : 'block'} size={13} />
                    {probe.ok ? `真实请求成功 · ${probe.seconds}` : `失败:${probe.detail}`}
                  </span>
                )}
                <span className="sp" />
                <button className="btn pri" disabled={busy !== null} onClick={() => void saveAsDefault()}>
                  {busy === 'save' ? '保存中…' : '保存为默认模型'}
                </button>
              </div>
              {savedNote !== null && <span className="t13 c-ok">{savedNote}</span>}
              {formError !== null && <ErrorNote>{formError}</ErrorNote>}
            </div>
          </div>
        </div>

        <div className="row" style={{ alignItems: 'flex-start', gap: 14 }}>
          <span style={{ paddingTop: 3 }}>
            <StateGlyph kind="plan" size={16} />
          </span>
          <div className="col sp" style={{ gap: 4 }}>
            <span className="b6 t16">2 · 添加一个项目目录</span>
            <span className="t13 f2">空目录或已有代码的仓库都可以。</span>
            <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <input
                className="fld sp"
                style={{ fontFamily: 'var(--mono)', fontSize: 12, minWidth: 240 }}
                value={path}
                onChange={(event) => setPath(event.target.value)}
                placeholder="/Users/你/work/项目目录"
                aria-label="项目目录路径"
              />
              <button className="btn" disabled={browsing} onClick={() => void openBrowser(path)}>
                {browsing ? '读取中…' : '浏览…'}
              </button>
              <button className="btn pri" disabled={adding} onClick={() => void addProject()}>
                {adding ? '添加中…' : '添加项目'}
              </button>
            </div>
            {browse !== null && (
              <div className="col card" style={{ padding: 10, gap: 6, maxHeight: 220, overflow: 'auto' }}>
                <div className="row t12">
                  <span className="sp ell" style={{ fontFamily: 'var(--mono)', fontSize: 12 }}>{browse.path}</span>
                  {browse.parent !== null && (
                    <button className="btn sm" onClick={() => browseInto(browse.parent as string)}>上一级</button>
                  )}
                </div>
                {browse.directories.length === 0 ? (
                  <span className="t12 f3">这里没有子目录了。</span>
                ) : (
                  browse.directories.map((name) => (
                    <button
                      key={name}
                      className="ri"
                      style={{ height: 30, fontSize: 13 }}
                      onClick={() =>
                        browseInto(browse.path.endsWith('/') ? `${browse.path}${name}` : `${browse.path}/${name}`)}
                    >
                      {name}/
                    </button>
                  ))
                )}
              </div>
            )}
            {addError !== null && <ErrorNote>{addError}</ErrorNote>}
            <span className="t12 f3" style={{ marginTop: 4 }}>
              目录在运行 Server 的这台机器上;只记录路径,不复制项目,添加时不改任何文件。
            </span>
          </div>
        </div>
      </div>
    </main>
  );
}

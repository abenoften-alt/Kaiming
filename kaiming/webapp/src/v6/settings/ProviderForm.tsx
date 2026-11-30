import { useEffect, useId, useMemo, useRef, useState, type JSX } from 'react';
import { newRequestId, RpcError, type RpcClient } from '../data/rpc';
import { Icon } from '../design/Icon';

/**
 * The protocols this workbench offers, in the order they are shown. Values are Pi's own `api`
 * identifiers: the server refuses anything else, so a typo cannot become a provider that never
 * loads.
 */
export const APIS = ['openai-completions', 'openai-responses', 'anthropic-messages'] as const;
export type ProviderApi = (typeof APIS)[number];

const API_LABELS: Record<ProviderApi, string> = {
  'openai-completions': 'OpenAI chat/completions',
  'openai-responses': 'OpenAI responses',
  'anthropic-messages': 'Anthropic messages',
};

/** A protocol the editor can name; an older saved provider may have none. */
export function apiLabel(api: string | null | undefined): string {
  if (api === null || api === undefined || api === '') return '未设置';
  return API_LABELS[api as ProviderApi] ?? api;
}

export interface ProviderModel {
  readonly id: string;
  readonly name?: string;
  /** Declared by the user: Pi offers thinking levels other than `off` only for such a model. */
  readonly reasoning?: boolean;
  /**
   * The catalogue model this gateway alias really is. A gateway names models its own way, and the
   * facts below are copied from the real model instead of Pi's fallback.
   */
  readonly baseModel?: { readonly providerId: string; readonly modelId: string };
  /** `provider/model` of the catalogue model this entry is; the facts were copied from it. */
  readonly upstream?: string;
  readonly contextWindow?: number;
  readonly maxTokens?: number;
  /** What Pi would accept for this model; the page renders these, it never keeps its own list. */
  readonly thinkingLevels?: readonly string[];
}

/** One catalogue model the picker offers, described completely enough to be chosen in one click. */
export interface CatalogModel {
  readonly providerId: string;
  readonly id: string;
  readonly name: string;
  readonly api: string;
  readonly reasoning: boolean;
  readonly thinkingLevels: readonly string[];
  readonly contextWindow: number;
  readonly maxTokens: number;
}

export interface ProviderView {
  readonly providerId: string;
  /** Display label; the server falls back to providerId when nobody named it. */
  readonly name: string;
  readonly baseUrl: string;
  readonly api: string | null;
  readonly models: readonly ProviderModel[];
  readonly credentialConfigured: boolean;
  readonly revision: number;
}

/** Server errors already carry a user-facing message; keep it verbatim. */
export function providerErrorText(error: unknown): string {
  if (error instanceof RpcError) {
    return error.message !== '' ? error.message : `请求失败（${error.code}）`;
  }
  if (error instanceof Error) return error.message !== '' ? error.message : String(error);
  return String(error);
}

export function isConflictError(error: unknown): boolean {
  return error instanceof RpcError && (error.code === 'VERSION_CONFLICT' || error.code === 'REQUEST_CONFLICT');
}

interface ModelDraft {
  id: string;
  reasoning: boolean;
  baseModel: string;
  /**
   * True while the id came from the picker. Focusing the id hands it back to the operator, because a
   * gateway that names its own models is the one case the id is not the catalogue's.
   */
  picked: boolean;
}

interface Draft {
  providerId: string;
  name: string;
  baseUrl: string;
  api: string;
  models: readonly ModelDraft[];
  apiKey: string;
}

const BLANK_MODEL: ModelDraft = { id: '', reasoning: false, baseModel: '', picked: false };

function upstreamOf(model: ProviderModel): string {
  if (typeof model.upstream === 'string') return model.upstream;
  const base = model.baseModel;
  return base !== undefined ? `${base.providerId}/${base.modelId}` : '';
}

function draftFor(provider: ProviderView | undefined): Draft {
  if (provider === undefined) {
    return {
      providerId: '',
      name: '',
      baseUrl: '',
      api: 'openai-completions',
      models: [BLANK_MODEL],
      apiKey: '',
    };
  }
  return {
    providerId: provider.providerId,
    name: provider.name,
    baseUrl: provider.baseUrl,
    // A provider saved before protocols were selectable has none stored: leave the choice to the
    // user instead of writing the default they never saw.
    api: provider.api ?? '',
    models:
      provider.models.length === 0
        ? [BLANK_MODEL]
        : provider.models.map((model) => {
            const upstream = upstreamOf(model);
            return {
              id: model.id,
              reasoning: model.reasoning === true,
              baseModel: upstream,
              picked: upstream !== '' && upstream.endsWith(`/${model.id}`),
            };
          }),
    apiKey: '',
  };
}

function signatureOf(draft: Draft): string {
  return JSON.stringify({
    providerId: draft.providerId.trim(),
    name: draft.name.trim(),
    baseUrl: draft.baseUrl.trim(),
    api: draft.api,
    models: draft.models
      .filter((model) => model.id.trim() !== '')
      .map((model) => ({
        id: model.id.trim(),
        reasoning: model.reasoning,
        baseModel: model.baseModel.trim(),
      })),
  });
}

export const keyOf = (model: { providerId: string; id: string }): string => `${model.providerId}/${model.id}`;

/** How much context and output a catalogue model holds, in the units the prototype uses. */
function size(value: number): string {
  if (value >= 1_000_000) return `${Number((value / 1_000_000).toFixed(1))}M`;
  if (value >= 1_000) return `${Number((value / 1_000).toFixed(0))}k`;
  return String(value);
}

function factsLine(model: CatalogModel): string {
  return `${model.providerId} · ${model.thinkingLevels.join(' / ')} · 上下文 ${size(model.contextWindow)} · 输出 ${size(model.maxTokens)}`;
}

/**
 * The provider editor, as a dialog.
 *
 * It is a dialog because the list it edits can be long: an inline form would open past the fold on a
 * long provider list. It owns the declaration of one endpoint — where it is, which protocol it
 * speaks, which models it offers, and the key. Model facts come from the picker; nothing here asks
 * the user to restate what Pi's catalogue already knows.
 */
export function ProviderForm({
  rpc,
  projectId,
  editing,
  provider,
  catalog,
  catalogLoading,
  catalogFailed,
  onRetryCatalog,
  onSaved,
  onConflict,
  onClose,
}: {
  rpc: RpcClient;
  projectId: string;
  /** `providerId: null` creates one; otherwise this provider is edited against its revision. */
  editing: { readonly providerId: string | null; readonly revision: number | null };
  /** The stored provider being edited, or undefined when adding. */
  provider: ProviderView | undefined;
  catalog: readonly CatalogModel[];
  catalogLoading: boolean;
  catalogFailed: boolean;
  onRetryCatalog: () => void;
  onSaved: () => Promise<void> | void;
  /** Re-read the stored list after a revision conflict, so reopening edits the current revision. */
  onConflict: () => Promise<void> | void;
  onClose: () => void;
}): JSX.Element {
  const [draft, setDraft] = useState<Draft>(() => draftFor(provider));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; detail: string } | null>(null);
  const panel = useRef<HTMLDivElement | null>(null);
  const savingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    savingRef.current = saving;
  }, [saving]);

  // Focus stays inside the dialog, Escape closes it, and the element that opened it gets focus back.
  // The listener is in the bubble phase so a nested picker can consume Escape first.
  useEffect(() => {
    const root = panel.current;
    if (root === null) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const firstField = root.querySelector<HTMLElement>('[data-testid="provider-name"]');
    (firstField ?? root).focus();
    const focusable = (): HTMLElement[] =>
      Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0);
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (savingRef.current) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const list = focusable();
      const first = list[0];
      const last = list[list.length - 1];
      if (first === undefined || last === undefined) {
        event.preventDefault();
        root.focus();
        return;
      }
      const active = document.activeElement;
      if (!root.contains(active)) {
        event.preventDefault();
        first.focus();
        return;
      }
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, []);

  const update = (patch: Partial<Draft>): void => {
    setDraft((current) => ({ ...current, ...patch }));
    setTestResult(null);
  };

  const setModel = (index: number, patch: Partial<ModelDraft>): void => {
    setDraft((current) => ({
      ...current,
      models: current.models.map((entry, position) => (position === index ? { ...entry, ...patch } : entry)),
    }));
    setTestResult(null);
  };

  const save = async (): Promise<void> => {
    setSaveError(null);
    setConflict(false);
    setSaving(true);
    try {
      await rpc.call(
        'config.save',
        {
          expectedRevision: editing.revision,
          value: {
            kind: 'provider',
            providerId: draft.providerId.trim(),
            name: draft.name.trim(),
            baseUrl: draft.baseUrl.trim(),
            api: draft.api,
            // Only rows with an id travel: a blank row the user added but left empty is not a model.
            // The catalogue reference travels as `baseModel`; the server resolves it and refuses a
            // name the catalogue does not know instead of writing numbers nobody checked.
            models: draft.models
              .map((model) => ({
                id: model.id.trim(),
                reasoning: model.reasoning,
                ...(model.baseModel.trim() === '' ? {} : { baseModel: model.baseModel.trim() }),
              }))
              .filter((model) => model.id !== ''),
            ...(draft.apiKey.trim() === '' ? {} : { apiKey: draft.apiKey.trim() }),
          },
        },
        { requestId: newRequestId('provider-save') },
      );
      onCloseRef.current();
      await onSaved();
    } catch (error) {
      // The dialog stays open with the reason inline: the form is the only place the fix can happen.
      setSaveError(providerErrorText(error));
      const stale = isConflictError(error);
      setConflict(stale);
      if (stale) void onConflict();
    } finally {
      setSaving(false);
    }
  };

  const adding = editing.providerId === null;
  const self = draft.providerId.trim();
  const savedModelId = provider?.models[0]?.id ?? '';
  const dirty = adding || signatureOf(draft) !== signatureOf(draftFor(provider)) || draft.apiKey.trim() !== '';
  const canTest = !adding && !dirty && savedModelId !== '' && !testing && !saving;

  const test = async (): Promise<void> => {
    if (editing.providerId === null || savedModelId === '') return;
    setTesting(true);
    setTestResult(null);
    try {
      const read = await rpc.call<{ available: boolean; detail: string }>(
        'config.test',
        {
          providerId: editing.providerId,
          modelId: savedModelId,
          ...(projectId === '' ? {} : { projectId }),
        },
        { requestId: newRequestId('provider-test') },
      );
      setTestResult({ ok: read.available, detail: read.detail ?? '' });
    } catch (error) {
      setTestResult({ ok: false, detail: providerErrorText(error) });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      className="dialog-backdrop stg-provider-backdrop"
      onClick={() => {
        if (!saving) onClose();
      }}
      role="presentation"
    >
      <div
        ref={panel}
        tabIndex={-1}
        className="dialog stg-provider-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="provider-form-title"
        onClick={(event) => event.stopPropagation()}
        data-testid="provider-form"
      >
        <div className="row stg-dialog-head">
          <span className="b6 t16 sp" id="provider-form-title">
            {adding ? '添加 Provider' : '修改 Provider'}
            {!adding && <> · <span className="stg-mono t12 f2">{draft.providerId}</span></>}
          </span>
          <button
            type="button"
            className="btn gh ic sm"
            aria-label="关闭"
            disabled={saving}
            onClick={onClose}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
        <div className="col stg-dialog-body">
          <div className="stg-form-grid">
            <div className="col stg-field">
              <label className="t12 f2" htmlFor="provider-form-name">
                名称
              </label>
              <input
                id="provider-form-name"
                className="inp"
                value={draft.name}
                onChange={(event) => update({ name: event.target.value })}
                placeholder={draft.providerId === '' ? 'DeepSeek' : draft.providerId}
                data-testid="provider-name"
              />
              <span className="t11 f3">工作台里显示的名字</span>
            </div>
            <div className="col stg-field">
              <label className="t12 f2" htmlFor="provider-form-id">
                provider 标识
              </label>
              <input
                id="provider-form-id"
                className={`inp${adding ? '' : ' stg-readonly'}`}
                value={draft.providerId}
                onChange={(event) => update({ providerId: event.target.value })}
                placeholder="deepseek"
                // The id is the key in models.json, the database and every assignment: renaming it is
                // a migration, not an edit.
                readOnly={!adding}
                data-testid="provider-id"
              />
              <span className="t11 f3">技术身份，创建后不再改变</span>
            </div>
          </div>
          <div className="stg-form-protocol">
            <div className="col stg-field stg-field-protocol">
              <label className="t12 f2" htmlFor="provider-form-api">
                协议 · 必选
              </label>
              <select
                id="provider-form-api"
                className="inp stg-mono"
                value={draft.api}
                onChange={(event) => update({ api: event.target.value })}
                data-testid="provider-api"
              >
                {draft.api === '' && <option value="">请选择协议</option>}
                {APIS.map((api) => (
                  <option key={api} value={api}>
                    {apiLabel(api)}
                  </option>
                ))}
              </select>
              <span className="t11 f3">按端点实际支持的协议选择；不根据地址推断</span>
            </div>
            <div className="col stg-field sp">
              <label className="t12 f2" htmlFor="provider-form-base">
                地址
              </label>
              <input
                id="provider-form-base"
                className="inp stg-mono"
                value={draft.baseUrl}
                onChange={(event) => update({ baseUrl: event.target.value })}
                placeholder="https://api.openai.com/v1"
                data-testid="provider-base"
              />
            </div>
          </div>
          <div className="col stg-field">
            <label className="t12 f2" htmlFor="provider-form-key">
              密钥
            </label>
            <input
              id="provider-form-key"
              className="inp"
              type="password"
              value={draft.apiKey}
              onChange={(event) => update({ apiKey: event.target.value })}
              placeholder={
                adding
                  ? ''
                  : provider?.credentialConfigured === true
                    ? '已配置 · 留空表示不变'
                    : '未配置 · 留空表示不变'
              }
              autoComplete="off"
              data-testid="provider-key"
            />
            <span className="t11 f3">保存在服务端，不会再次显示</span>
          </div>
          <div className="col stg-models-block">
            <div className="row stg-models-head">
              <span className="t12 f2 b6">模型 · {draft.models.length}</span>
              <span className="sp" />
              {catalogLoading && <span className="t11 f3">读取模型目录…</span>}
              {!catalogLoading && catalogFailed && (
                <span className="row t11 c-dec">
                  模型目录读取失败
                  <button type="button" className="stg-link" onClick={onRetryCatalog}>
                    重试
                  </button>
                </span>
              )}
              {!catalogLoading && !catalogFailed && catalog.length === 0 && <span className="t11 f3">模型目录为空</span>}
            </div>
            <span className="t11 f3">端点 id 留空即用目录模型原名；能力事实随目录项一起写入</span>
            <div className="col stg-model-rows" data-testid="provider-models">
              {draft.models.map((model, index) => {
                const facts =
                  model.baseModel.trim() === ''
                    ? undefined
                    : catalog.find((entry) => keyOf(entry) === model.baseModel.trim());
                return (
                  <div className="col stg-model-block" key={String(index)}>
                    <div className="row stg-model-line">
                      <input
                        className={`inp stg-mono stg-model-id${model.picked ? ' stg-readonly' : ''}`}
                        readOnly={model.picked}
                        value={model.id}
                        placeholder="端点模型 id"
                        aria-label="模型 id"
                        title={model.picked ? '来自模型目录；点此可改成端点自己的 id' : undefined}
                        onChange={(event) => setModel(index, { id: event.target.value, picked: false })}
                        onFocus={() => {
                          if (model.picked) setModel(index, { picked: false });
                        }}
                        data-testid="provider-model-id"
                      />
                      <ModelPicker
                        models={catalog}
                        value={model.baseModel}
                        excludeProvider={self}
                        onChange={(chosen) =>
                          setModel(index, {
                            baseModel: chosen === null ? '' : keyOf(chosen),
                            reasoning: chosen?.reasoning === true,
                            // A gateway id already typed stays; only the facts are borrowed.
                            ...(chosen === null
                              ? { picked: false }
                              : model.id.trim() !== ''
                                ? {}
                                : { id: chosen.id, picked: true }),
                          })
                        }
                      />
                      <button
                        type="button"
                        className="btn gh sm"
                        // One row always stays: an endpoint with no model is not a provider.
                        disabled={draft.models.length <= 1 || saving}
                        onClick={() =>
                          update({ models: draft.models.filter((_, position) => position !== index) })
                        }
                        aria-label="移除模型"
                        data-testid="provider-model-remove"
                      >
                        移除
                      </button>
                    </div>
                    {facts !== undefined ? (
                      <span className="stg-mono t12 f2">{factsLine(facts)}</span>
                    ) : catalogLoading ? (
                      <span className="stg-mono t12 f3">正在读取模型目录…</span>
                    ) : catalogFailed ? (
                      <span className="stg-mono t12 c-dec">
                        {model.baseModel.trim() !== ''
                          ? `${model.baseModel}：模型目录读取失败；保存时由服务端校验`
                          : '模型目录读取失败：只以端点 id 运行，没有推理与窗口事实'}
                      </span>
                    ) : model.baseModel.trim() !== '' ? (
                      <span className="stg-mono t12 c-dec">
                        {model.baseModel} 不在模型目录里；保存时服务端会拒绝并给出原因
                      </span>
                    ) : (
                      <span className="stg-mono t12 f3">未选择目录模型：只以端点 id 运行，没有推理与窗口事实</span>
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                className="btn gh sm stg-add-model"
                disabled={saving}
                onClick={() => update({ models: [...draft.models, BLANK_MODEL] })}
                data-testid="provider-model-add"
              >
                ＋ 添加模型
              </button>
            </div>
          </div>
          {saveError !== null && (
            <div className="stg-error" data-testid="provider-save-error">
              <span className="col sp" style={{ gap: 4 }}>
                <span>{saveError}</span>
                {conflict && (
                  <span className="row t12">
                    该接入点已在别处修改；关闭后重新打开编辑，再保存。
                    <button type="button" className="stg-link" onClick={onClose}>
                      关闭
                    </button>
                  </span>
                )}
              </span>
            </div>
          )}
        </div>
        <div className="row stg-dialog-foot">
          {!adding && (
            <>
              <button
                type="button"
                className="btn"
                disabled={!canTest}
                title={dirty ? '保存后可试连' : savedModelId === '' ? '没有可试连的模型' : undefined}
                onClick={() => void test()}
              >
                {testing ? '试连中…' : '试连'}
              </button>
              {dirty && <span className="t12 f3">保存后可试连</span>}
              {testResult !== null && (
                <span className={testResult.ok ? 'row t12 c-ok' : 'row t12 c-bad'}>
                  {testResult.ok ? '可达' : '不可达'}
                  {testResult.detail !== '' && <span className="f3">· {testResult.detail}</span>}
                </span>
              )}
            </>
          )}
          <span className="sp" />
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            取消
          </button>
          <button
            type="button"
            className="btn pri"
            onClick={() => void save()}
            disabled={draft.api === '' || saving || conflict}
            data-testid="provider-save"
          >
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Pick one catalogue model by typing part of it. The catalogue is the authority: choosing a model
 * here is the whole declaration, because the entry already says which protocol it speaks, whether it
 * reasons and which levels it accepts.
 */
function ModelPicker({
  models,
  value,
  excludeProvider,
  onChange,
}: {
  models: readonly CatalogModel[];
  value: string;
  excludeProvider: string;
  onChange: (model: CatalogModel | null) => void;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const listId = useId();

  const selected = value === '' ? undefined : models.find((model) => keyOf(model) === value);
  const candidates = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows: Array<{ model: CatalogModel; score: number }> = [];
    for (const model of models) {
      if (excludeProvider !== '' && model.providerId === excludeProvider) continue;
      const haystack = `${model.providerId}/${model.id} ${model.name}`.toLowerCase();
      if (needle === '') {
        rows.push({ model, score: 0 });
        continue;
      }
      const score = matchScore(haystack, needle);
      if (score !== null) rows.push({ model, score });
    }
    if (needle !== '') rows.sort((left, right) => left.score - right.score);
    return rows;
  }, [models, query, excludeProvider]);
  const visible = candidates.slice(0, 50);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (root.current !== null && target instanceof Node && !root.current.contains(target)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);

  const choose = (model: CatalogModel | null): void => {
    onChange(model);
    setOpen(false);
    setQuery('');
    input.current?.focus();
  };

  const listboxId = `${listId}-list`;
  const selectedLabel =
    selected !== undefined
      ? `${keyOf(selected)} · ${selected.name}`
      : value !== ''
        ? `${value}（不在模型目录里）`
        : '';
  const activeIndex = Math.min(active, Math.max(0, visible.length - 1));

  return (
    <div
      ref={root}
      className="stg-picker"
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && event.currentTarget.contains(next)) return;
        setOpen(false);
        setQuery('');
      }}
    >
      <div className="stg-picker-field">
        <input
          ref={input}
          className={`inp stg-mono${selected === undefined && value !== '' ? ' stg-picker-missing' : ''}`}
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={open && visible[activeIndex] !== undefined ? `${listId}-${activeIndex}` : undefined}
          placeholder="从模型目录选择…"
          value={open ? query : selectedLabel}
          onChange={(event) => {
            setOpen(true);
            setQuery(event.target.value);
            setActive(0);
          }}
          onFocus={() => {
            setOpen(true);
            setQuery('');
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setOpen(true);
              setActive((current) => Math.min(current + 1, Math.max(0, visible.length - 1)));
              return;
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActive((current) => Math.max(0, current - 1));
              return;
            }
            if (event.key === 'Enter') {
              if (!open) {
                setOpen(true);
                return;
              }
              const chosen = visible[activeIndex];
              if (chosen !== undefined) {
                event.preventDefault();
                choose(chosen.model);
              }
              return;
            }
            if (event.key === 'Escape' && open) {
              // The picker consumes Escape so the surrounding dialog stays open.
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
              setQuery('');
            }
          }}
        />
        <button
          type="button"
          className="btn gh ic sm stg-picker-toggle"
          tabIndex={-1}
          aria-label={open ? '收起模型目录' : '展开模型目录'}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setOpen((current) => !current);
            setQuery('');
            input.current?.focus();
          }}
        >
          <Icon name={open ? 'chevron' : 'chevronDown'} size={12} />
        </button>
      </div>
      {open && (
        <div className="col stg-picker-pop" id={listboxId} role="listbox" aria-label="模型目录">
          <button type="button" tabIndex={-1} className="stg-picker-option" onMouseDown={(event) => event.preventDefault()} onClick={() => choose(null)}>
            <span className="t12 f3">不使用目录模型（只填端点 id）</span>
          </button>
          {visible.map((entry, index) => (
            <button
              type="button"
              tabIndex={-1}
              key={keyOf(entry.model)}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              className={`stg-picker-option${index === activeIndex ? ' on' : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(entry.model)}
            >
              <span className="col sp" style={{ gap: 0, minWidth: 0 }}>
                <span className="stg-mono t12 ell">{keyOf(entry.model)}</span>
                <span className="t11 f3 ell">
                  {entry.model.name} · {factsLine(entry.model)}
                </span>
              </span>
            </button>
          ))}
          {visible.length === 0 && <span className="t12 f3 stg-picker-empty">目录中没有匹配的模型。</span>}
          {candidates.length > visible.length && (
            <span className="t11 f3 stg-picker-empty">仅显示前 50 项；继续输入以缩小范围。</span>
          )}
        </div>
      )}
    </div>
  );
}

/** `null` when the query is not a subsequence; lower is a tighter, earlier match. */
function matchScore(haystack: string, needle: string): number | null {
  const direct = haystack.indexOf(needle);
  if (direct >= 0) return direct;
  let cursor = 0;
  let first = -1;
  let gaps = 0;
  for (let index = 0; index < haystack.length && cursor < needle.length; index += 1) {
    if (haystack[index] === needle[cursor]) {
      if (first < 0) first = index;
      cursor += 1;
    } else if (first >= 0) {
      gaps += 1;
    }
  }
  return cursor === needle.length ? 1000 + first + gaps : null;
}

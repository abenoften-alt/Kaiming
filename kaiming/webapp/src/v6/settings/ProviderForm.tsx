import { useEffect, useId, useMemo, useRef, useState, type JSX } from 'react';
import { newRequestId, RpcError, type RpcClient } from '../data/rpc';
import { Icon } from '../design/Icon';
import { useI18n, type Translate } from '../i18n/I18nProvider';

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
export function apiLabel(api: string | null | undefined, t: Translate): string {
  if (api === null || api === undefined || api === '') return t('providers.apiUnset');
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
export function providerErrorText(error: unknown, t: Translate): string {
  if (error instanceof RpcError) {
    return error.message !== '' ? error.message : t('providers.requestFailed', { code: error.code });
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

function factsLine(model: CatalogModel, t: Translate): string {
  return t('providers.factsLine', {
    provider: model.providerId,
    levels: model.thinkingLevels.join(' / '),
    context: size(model.contextWindow),
    output: size(model.maxTokens),
  });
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
  const { t } = useI18n();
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
      setSaveError(providerErrorText(error, t));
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
      setTestResult({ ok: false, detail: providerErrorText(error, t) });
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
            {adding ? t('providers.addTitle') : t('providers.editTitle')}
            {!adding && <> · <span className="stg-mono t12 f2">{draft.providerId}</span></>}
          </span>
          <button
            type="button"
            className="btn gh ic sm"
            aria-label={t('common.close')}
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
                {t('providers.name')}
              </label>
              <input
                id="provider-form-name"
                className="inp"
                value={draft.name}
                onChange={(event) => update({ name: event.target.value })}
                placeholder={draft.providerId === '' ? 'DeepSeek' : draft.providerId}
                data-testid="provider-name"
              />
              <span className="t11 f3">{t('providers.nameHint')}</span>
            </div>
            <div className="col stg-field">
              <label className="t12 f2" htmlFor="provider-form-id">
                {t('providers.id')}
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
              <span className="t11 f3">{t('providers.idHint')}</span>
            </div>
          </div>
          <div className="stg-form-protocol">
            <div className="col stg-field stg-field-protocol">
              <label className="t12 f2" htmlFor="provider-form-api">
                {t('providers.protocolRequired')}
              </label>
              <select
                id="provider-form-api"
                className="inp stg-mono"
                value={draft.api}
                onChange={(event) => update({ api: event.target.value })}
                data-testid="provider-api"
              >
                {draft.api === '' && <option value="">{t('providers.chooseProtocol')}</option>}
                {APIS.map((api) => (
                  <option key={api} value={api}>
                    {apiLabel(api, t)}
                  </option>
                ))}
              </select>
              <span className="t11 f3">{t('providers.protocolHint')}</span>
            </div>
            <div className="col stg-field sp">
              <label className="t12 f2" htmlFor="provider-form-base">
                {t('providers.baseUrl')}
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
              {t('providers.key')}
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
                    ? t('providers.keyConfiguredPlaceholder')
                    : t('providers.keyMissingPlaceholder')
              }
              autoComplete="off"
              data-testid="provider-key"
            />
            <span className="t11 f3">{t('providers.keyHint')}</span>
          </div>
          <div className="col stg-models-block">
            <div className="row stg-models-head">
              <span className="t12 f2 b6">{t('providers.modelsCount', { count: draft.models.length })}</span>
              <span className="sp" />
              {catalogLoading && <span className="t11 f3">{t('providers.catalogLoading')}</span>}
              {!catalogLoading && catalogFailed && (
                <span className="row t11 c-dec">
                  {t('providers.catalogFailed')}
                  <button type="button" className="stg-link" onClick={onRetryCatalog}>
                    {t('common.retry')}
                  </button>
                </span>
              )}
              {!catalogLoading && !catalogFailed && catalog.length === 0 && <span className="t11 f3">{t('providers.catalogEmpty')}</span>}
            </div>
            <span className="t11 f3">{t('providers.modelsHint')}</span>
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
                        placeholder={t('providers.modelIdPlaceholder')}
                        aria-label={t('providers.modelIdAria')}
                        title={model.picked ? t('providers.modelIdFromCatalog') : undefined}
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
                        aria-label={t('providers.removeModel')}
                        data-testid="provider-model-remove"
                      >
                        {t('providers.remove')}
                      </button>
                    </div>
                    {facts !== undefined ? (
                      <span className="stg-mono t12 f2">{factsLine(facts, t)}</span>
                    ) : catalogLoading ? (
                      <span className="stg-mono t12 f3">{t('providers.catalogReading')}</span>
                    ) : catalogFailed ? (
                      <span className="stg-mono t12 c-dec">
                        {model.baseModel.trim() !== ''
                          ? t('providers.catalogFailedForModel', { model: model.baseModel })
                          : t('providers.catalogFailedNoFacts')}
                      </span>
                    ) : model.baseModel.trim() !== '' ? (
                      <span className="stg-mono t12 c-dec">
                        {t('providers.modelNotInCatalog', { model: model.baseModel })}
                      </span>
                    ) : (
                      <span className="stg-mono t12 f3">{t('providers.noCatalogModel')}</span>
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
                {t('providers.addModel')}
              </button>
            </div>
          </div>
          {saveError !== null && (
            <div className="stg-error" data-testid="provider-save-error">
              <span className="col sp" style={{ gap: 4 }}>
                <span>{saveError}</span>
                {conflict && (
                  <span className="row t12">
                    {t('providers.conflictHint')}
                    <button type="button" className="stg-link" onClick={onClose}>
                      {t('common.close')}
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
                title={dirty ? t('providers.testAfterSave') : savedModelId === '' ? t('providers.testNoModel') : undefined}
                onClick={() => void test()}
              >
                {testing ? t('providers.testing') : t('providers.test')}
              </button>
              {dirty && <span className="t12 f3">{t('providers.testAfterSave')}</span>}
              {testResult !== null && (
                <span className={testResult.ok ? 'row t12 c-ok' : 'row t12 c-bad'}>
                  {testResult.ok ? t('providers.reachable') : t('providers.unreachable')}
                  {testResult.detail !== '' && <span className="f3">· {testResult.detail}</span>}
                </span>
              )}
            </>
          )}
          <span className="sp" />
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn pri"
            onClick={() => void save()}
            disabled={draft.api === '' || saving || conflict}
            data-testid="provider-save"
          >
            {saving ? t('common.saving') : t('common.save')}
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
  const { t } = useI18n();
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
        ? t('providers.pickerMissing', { value })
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
          placeholder={t('providers.pickerPlaceholder')}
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
          aria-label={open ? t('providers.pickerCollapse') : t('providers.pickerExpand')}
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
        <div className="col stg-picker-pop" id={listboxId} role="listbox" aria-label={t('providers.catalogTitle')}>
          <button type="button" tabIndex={-1} className="stg-picker-option" onMouseDown={(event) => event.preventDefault()} onClick={() => choose(null)}>
            <span className="t12 f3">{t('providers.pickerNoCatalog')}</span>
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
                  {entry.model.name} · {factsLine(entry.model, t)}
                </span>
              </span>
            </button>
          ))}
          {visible.length === 0 && <span className="t12 f3 stg-picker-empty">{t('providers.pickerNoMatch')}</span>}
          {candidates.length > visible.length && (
            <span className="t11 f3 stg-picker-empty">{t('providers.pickerLimit')}</span>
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

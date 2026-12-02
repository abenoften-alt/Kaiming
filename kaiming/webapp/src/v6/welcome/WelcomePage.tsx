import { useEffect, useMemo, useRef, useState } from 'react';
import type { JSX } from 'react';
import { RpcError, newRequestId } from '../data/rpc';
import type { RpcClient } from '../data/rpc';
import { writeStored, writeTab } from '../data/storage';
import type { ProjectSummary } from '../data/useWorkspace';
import { Icon, StateGlyph } from '../design/Icon';
import { useI18n, type Translate } from '../i18n/I18nProvider';
import { navigate } from '../router';
import './WelcomePage.css';

/**
 * The first-run page is the only page that opens a project without `useWorkspace`: the hook is
 * driven by the shell, while onboarding is the shell's predecessor. It therefore records the same
 * two keys `useWorkspace` reads after `onDone`, so `refresh()` opens the directory the user just
 * registered instead of the profile's previous one.
 */
const PROJECT_KEY = 'kaiming.projectPath';
const LAST_PROJECT_KEY = 'kaiming.lastProjectPath';

/** The protocols the server accepts; values are Pi's own `api` identifiers. */
const APIS = [
  { value: 'openai-completions', label: 'OpenAI chat/completions' },
  { value: 'openai-responses', label: 'OpenAI responses' },
  { value: 'anthropic-messages', label: 'Anthropic messages' },
] as const;

interface ProviderView {
  readonly providerId: string;
  readonly revision: number;
}

interface ConfigView {
  readonly providers: readonly ProviderView[];
  readonly effective: {
    readonly providerId: string;
    readonly modelId: string;
  };
  readonly overrides: {
    readonly role: { readonly providerId: string; readonly modelId: string; readonly revision: number } | null;
  };
}

interface CatalogModel {
  readonly providerId: string;
  readonly id: string;
  readonly name: string;
  readonly reasoning: boolean;
  readonly contextWindow: number;
  readonly maxTokens: number;
}

interface CatalogResponse {
  readonly providers: readonly {
    readonly providerId: string;
    readonly models: readonly {
      readonly modelId: string;
      readonly name: string;
      readonly reasoning: boolean;
      readonly contextWindow: number;
      readonly maxTokens: number;
    }[];
  }[];
}

interface Probe {
  readonly available: boolean;
  readonly detail: string;
  readonly elapsedMs: number;
}

interface ProviderSaveResult {
  readonly providerId: string;
  readonly revision: number;
}

interface BrowseEntry {
  readonly path: string;
  readonly parent: string | null;
  readonly directories: readonly string[];
}

type Busy = { readonly op: 'test' | 'default'; readonly phase: 'save' | 'probe' | 'config' | 'assign' };

interface Draft {
  readonly providerId: string;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: CatalogModel;
  /** The revision of an already stored provider, or null when this is a create. */
  readonly revision: number | null;
}

function serverText(cause: unknown, t: Translate): string {
  if (cause instanceof RpcError) return t('welcome.serverError', { message: cause.message, code: cause.code });
  if (cause instanceof Error) return cause.message;
  return String(cause);
}

function compactTokens(value: number): string {
  if (value >= 1_000_000) {
    const millions = value / 1_000_000;
    return `${Number.isInteger(millions) ? millions.toFixed(0) : millions.toFixed(1)}m`;
  }
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(value);
}

function baseName(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  const index = trimmed.lastIndexOf('/');
  return index >= 0 ? trimmed.slice(index + 1) : trimmed;
}

function modelKeyOf(model: CatalogModel): string {
  return `${model.providerId}/${model.id}`;
}

function ErrorRow({ text, testId }: { text: string; testId?: string }): JSX.Element {
  return (
    <div className="onb-error" role="alert" data-testid={testId}>
      <StateGlyph kind="block" size={13} />
      <span className="onb-error-text">{text}</span>
    </div>
  );
}

/**
 * Two steps, both backed by the same services the settings pages use: a provider is written with
 * `config.save`, proved with a real `config.test`, and then assigned to the chief role; a project
 * directory is registered with `project.open` after being chosen through `fs.browse` or typed.
 *
 * `config.test` only probes stored configuration, so "试连" writes the provider first. That is also
 * the page's job: onboarding ends with that provider in the same store the settings page reads.
 */
export function WelcomePage({ rpc, onDone }: { rpc: RpcClient; onDone: () => void }): JSX.Element {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [providerId, setProviderId] = useState('');
  const [api, setApi] = useState<string>(APIS[0].value);
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [modelKey, setModelKey] = useState('');
  const [providerRevisions, setProviderRevisions] = useState<Record<string, number>>({});
  const [lockedProviderId, setLockedProviderId] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<readonly CatalogModel[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [configNote, setConfigNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [testResult, setTestResult] = useState<Probe | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);
  const [modelReady, setModelReady] = useState(false);
  const [readyModel, setReadyModel] = useState<{ providerId: string; modelId: string } | null>(null);
  const [readySource, setReadySource] = useState<'saved' | 'existing' | null>(null);
  const [existingDefault, setExistingDefault] = useState<{ providerId: string; modelId: string } | null>(null);
  const [existingBusy, setExistingBusy] = useState(false);
  const [existingResult, setExistingResult] = useState<Probe | null>(null);
  const [existingError, setExistingError] = useState<string | null>(null);
  const [projectPath, setProjectPath] = useState('');
  const [projectError, setProjectError] = useState<string | null>(null);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [browse, setBrowse] = useState<BrowseEntry | null>(null);
  const [browseBusy, setBrowseBusy] = useState(false);
  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [projectBusy, setProjectBusy] = useState(false);
  const [entering, setEntering] = useState(false);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const browseSeq = useRef(0);
  const finished = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void rpc
      .call<CatalogResponse>('config.catalog', {})
      .then((read) => {
        if (cancelled) return;
        const models: CatalogModel[] = [];
        for (const group of read.providers) {
          for (const model of group.models) {
            models.push({
              providerId: group.providerId,
              id: model.modelId,
              name: model.name,
              reasoning: model.reasoning === true,
              contextWindow: model.contextWindow,
              maxTokens: model.maxTokens,
            });
          }
        }
        models.sort((left, right) =>
          left.providerId === right.providerId
            ? left.id.localeCompare(right.id)
            : left.providerId.localeCompare(right.providerId),
        );
        setCatalog(models);
        setCatalogError(null);
        setCatalogLoading(false);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setCatalog([]);
        setCatalogLoading(false);
        setCatalogError(serverText(cause, t));
      });
    void rpc
      .call<ConfigView>('config.get', { roleId: 'chief' })
      .then((read) => {
        if (cancelled) return;
        const revisions: Record<string, number> = {};
        for (const provider of read.providers) revisions[provider.providerId] = provider.revision;
        setProviderRevisions(revisions);
        setExistingDefault(
          read.effective.providerId !== '' && read.effective.modelId !== ''
            ? { providerId: read.effective.providerId, modelId: read.effective.modelId }
            : null,
        );
        setConfigNote(null);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        // Saving a provider does not depend on this read; only editing an existing one needs it.
        setConfigNote(t('welcome.configReadFailed', { reason: serverText(cause, t) }));
      });
    return () => {
      cancelled = true;
    };
  }, [rpc, t]);

  // The picker replaces the typed field's interaction for its lifetime, so Escape must leave it
  // rather than the whole page, and focus belongs to the picker once it opens.
  useEffect(() => {
    if (browse === null) return;
    pickerRef.current?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        browseSeq.current += 1;
        setBrowse(null);
        setBrowseBusy(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [browse]);

  const selectedModel = useMemo(
    () => catalog.find((entry) => modelKeyOf(entry) === modelKey),
    [catalog, modelKey],
  );

  const modelGroups = useMemo(() => {
    const own = providerId.trim();
    const groups = new Map<string, CatalogModel[]>();
    for (const model of catalog) {
      // An alias cannot borrow facts from the provider it is itself; the server refuses that.
      if (own !== '' && model.providerId === own) continue;
      const list = groups.get(model.providerId) ?? [];
      list.push(model);
      groups.set(model.providerId, list);
    }
    return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right));
  }, [catalog, providerId]);

  const modelConflict = selectedModel !== undefined && selectedModel.providerId === providerId.trim();
  const disabled = busy !== null || entering || existingBusy;

  const markTestStale = (): void => {
    if (testResult !== null) setTestResult(null);
  };

  const checkDraft = (): { ok: true; draft: Draft } | { ok: false; message: string } => {
    const id = providerId.trim();
    if (id === '') return { ok: false, message: t('welcome.errProviderId') };
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(id)) {
      return { ok: false, message: t('welcome.errProviderIdChars') };
    }
    const url = baseUrl.trim();
    if (url === '') return { ok: false, message: t('welcome.errBaseUrl') };
    if (modelKey === '') return { ok: false, message: t('welcome.errChooseModel') };
    if (selectedModel === undefined) return { ok: false, message: t('welcome.errModelMissing') };
    if (selectedModel.providerId === id) {
      return { ok: false, message: t('welcome.errSameProvider') };
    }
    const revision = providerRevisions[id] ?? null;
    if (revision !== null && lockedProviderId !== id) {
      return {
        ok: false,
        message: t('welcome.errIdExists', {
          settings: t('settings.title'),
          providers: t('settings.tab.providers'),
        }),
      };
    }
    if (revision === null && apiKey.trim() === '') {
      return { ok: false, message: t('welcome.errApiKey') };
    }
    return {
      ok: true,
      draft: {
        providerId: id,
        baseUrl: url,
        apiKey: apiKey.trim(),
        model: selectedModel,
        revision,
      },
    };
  };

  const saveProvider = async (draft: Draft): Promise<ProviderSaveResult> => {
    const value: {
      kind: 'provider';
      providerId: string;
      baseUrl: string;
      api: string;
      models: { id: string; name: string; baseModel: { providerId: string; modelId: string } }[];
      name?: string;
      apiKey?: string;
    } = {
      kind: 'provider',
      providerId: draft.providerId,
      baseUrl: draft.baseUrl,
      api,
      models: [
        {
          id: draft.model.id,
          name: draft.model.name,
          baseModel: { providerId: draft.model.providerId, modelId: draft.model.id },
        },
      ],
    };
    if (name.trim() !== '') value.name = name.trim();
    if (draft.apiKey !== '') value.apiKey = draft.apiKey;
    const saved = await rpc.call<ProviderSaveResult>(
      'config.save',
      { expectedRevision: draft.revision, value },
      { requestId: newRequestId('onboard-provider') },
    );
    setProviderRevisions((current) => ({ ...current, [draft.providerId]: saved.revision }));
    // The id is the key in models.json and every assignment: changing it after a write would be a
    // migration, so onboarding stops offering that edit once the provider really exists.
    setLockedProviderId(draft.providerId);
    setConfigNote(null);
    return saved;
  };

  const runProbe = async (id: string, selectedId: string): Promise<Probe> => {
    const started = Date.now();
    const read = await rpc.call<{ available: boolean; detail: string }>('config.test', {
      providerId: id,
      modelId: selectedId,
    });
    return {
      available: read.available === true,
      detail: read.detail ?? '',
      elapsedMs: Date.now() - started,
    };
  };

  const probe = async (id: string, selectedId: string): Promise<Probe> => {
    const result = await runProbe(id, selectedId);
    setTestResult(result);
    return result;
  };

  const testConnection = async (): Promise<void> => {
    if (disabled || modelReady) return;
    const checked = checkDraft();
    if (!checked.ok) {
      setModelError(checked.message);
      return;
    }
    setModelError(null);
    setTestResult(null);
    let phase: 'save' | 'probe' = 'save';
    setBusy({ op: 'test', phase });
    try {
      await saveProvider(checked.draft);
      phase = 'probe';
      setBusy({ op: 'test', phase });
      await probe(checked.draft.providerId, checked.draft.model.id);
    } catch (cause) {
      setModelError(
        phase === 'save'
          ? t('welcome.saveProviderFailed', { reason: serverText(cause, t) })
          : t('welcome.requestFailed', { reason: serverText(cause, t) }),
      );
    } finally {
      setBusy(null);
    }
  };

  /**
   * An existing effective default is not assumed usable: the same real probe decides whether the
   * page may continue with it. No provider is written here; the assignment already exists.
   */
  const verifyExisting = async (): Promise<void> => {
    if (existingDefault === null || disabled || modelReady) return;
    setExistingBusy(true);
    setExistingError(null);
    setExistingResult(null);
    try {
      const proved = await runProbe(existingDefault.providerId, existingDefault.modelId);
      setExistingResult(proved);
      if (proved.available) {
        setReadyModel(existingDefault);
        setReadySource('existing');
        setModelReady(true);
        if (project !== null) finish(project);
      }
    } catch (cause) {
      setExistingError(t('welcome.requestFailed', { reason: serverText(cause, t) }));
    } finally {
      setExistingBusy(false);
    }
  };

  const phaseText = (phase: 'save' | 'probe' | 'config' | 'assign', cause: unknown): string => {
    const reason = serverText(cause, t);
    switch (phase) {
      case 'save':
        return t('welcome.saveProviderFailed', { reason });
      case 'probe':
        return t('welcome.requestFailed', { reason });
      case 'config':
        return t('welcome.phaseConfig', { reason });
      case 'assign':
        return t('welcome.phaseAssign', { reason });
    }
  };

  /** Write the provider, prove it with a real request, then make it the chief's default. */
  const saveDefault = async (): Promise<void> => {
    if (disabled || modelReady) return;
    const checked = checkDraft();
    if (!checked.ok) {
      setModelError(checked.message);
      return;
    }
    setModelError(null);
    setTestResult(null);
    let phase: 'save' | 'probe' | 'config' | 'assign' = 'save';
    setBusy({ op: 'default', phase });
    try {
      await saveProvider(checked.draft);
      phase = 'probe';
      setBusy({ op: 'default', phase });
      const proved = await probe(checked.draft.providerId, checked.draft.model.id);
      if (!proved.available) {
        setModelError(
          t('welcome.probeFailedNoDefault', {
            reason: proved.detail === '' ? t('welcome.unknownReason') : proved.detail,
          }),
        );
        return;
      }
      phase = 'config';
      setBusy({ op: 'default', phase });
      const read = await rpc.call<ConfigView>('config.get', { roleId: 'chief' });
      const revisions: Record<string, number> = {};
      for (const provider of read.providers) revisions[provider.providerId] = provider.revision;
      setProviderRevisions((current) => ({ ...current, ...revisions }));
      phase = 'assign';
      setBusy({ op: 'default', phase });
      await rpc.call<{ revision: number }>(
        'config.save',
        {
          roleId: 'chief',
          expectedRevision: read.overrides.role?.revision ?? null,
          value: {
            kind: 'model',
            providerId: checked.draft.providerId,
            modelId: checked.draft.model.id,
            thinkingLevel: '',
          },
        },
        { requestId: newRequestId('onboard-default') },
      );
      setReadyModel({ providerId: checked.draft.providerId, modelId: checked.draft.model.id });
      setReadySource('saved');
      setModelReady(true);
      if (project !== null) finish(project);
    } catch (cause) {
      setModelError(phaseText(phase, cause));
    } finally {
      setBusy(null);
    }
  };

  const closeBrowser = (): void => {
    browseSeq.current += 1;
    setBrowse(null);
    setBrowseBusy(false);
  };

  const openBrowser = async (target?: string): Promise<void> => {
    if (browseBusy) return;
    const sequence = browseSeq.current + 1;
    browseSeq.current = sequence;
    setBrowseBusy(true);
    setBrowseError(null);
    try {
      const read = await rpc.call<BrowseEntry>(
        'fs.browse',
        target === undefined || target.trim() === '' ? {} : { path: target.trim() },
      );
      if (browseSeq.current !== sequence) return;
      setBrowse(read);
    } catch (cause) {
      if (browseSeq.current !== sequence) return;
      setBrowseError(t('welcome.browseFailed', { reason: serverText(cause, t) }));
    } finally {
      if (browseSeq.current === sequence) setBrowseBusy(false);
    }
  };

  const enterDirectory = (entry: BrowseEntry, child: string): void => {
    const path = entry.path === '/' ? `/${child}` : `${entry.path.replace(/\/+$/, '')}/${child}`;
    void openBrowser(path);
  };

  const addProject = async (): Promise<void> => {
    if (projectBusy || entering || browseBusy) return;
    const target = projectPath.trim();
    if (target === '') {
      setProjectError(t('welcome.errProjectPath'));
      return;
    }
    setProjectError(null);
    setProjectBusy(true);
    try {
      const opened = await rpc.call<{ project: ProjectSummary }>(
        'project.open',
        { path: target },
        { requestId: newRequestId('open') },
      );
      if (opened.project.directoryExists === false) {
        setProjectError(t('welcome.errDirectoryUnavailable'));
        return;
      }
      setProject(opened.project);
      closeBrowser();
      if (modelReady) {
        finish(opened.project);
        return;
      }
    } catch (cause) {
      setProjectError(t('welcome.addProjectFailed', { reason: serverText(cause, t) }));
    } finally {
      setProjectBusy(false);
    }
  };

  /**
   * Both gates are server-confirmed: the provider passed a real request and was assigned, the
   * directory was registered by `project.open`. Only then does the page tell the shell it is done.
   */
  const finish = (opened: ProjectSummary): void => {
    if (finished.current) return;
    finished.current = true;
    setEntering(true);
    writeTab(PROJECT_KEY, opened.realPath);
    writeStored(LAST_PROJECT_KEY, opened.realPath);
    onDone();
    navigate(`/v6?project=${encodeURIComponent(opened.projectId)}`);
  };

  const modelGlyph = modelReady ? 'done' : 'run';
  const projectGlyph = project !== null ? 'done' : modelReady ? 'run' : 'plan';
  const testing = busy?.op === 'test';
  const savingDefault = busy?.op === 'default';

  return (
    <main className="col sp onb-main" data-testid="v6-welcome">
      <div className="onb-stack">
        <div className="col onb-intro">
          <span className="t28 b6">{t('welcome.title')}</span>
          <span className="f2">{t('welcome.intro')}</span>
        </div>

        <div className="row onb-step" data-testid="onboard-step-model">
          <span className="onb-glyph">
            <StateGlyph kind={modelGlyph} size={16} />
          </span>
          <div className="col sp onb-body">
            <div className="row onb-title">
              <span className="b6 t16">{t('welcome.modelStep')}</span>
              {modelReady && (
                <span className="row t12 c-ok" data-testid="onboard-model-ready">
                  <StateGlyph kind="done" size={12} />
                  {t('welcome.verified')}
                </span>
              )}
            </div>
            <span className="t13 f2">
              {t('welcome.modelIntro', {
                settings: t('settings.title'),
                providers: t('settings.tab.providers'),
              })}
            </span>

            {modelReady && readyModel !== null ? (
              <div className="card onb-done" data-testid="onboard-model-summary">
                <StateGlyph kind="done" size={14} />
                <div className="col onb-done-main">
                  <span className="b5 mono ell">
                    {readyModel.providerId} / {readyModel.modelId}
                  </span>
                  <span className="t11 f3">
                    {readySource === 'existing'
                      ? t('welcome.existingReady')
                      : t('welcome.savedReady')}
                  </span>
                </div>
              </div>
            ) : (
              <>
                {existingDefault !== null && (
                  <div className="card onb-existing" data-testid="onboard-existing">
                    <div className="row">
                      <StateGlyph kind="idle" size={14} />
                      <div className="col onb-done-main">
                        <span className="b5">{t('welcome.existingDefault')}</span>
                        <span className="mono t11 f3 ell">
                          {existingDefault.providerId} / {existingDefault.modelId}
                        </span>
                      </div>
                      <span className="sp" />
                      <button
                        type="button"
                        className="btn sm"
                        disabled={disabled}
                        onClick={() => void verifyExisting()}
                        data-testid="onboard-existing-verify"
                      >
                        {existingBusy ? t('welcome.verifying') : t('welcome.verifyContinue')}
                      </button>
                    </div>
                    {existingResult !== null && !existingResult.available && (
                      <span className="row onb-status c-bad" data-testid="onboard-existing-result">
                        <StateGlyph kind="block" size={13} />
                        <span className="onb-status-text">
                          {t('welcome.probeNotPassed')}
                          {existingResult.detail === '' ? ` · ${t('welcome.unknownReason')}` : ` · ${existingResult.detail}`}
                        </span>
                      </span>
                    )}
                    {existingError !== null && (
                      <ErrorRow text={existingError} testId="onboard-existing-error" />
                    )}
                  </div>
                )}
                {existingDefault !== null && (
                  <span className="t11 f3 onb-note">{t('welcome.orAddNew')}</span>
                )}
                <div className="card onb-form">
                {configNote !== null && (
                  <span className="t11 f3 onb-note" data-testid="onboard-config-note">
                    {configNote}
                  </span>
                )}
                <div className="onb-row">
                  <label className="col onb-field">
                    <span className="t12 f2">{t('welcome.nameField')}</span>
                    <div className="fld onb-fld">
                      <input
                        className="onb-input mono"
                        value={name}
                        disabled={disabled}
                        placeholder={t('welcome.namePlaceholder')}
                        autoComplete="off"
                        spellCheck={false}
                        onChange={(event) => {
                          setName(event.target.value);
                          markTestStale();
                        }}
                        data-testid="onboard-provider-name"
                      />
                    </div>
                  </label>
                  <label className="col onb-field">
                    <span className="t12 f2">{t('welcome.providerIdField')}</span>
                    <div className="fld onb-fld">
                      <input
                        className="onb-input mono"
                        value={providerId}
                        disabled={disabled}
                        readOnly={lockedProviderId !== null}
                        placeholder="mygw"
                        autoComplete="off"
                        spellCheck={false}
                        onChange={(event) => {
                          setProviderId(event.target.value);
                          markTestStale();
                        }}
                        data-testid="onboard-provider-id"
                      />
                    </div>
                    <span className="t11 f3">{t('welcome.providerIdHint')}</span>
                  </label>
                  <label className="col onb-field">
                    <span className="t12 f2">{t('welcome.protocolField')}</span>
                    <div className="fld onb-fld">
                      <select
                        className="onb-input onb-select mono"
                        value={api}
                        disabled={disabled}
                        onChange={(event) => {
                          setApi(event.target.value);
                          markTestStale();
                        }}
                        data-testid="onboard-provider-api"
                      >
                        {APIS.map((entry) => (
                          <option key={entry.value} value={entry.value}>
                            {entry.label}
                          </option>
                        ))}
                      </select>
                      <Icon name="chevronDown" size={12} />
                    </div>
                  </label>
                </div>

                <label className="col onb-field onb-field-full">
                  <span className="t12 f2">{t('welcome.baseUrlField')}</span>
                  <div className="fld onb-fld">
                    <input
                      className="onb-input mono"
                      value={baseUrl}
                      disabled={disabled}
                      placeholder="https://gateway.example.com/v1"
                      autoComplete="off"
                      spellCheck={false}
                      onChange={(event) => {
                        setBaseUrl(event.target.value);
                        markTestStale();
                      }}
                      data-testid="onboard-provider-base"
                    />
                  </div>
                </label>

                <div className="onb-row">
                  <label className="col onb-field">
                    <span className="t12 f2">API key</span>
                    <div className="fld onb-fld">
                      <input
                        className="onb-input mono"
                        type="password"
                        value={apiKey}
                        disabled={disabled}
                        placeholder={t('welcome.apiKeyPlaceholder')}
                        autoComplete="new-password"
                        onChange={(event) => {
                          setApiKey(event.target.value);
                          markTestStale();
                        }}
                        data-testid="onboard-provider-key"
                      />
                    </div>
                    <span className="t11 f3">{t('welcome.apiKeyHint')}</span>
                  </label>
                  <label className="col onb-field">
                    <span className="t12 f2">{t('welcome.modelField')}</span>
                    <div className="fld onb-fld">
                      <select
                        className="onb-input onb-select mono"
                        value={modelKey}
                        disabled={disabled || catalogLoading || catalog.length === 0}
                        onChange={(event) => {
                          setModelKey(event.target.value);
                          markTestStale();
                        }}
                        data-testid="onboard-provider-model"
                      >
                        <option value="">
                          {catalogLoading
                            ? t('welcome.catalogLoading')
                            : catalog.length === 0
                              ? t('welcome.catalogEmptyOption')
                              : t('welcome.chooseFromCatalog')}
                        </option>
                        {modelGroups.map(([group, models]) => (
                          <optgroup key={group} label={group}>
                            {models.map((model) => (
                              <option key={modelKeyOf(model)} value={modelKeyOf(model)}>
                                {modelKeyOf(model)}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                      <Icon name="chevronDown" size={12} />
                    </div>
                    <span className={`t11 onb-model-hint${modelConflict || catalogError !== null ? ' c-bad' : ' f3'}`}>
                      {modelConflict
                        ? t('welcome.modelConflict')
                        : catalogError !== null
                          ? t('welcome.catalogFailed', { reason: catalogError })
                          : selectedModel !== undefined
                            ? t('welcome.modelFacts', {
                                context: compactTokens(selectedModel.contextWindow),
                                output: compactTokens(selectedModel.maxTokens),
                                reasoning: t(
                                  selectedModel.reasoning ? 'welcome.supportsReasoning' : 'welcome.noReasoning',
                                ),
                              })
                            : catalogLoading
                              ? t('welcome.catalogReading')
                              : catalog.length === 0
                                ? t('welcome.catalogEmptyHint')
                                : t('welcome.modelSelectHint')}
                    </span>
                  </label>
                </div>

                <div className="onb-actions">
                  <button
                    type="button"
                    className="btn"
                    disabled={disabled || modelReady}
                    onClick={() => void testConnection()}
                    data-testid="onboard-provider-test"
                  >
                    {testing
                      ? busy?.phase === 'save'
                        ? t('common.saving')
                        : t('welcome.testing')
                      : lockedProviderId === null
                        ? t('welcome.saveAndTest')
                        : t('welcome.test')}
                  </button>
                  {testResult !== null && (
                    <span
                      className={`row onb-status ${testResult.available ? 'c-ok' : 'c-bad'}`}
                      data-testid="onboard-test-result"
                    >
                      <StateGlyph kind={testResult.available ? 'done' : 'block'} size={13} />
                      {testResult.available ? (
                        t('welcome.probeOk', { seconds: (testResult.elapsedMs / 1000).toFixed(1) })
                      ) : (
                        <span className="onb-status-text">
                          {t('welcome.probeNotPassed')}{testResult.detail === '' ? '' : ` · ${testResult.detail}`}
                        </span>
                      )}
                    </span>
                  )}
                  <span className="sp" />
                  <button
                    type="button"
                    className="btn pri"
                    disabled={disabled || modelReady}
                    onClick={() => void saveDefault()}
                    data-testid="onboard-provider-save"
                  >
                    {savingDefault ? t('welcome.savingVerifying') : t('welcome.saveAsDefault')}
                  </button>
                </div>
                {modelError !== null && <ErrorRow text={modelError} testId="onboard-model-error" />}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="row onb-step" data-testid="onboard-step-project">
          <span className="onb-glyph">
            <StateGlyph kind={projectGlyph} size={16} />
          </span>
          <div className="col sp onb-body">
            <div className="row onb-title">
              <span className="b6 t16">{t('welcome.projectStep')}</span>
              {project !== null && (
                <span className="row t12 c-ok" data-testid="onboard-project-ready">
                  <StateGlyph kind="done" size={12} />
                  {t('welcome.projectAdded')}
                </span>
              )}
            </div>
            <span className="t13 f2">{t('welcome.projectIntro')}</span>

            {project !== null ? (
              <div className="card onb-done">
                <StateGlyph kind="done" size={14} />
                <div className="col onb-done-main">
                  <span className="b5 ell">{baseName(project.realPath)}</span>
                  <span className="mono t11 f3 ell">{project.realPath}</span>
                </div>
                <span className="sp" />
                <span className="t12 f3" data-testid="onboard-project-next">
                  {modelReady || entering ? t('welcome.entering') : t('welcome.finishModelFirst')}
                </span>
              </div>
            ) : (
              <>
                <div className="onb-project-row">
                  <div className="fld onb-fld onb-path">
                    <input
                      className="onb-input mono"
                      value={projectPath}
                      disabled={projectBusy || entering}
                      placeholder={t('welcome.projectPathPlaceholder')}
                      autoComplete="off"
                      spellCheck={false}
                      onChange={(event) => setProjectPath(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                          event.preventDefault();
                          void addProject();
                        }
                      }}
                      data-testid="onboard-project-path"
                    />
                  </div>
                  <button
                    type="button"
                    className="btn"
                    disabled={browseBusy || projectBusy || entering}
                    onClick={() => void openBrowser(projectPath.trim() === '' ? undefined : projectPath.trim())}
                    data-testid="onboard-project-browse"
                  >
                    {browseBusy ? t('common.reading') : t('common.browse')}
                  </button>
                  <button
                    type="button"
                    className="btn pri"
                    disabled={projectBusy || entering || browseBusy}
                    onClick={() => void addProject()}
                    data-testid="onboard-project-add"
                  >
                    {projectBusy ? t('welcome.adding') : t('welcome.addProject')}
                  </button>
                </div>
                {browseError !== null && <ErrorRow text={browseError} testId="onboard-browse-error" />}
                {browse !== null && (
                  <div
                    className="onb-picker"
                    ref={pickerRef}
                    tabIndex={-1}
                    role="group"
                    aria-label={t('welcome.chooseDirectory')}
                    onKeyDown={(event) => {
                      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                      event.preventDefault();
                      const buttons = Array.from(
                        pickerRef.current?.querySelectorAll<HTMLButtonElement>('button[data-dir]') ?? [],
                      );
                      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
                      const next =
                        event.key === 'ArrowDown'
                          ? Math.min(index + 1, buttons.length - 1)
                          : Math.max(index - 1, 0);
                      buttons[next]?.focus();
                    }}
                    data-testid="onboard-dir-picker"
                  >
                    <div className="row">
                      <span className="mono onb-picker-path ell sp">{browse.path}</span>
                      <button
                        type="button"
                        className="btn sm"
                        disabled={browseBusy || browse.parent === null}
                        onClick={() => void openBrowser(browse.parent ?? undefined)}
                        data-testid="onboard-dir-up"
                      >
                        {t('common.up')}
                      </button>
                    </div>
                    <div className="onb-dirs">
                      {browse.directories.length === 0 && (
                        <span className="t12 f3 onb-dir-empty">{t('welcome.noSubdirectories')}</span>
                      )}
                      {browse.directories.map((child) => (
                        <button
                          key={child}
                          type="button"
                          className="onb-dir"
                          data-dir=""
                          disabled={browseBusy}
                          onClick={() => enterDirectory(browse, child)}
                        >
                          <Icon name="folder" size={13} />
                          <span className="mono ell">{child}</span>
                        </button>
                      ))}
                    </div>
                    <div className="row">
                      <button
                        type="button"
                        className="btn gh sm"
                        onClick={closeBrowser}
                        data-testid="onboard-dir-back"
                      >
                        {t('common.back')}
                      </button>
                      <span className="sp" />
                      <button
                        type="button"
                        className="btn pri sm"
                        disabled={browseBusy}
                        onClick={() => {
                          setProjectPath(browse.path);
                          closeBrowser();
                        }}
                        data-testid="onboard-dir-use"
                      >
                        {t('welcome.useDirectory')}
                      </button>
                    </div>
                  </div>
                )}
                <span className="t12 f3">
                  {t('welcome.projectFooter')}
                </span>
                {projectError !== null && <ErrorRow text={projectError} testId="onboard-project-error" />}
              </>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

import { useEffect, useRef, useState, type JSX } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import type { UploadedAttachment } from '../data/rpc';
import { Icon } from '../design/Icon';

const MAX_ATTACHMENTS = 6;
const ACCEPT = [
  'image/png', 'image/jpeg', 'image/webp', 'image/gif',
  'application/pdf', '.docx', '.pptx', '.xlsx', '.odt', '.ods', '.odp', '.rtf', '.epub',
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.jsonl', '.yaml', '.yml', '.xml',
  '.html', '.css', '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.py', '.java', '.go',
  '.rs', '.rb', '.php', '.sh', '.sql', '.toml', '.ini', '.log', '.tex',
].join(',');

export interface ComposerProps {
  readonly busy: 'idle' | 'queued' | 'processing' | 'stopping';
  readonly disabled: boolean;
  readonly seed?: string | null;
  readonly onSeed?: (inserted: boolean) => void;
  readonly onSubmit: (text: string, attachments: readonly UploadedAttachment[]) => Promise<void>;
  readonly onUpload: (file: File) => Promise<UploadedAttachment>;
  readonly onStop: () => Promise<void>;
}

export function Composer({ busy, disabled, seed, onSeed, onSubmit, onUpload, onStop }: ComposerProps): JSX.Element {
  const { t } = useI18n();


  const [draft, setDraft] = useState('');
  const [attachments, setAttachments] = useState<readonly UploadedAttachment[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const inFlight = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const lastSeed = useRef<string | null>(null);

  useEffect(() => {
    if (seed === null || seed === undefined || seed === lastSeed.current) return;
    const inserted = draft.trim() === '';
    if (inserted) {
      lastSeed.current = seed;
      setDraft(seed);
      textRef.current?.focus();
    }
    onSeed?.(inserted);
  }, [seed, draft, onSeed]);

  const addFiles = async (files: readonly File[] | null): Promise<void> => {
    if (files === null || files.length === 0) return;
    setUploadError(null);
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        if (attachments.length >= MAX_ATTACHMENTS) {
          setUploadError(t('chat.composer.maxAttachments', { count: MAX_ATTACHMENTS }));
          break;
        }
        try {
          const stored = await onUpload(file);
          setAttachments((current) => current.length >= MAX_ATTACHMENTS ? current : [...current, stored]);
        } catch (error) {
          setUploadError(error instanceof Error ? error.message : String(error));
          break;
        }
      }
    } finally {
      setUploading(false);
      if (inputRef.current !== null) inputRef.current.value = '';
    }
  };

  const send = async (): Promise<void> => {
    const text = draft.trim();
    if ((text === '' && attachments.length === 0) || inFlight.current || disabled) return;
    inFlight.current = true;
    setSending(true);
    try {
      await onSubmit(text, attachments);
      setDraft('');
      setAttachments([]);
      setUploadError(null);
    } catch {
      // The caller surfaces the reason; keeping the draft is the point.
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  const canStop = busy === 'processing' || busy === 'queued' || busy === 'stopping';
  const placeholder = busy === 'processing'
    ? t('chat.composer.placeholderProcessing')
    : busy === 'queued'
      ? t('chat.composer.placeholderQueued')
      : t('chat.composer.placeholderIdle');

  return (
    <form
      className="comp"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        void addFiles([...event.dataTransfer.files]);
      }}
    >
      {attachments.length > 0 && (
        <div className="comp-attachments" data-testid="v6-attachments">
          {attachments.map((attachment) => (
            <span key={attachment.id} className={attachment.kind === 'image' ? 'comp-thumb' : 'comp-file'} data-testid="v6-attachment">
              {attachment.kind === 'image' ? <img src={attachment.url} alt={attachment.name} /> : <span className="mono t11">{attachment.name}</span>}
              <button type="button" aria-label={t('chat.composer.removeAttachment')} title={t('chat.composer.removeAttachment')} onClick={() => setAttachments((current) => current.filter((item) => item.id !== attachment.id))}>×</button>
            </span>
          ))}
        </div>
      )}
      <textarea
        ref={textRef}
        className="comp-text"
        rows={2}
        aria-label={t('chat.composer.aria')}
        placeholder={placeholder}
        value={draft}
        disabled={disabled || sending}
        data-testid="composer"
        onChange={(event) => setDraft(event.target.value)}
        onPaste={(event) => {
          const files: File[] = [];
          for (let index = 0; index < event.clipboardData.items.length; index += 1) {
            const item = event.clipboardData.items[index];
            if (item !== undefined && item.kind === 'file') {
              const file = item.getAsFile();
              if (file !== null) files.push(file);
            }
          }
          if (files.length > 0) {
            event.preventDefault();
            void addFiles(files);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void send();
          }
        }}
      />
      {uploadError !== null && <div className="err t11">{uploadError}</div>}
      <div className="row" style={{ gap: 8 }}>
        <input ref={inputRef} type="file" accept={ACCEPT} multiple hidden onChange={(event) => void addFiles(event.target.files === null ? null : [...event.target.files])} />
        <button type="button" className="btn gh ic sm" aria-label={t('chat.composer.addAttachment')} title={t('chat.composer.addAttachment')} disabled={uploading} onClick={() => inputRef.current?.click()}>
          <Icon name="attach" size={15} />
        </button>
        <span className="t12 f3 sp ell">{t('chat.composer.hint')}</span>
        {canStop && (
          <button
            type="button"
            className="btn sm"
            disabled={stopping}
            data-testid="composer-stop"
            onClick={() => {
              setStopping(true);
              void onStop().finally(() => setStopping(false));
            }}
          >
            <Icon name="stop" size={13} />
            {stopping || busy === 'stopping' ? t('chat.composer.stopping') : t('chat.composer.stop')}
          </button>
        )}
        <button type="submit" className="btn pri sm" disabled={busy === 'processing' || busy === 'stopping' ? false : disabled || sending || (draft.trim() === '' && attachments.length === 0)} data-testid="composer-send">
          {busy === 'processing' || busy === 'stopping' ? t('chat.composer.queueSend') : t('chat.composer.send')}
        </button>
      </div>
    </form>
  );
}

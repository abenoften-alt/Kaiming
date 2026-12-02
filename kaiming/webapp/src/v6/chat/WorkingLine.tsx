import type { JSX } from 'react';
import type { SessionActivity } from '../data/stream';
import { StateGlyph } from '../design/Icon';
import { useI18n } from '../i18n/I18nProvider';

/**
 * One line for the whole turn, not only the gaps between messages. The old transcript hid it while
 * an assistant message was streaming, which is exactly when work is happening.
 */
export function WorkingLine({ busy, subject = 'chief' }: { readonly busy: SessionActivity; readonly subject?: 'chief' | 'member' }): JSX.Element | null {
  const { t } = useI18n();
  if (busy === 'idle') return null;
  const stopping = busy === 'stopping';
  const queued = busy === 'queued';
  return (
    <div
      className={`working${stopping ? ' still' : ''}`}
      role="status"
      aria-live="polite"
      data-testid={subject === 'member' ? 'v6-member-working' : 'v6-chief-working'}
    >
      {queued ? (
        <StateGlyph kind="wait" size={12} />
      ) : (
        <span className={`dots${stopping ? ' still' : ''}`} aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      )}
      <span className="b5">
        {queued ? t('chat.working.queued') : stopping ? t('chat.working.stopping') : subject === 'member' ? t('chat.working.memberRunning') : t('chat.working.chiefRunning')}
      </span>
      <span className="working-hint">
        {queued ? t('chat.working.queuedHint') : stopping ? t('chat.working.stoppingHint') : t('chat.working.hint')}
      </span>
    </div>
  );
}

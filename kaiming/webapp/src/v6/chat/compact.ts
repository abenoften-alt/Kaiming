import type { CompactionResult } from '../data/useSession';
import type { Translate } from '../i18n/I18nProvider';

/** Counts are read at a glance: 1.2M and 100k, never 1200000. */
export function tokenShort(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `${Math.round(value / 1000)}k`;
  return String(value);
}

/** One user-facing sentence for every `session.compact` status; no raw enum leaks into the UI. */
export function compactOutcome(result: CompactionResult, t: Translate): string {
  switch (result.status) {
    case 'compacted': {
      const before = result.tokensBefore === undefined ? '?' : tokenShort(result.tokensBefore);
      const after = result.estimatedTokensAfter === undefined || result.estimatedTokensAfter === null
        ? '?'
        : tokenShort(result.estimatedTokensAfter);
      return t('chat.compact.done', { before, after });
    }
    case 'nothing': return t('chat.compact.nothing');
    case 'busy': return t('chat.compact.busy');
    case 'recovery': return t('chat.compact.recovery');
    case 'unavailable': return t('chat.compact.unavailable');
    case 'failed': return t('chat.compact.failed', { reason: result.detail ?? t('chat.compact.unknownReason') });
  }
}

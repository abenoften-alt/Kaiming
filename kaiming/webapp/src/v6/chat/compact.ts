import type { CompactionResult } from '../data/useSession';

/** Counts are read at a glance: 1.2M and 100k, never 1200000. */
export function tokenShort(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `${Math.round(value / 1000)}k`;
  return String(value);
}

/** One user-facing sentence for every `session.compact` status; no raw enum leaks into the UI. */
export function compactOutcome(result: CompactionResult): string {
  switch (result.status) {
    case 'compacted': {
      const before = result.tokensBefore === undefined ? '?' : tokenShort(result.tokensBefore);
      const after = result.estimatedTokensAfter === undefined || result.estimatedTokensAfter === null
        ? '?'
        : tokenShort(result.estimatedTokensAfter);
      return `已压缩：${before} → ${after}`;
    }
    case 'nothing': return '没有可压缩的内容';
    case 'busy': return '会话正在运行，稍后再压缩';
    case 'recovery': return '会话正在恢复，稍后再压缩';
    case 'unavailable': return '当前进程没有这个会话实例';
    case 'failed': return `压缩失败：${result.detail ?? '未知原因'}`;
  }
}

import { describe, expect, it } from 'vitest';
import { compactOutcome, tokenShort } from '../src/v6/chat/compact';

describe('v6 manual compaction outcomes', () => {
  it('turns token counts into readable figures', () => {
    expect(tokenShort(999)).toBe('999');
    expect(tokenShort(1_200_000)).toBe('1.2M');
    expect(tokenShort(480_000)).toBe('480k');
  });

  it('explains every server status without leaking enum names', () => {
    expect(compactOutcome({ status: 'compacted', tokensBefore: 1_200_000, estimatedTokensAfter: 480_000 })).toBe('已压缩：1.2M → 480k');
    expect(compactOutcome({ status: 'compacted', tokensBefore: 42, estimatedTokensAfter: null })).toBe('已压缩：42 → ?');
    expect(compactOutcome({ status: 'nothing' })).toBe('没有可压缩的内容');
    expect(compactOutcome({ status: 'busy' })).toBe('会话正在运行，稍后再压缩');
    expect(compactOutcome({ status: 'recovery' })).toBe('会话正在恢复，稍后再压缩');
    expect(compactOutcome({ status: 'unavailable' })).toBe('当前进程没有这个会话实例');
    expect(compactOutcome({ status: 'failed', detail: 'summary failed' })).toBe('压缩失败：summary failed');
    expect(compactOutcome({ status: 'failed' })).toBe('压缩失败：未知原因');
  });
});

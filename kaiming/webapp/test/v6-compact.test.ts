import { describe, expect, it } from 'vitest';
import { compactOutcome, tokenShort } from '../src/v6/chat/compact';
import { CATALOG, format } from '../src/v6/i18n/catalog';
import type { Translate } from '../src/v6/i18n/I18nProvider';

const zh: Translate = (key, values) => format(CATALOG['zh-CN'][key], values);
const en: Translate = (key, values) => format(CATALOG.en[key], values);

describe('v6 manual compaction outcomes', () => {
  it('turns token counts into readable figures', () => {
    expect(tokenShort(999)).toBe('999');
    expect(tokenShort(1_200_000)).toBe('1.2M');
    expect(tokenShort(480_000)).toBe('480k');
  });

  it('explains every server status without leaking enum names', () => {
    expect(compactOutcome({ status: 'compacted', tokensBefore: 1_200_000, estimatedTokensAfter: 480_000 }, zh)).toBe('已压缩：1.2M → 480k');
    expect(compactOutcome({ status: 'compacted', tokensBefore: 42, estimatedTokensAfter: null }, zh)).toBe('已压缩：42 → ?');
    expect(compactOutcome({ status: 'nothing' }, zh)).toBe('没有可压缩的内容');
    expect(compactOutcome({ status: 'busy' }, zh)).toBe('会话正在运行，稍后再压缩');
    expect(compactOutcome({ status: 'recovery' }, zh)).toBe('会话正在恢复，稍后再压缩');
    expect(compactOutcome({ status: 'unavailable' }, zh)).toBe('当前进程没有这个会话实例');
    expect(compactOutcome({ status: 'failed', detail: 'summary failed' }, zh)).toBe('压缩失败：summary failed');
    expect(compactOutcome({ status: 'failed' }, zh)).toBe('压缩失败：未知原因');
  });

  it('follows the active locale instead of a baked-in language', () => {
    expect(compactOutcome({ status: 'compacted', tokensBefore: 1_200_000, estimatedTokensAfter: 480_000 }, en)).toBe('Compacted: 1.2M → 480k');
    expect(compactOutcome({ status: 'nothing' }, en)).toBe('Nothing to compact');
    expect(compactOutcome({ status: 'busy' }, en)).toBe('The session is running; compact later');
    expect(compactOutcome({ status: 'failed' }, en)).toBe('Compaction failed: unknown reason');
  });
});

import { describe, expect, it } from 'vitest';
import { phaseLabel, sessionStatusLine, taskStatusLabel } from '../src/v6/chat/labels';
import { CATALOG, format } from '../src/v6/i18n/catalog';
import type { Translate } from '../src/v6/i18n/I18nProvider';

const en: Translate = (key, values) => format(CATALOG.en[key], values);
const zh: Translate = (key, values) => format(CATALOG['zh-CN'][key], values);

describe('v6 chat labels resolve through the active locale', () => {
  it('names phases and task statuses in both languages', () => {
    expect(phaseLabel('develop', en)).toBe('Develop');
    expect(phaseLabel('develop', zh)).toBe('开发');
    expect(phaseLabel('settle', en)).toBe('Settle');
    expect(taskStatusLabel('waiting', en)).toBe('Waiting for an answer');
    expect(taskStatusLabel('waiting', zh)).toBe('等你回答');
    expect(taskStatusLabel('cancelled', en)).toBe('Cancelled');
  });

  it('keeps an unknown phase as the server id instead of inventing copy', () => {
    expect(phaseLabel('bespoke', en)).toBe('bespoke');
    expect(taskStatusLabel('bespoke', zh)).toBe('bespoke');
  });

  it('writes the session line with facts plus the localized status', () => {
    expect(sessionStatusLine({ taskId: 't-1', phase: 'review', status: 'active' }, null, en)).toBe('t-1 Review · Running');
    expect(sessionStatusLine({ taskId: 't-1', phase: 'review', status: 'active' }, null, zh)).toBe('t-1 审核 · 进行中');
    expect(sessionStatusLine(null, 'mcp', en)).toBe('External');
    expect(sessionStatusLine(null, null, zh)).toBe('讨论');
  });
});

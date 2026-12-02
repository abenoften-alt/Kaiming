import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkCatalog, diffCatalogs, format } from '../src/v6/i18n/catalog';
import { detectLocale, storedLocale } from '../src/v6/i18n/I18nProvider';

describe('v6 catalog', () => {
  it('has the same key set in both languages', () => {
    expect(checkCatalog()).toEqual({ missing: [], extra: [] });
  });

  it('substitutes every known placeholder and leaves unknown names visible', () => {
    expect(format('{count} running in {mode}', { count: 3, mode: 'strict' })).toBe('3 running in strict');
    expect(format('{count} running', { other: 1 })).toBe('{count} running');
  });

  it('negative control: reports a missing and an extra key instead of passing', () => {
    expect(diffCatalogs({ 'a.one': 'One', 'a.missing': 'Missing' }, { 'a.one': '一', 'a.extra': '多' })).toEqual({
      missing: ['a.missing'],
      extra: ['a.extra'],
    });
  });
});

describe('v6 locale preference', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('detects Chinese scripts and falls back to English for everything else', () => {
    vi.stubGlobal('navigator', { languages: ['zh-Hant-TW'], language: 'zh-Hant-TW' });
    expect(detectLocale()).toBe('zh-CN');
    vi.stubGlobal('navigator', { languages: ['fr-FR'], language: 'fr-FR' });
    expect(detectLocale()).toBe('en');
  });

  it('prefers a stored supported locale, ignores invalid values and survives a blocked store', () => {
    vi.stubGlobal('navigator', { languages: ['en-US'], language: 'en-US' });
    vi.stubGlobal('localStorage', { getItem: () => 'zh-CN' });
    expect(storedLocale()).toBe('zh-CN');
    vi.stubGlobal('localStorage', { getItem: () => 'bogus' });
    expect(storedLocale()).toBe('en');
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('SecurityError'); } });
    expect(storedLocale()).toBe('en');
  });
});

/**
 * v6 interface catalog. Both languages are TypeScript literals so the key sets are comparable
 * at build time; the modules keep a page owner from turning one file into a merge bottleneck.
 *
 * Only user-visible copy belongs here. Project names, paths, model ids, Task/branch identifiers,
 * server error text and file bytes are facts and stay exactly as received.
 */
import { commonEn, commonZh } from './messages/common';
import { shellEn, shellZh } from './messages/shell';
import { chatEn, chatZh } from './messages/chat';
import { pagesEn, pagesZh } from './messages/pages';
import { settingsEn, settingsZh } from './messages/settings';

export type Locale = 'en' | 'zh-CN';

export const LOCALES: readonly Locale[] = ['en', 'zh-CN'];

export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'English',
  'zh-CN': '简体中文',
};

const en = {
  ...commonEn,
  ...shellEn,
  ...chatEn,
  ...pagesEn,
  ...settingsEn,
};

const zhCN = {
  ...commonZh,
  ...shellZh,
  ...chatZh,
  ...pagesZh,
  ...settingsZh,
};

export type MessageKey = keyof typeof en;

export const CATALOG: Record<Locale, Record<MessageKey, string>> = {
  en,
  'zh-CN': zhCN,
};

export const MESSAGE_KEYS = Object.keys(en) as MessageKey[];

export function format(template: string, values?: Record<string, string | number>): string {
  if (values === undefined) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : whole,
  );
}

export function diffCatalogs(enCatalog: Record<string, string>, zhCatalog: Record<string, string>): { missing: string[]; extra: string[] } {
  const enKeys = new Set(Object.keys(enCatalog));
  const zhKeys = new Set(Object.keys(zhCatalog));
  return {
    missing: [...enKeys].filter((key) => !zhKeys.has(key)),
    extra: [...zhKeys].filter((key) => !enKeys.has(key)),
  };
}

/** Build-time guard: both languages must describe exactly the same keys. */
export function checkCatalog(): { missing: string[]; extra: string[] } {
  return diffCatalogs(en, zhCN);
}

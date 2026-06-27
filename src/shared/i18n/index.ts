import { enUS } from './locales/en-US';
import { zhCN } from './locales/zh-CN';
import { zhTW } from './locales/zh-TW';

export type Locale = 'zh-CN' | 'zh-TW' | 'en-US';

type MessageKey = string;
type MessageTree = { readonly [key: string]: string | MessageTree };

const LOCALE_KEY = 'w.locale';
const DEFAULT_LOCALE: Locale = 'en-US';

const resources: Record<Locale, MessageTree> = {
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  'en-US': enUS,
};

let activeLocale: Locale = DEFAULT_LOCALE;

function isSupportedLocale(value: string | null | undefined): value is Locale {
  return value === 'en-US' || value === 'zh-CN' || value === 'zh-TW';
}

function readNavigatorLanguage(): string | undefined {
  return typeof navigator === 'undefined' ? undefined : navigator.language;
}

export function normalizeLocale(value: string | null | undefined): Locale {
  return isSupportedLocale(value) ? value : DEFAULT_LOCALE;
}

export function resolveNavigatorLocale(language: string | null | undefined = readNavigatorLanguage()): Locale {
  return normalizeLocale(language);
}

export function getStoredLocale(
  storage: Pick<Storage, 'getItem'> = localStorage,
  navigatorLanguage: string | null | undefined = readNavigatorLanguage(),
): Locale {
  const storedLocale = storage.getItem(LOCALE_KEY);
  if (isSupportedLocale(storedLocale)) return storedLocale;
  return storedLocale == null ? resolveNavigatorLocale(navigatorLanguage) : DEFAULT_LOCALE;
}

export function setLocale(locale: Locale, storage: Pick<Storage, 'setItem'> = localStorage) {
  activeLocale = locale;
  storage.setItem(LOCALE_KEY, locale);
}

export function getLocale(): Locale {
  return activeLocale;
}

export function initLocale(storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): Locale {
  activeLocale = getStoredLocale(storage);
  return activeLocale;
}

function readPath(source: unknown, key: MessageKey): string | undefined {
  return key.split('.').reduce<unknown>((current, part) => {
    if (!current || typeof current !== 'object') return undefined;
    return (current as Record<string, unknown>)[part];
  }, source) as string | undefined;
}

function interpolate(message: string, params?: Record<string, string | number>): string {
  if (!params) return message;
  return message.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(params[key] ?? ''));
}

export function t(key: MessageKey, params?: Record<string, string | number>, locale = activeLocale): string {
  // 翻译缺失时回退到中文，再回退到 key，避免界面出现空白。
  const message = readPath(resources[locale], key) ?? readPath(resources['zh-CN'], key) ?? key;
  return interpolate(message, params);
}

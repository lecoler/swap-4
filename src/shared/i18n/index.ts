import { clearLocaleMessages, getLocaleMessage, setLocaleMessages } from './message-store';
import { clearLocaleLoaderStateForTests, markLocaleMessagesLoadedForTests } from './locale-loader';
import type { Locale, LocaleMessages } from './types';
import { readUserPreferences, setUserPreference } from '../preferences/user-preferences';

type MessageKey = string;

const DEFAULT_LOCALE: Locale = 'en-US';

let activeLocale: Locale = DEFAULT_LOCALE;

export type { Locale, LocaleMessages };

export function isSupportedLocale(value: string | null | undefined): value is Locale {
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
  const storedLocale = readUserPreferences(storage).appearance.locale;
  if (isSupportedLocale(storedLocale)) return storedLocale;
  return storedLocale == null ? resolveNavigatorLocale(navigatorLanguage) : DEFAULT_LOCALE;
}

export function setLocale(locale: Locale, storage: Pick<Storage, 'setItem'> & Partial<Pick<Storage, 'getItem'>> = localStorage) {
  activeLocale = locale;
  setUserPreference('appearance', 'locale', locale, storage);
}

export function getLocale(): Locale {
  return activeLocale;
}

export function initLocale(storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): Locale {
  activeLocale = getStoredLocale(storage);
  return activeLocale;
}

function interpolate(message: string, params?: Record<string, string | number>): string {
  if (!params) return message;
  return message.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(params[key] ?? ''));
}

export function t(key: MessageKey, params?: Record<string, string | number>, locale = activeLocale): string {
  const message = getLocaleMessage(locale, key) ?? key;
  return interpolate(message, params);
}

export function setLocaleMessagesForTests(locale: Locale, messages: LocaleMessages): void {
  setLocaleMessages(locale, messages);
  markLocaleMessagesLoadedForTests(locale);
}

export function clearLoadedLocaleMessagesForTests(): void {
  clearLocaleMessages();
  clearLocaleLoaderStateForTests();
}

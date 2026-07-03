import type { Locale, LocaleMessages } from './types';

const loadedMessages: Partial<Record<Locale, LocaleMessages>> = {};

export function getLocaleMessage(locale: Locale, key: string): string | undefined {
  return loadedMessages[locale]?.[key];
}

export function setLocaleMessages(locale: Locale, messages: LocaleMessages): void {
  loadedMessages[locale] = {
    ...loadedMessages[locale],
    ...messages,
  };
}

export function clearLocaleMessages(): void {
  for (const locale of Object.keys(loadedMessages) as Locale[]) {
    delete loadedMessages[locale];
  }
}

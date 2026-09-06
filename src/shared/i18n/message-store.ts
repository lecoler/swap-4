import type { Locale, LocaleMessages } from './types';
import { localeMessageKey } from './message-key';

const loadedMessages: Partial<Record<Locale, LocaleMessages>> = {};

export function getLocaleMessage(locale: Locale, key: string): string | undefined {
  const messages = loadedMessages[locale];
  if (!messages) return undefined;
  return messages[import.meta.env.PROD ? localeMessageKey(key) : key];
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

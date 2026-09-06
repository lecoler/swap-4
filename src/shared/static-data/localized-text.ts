import type { Locale } from '../i18n';
import { readNonEmptyText } from './content-fields';
import type { StaticAnnouncement, StaticTokenRankingItem } from './types';

export function resolveStaticLocalizedText(text: unknown, locale: Locale): string {
  const messages = text && typeof text === 'object' && !Array.isArray(text)
    ? text as Record<string, unknown>
    : undefined;
  return readNonEmptyText(messages?.[locale])
    ?? readNonEmptyText(messages?.['en-US'])
    ?? '';
}

export function resolveTokenRankingDescription(
  item: StaticTokenRankingItem,
  locale: Locale,
): string {
  return resolveStaticLocalizedText(item.descriptionI18n, locale)
    || readNonEmptyText(item.description)
    || '';
}

export function resolveAnnouncementContent(
  item: StaticAnnouncement,
  locale: Locale,
): string {
  return resolveStaticLocalizedText(item.contentI18n, locale)
    || readNonEmptyText(item.content)
    || '';
}

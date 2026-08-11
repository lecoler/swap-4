import type { Locale } from '../i18n';
import type { StaticAnnouncement, StaticTokenRankingItem } from './types';

function readNonEmptyText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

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
  return readNonEmptyText(item.description)
    ?? resolveStaticLocalizedText(item.descriptionI18n, locale);
}

export function resolveAnnouncementContent(
  item: StaticAnnouncement,
  locale: Locale,
): string {
  return typeof item.content === 'string'
    ? item.content
    : resolveStaticLocalizedText(item.contentI18n, locale);
}

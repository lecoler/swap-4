import { describe, expect, it } from 'vitest';
import type { StaticResourceEntry } from '../../src/shared/static-data';
import {
  parseTokenRankingPayload,
  resolveAnnouncementContent,
  resolveStaticLocalizedText,
  resolveTokenRankingDescription,
} from '../../src/shared/static-data';
import { parseAnnouncementsPayload } from '../../src/shared/static-data/announcement-schema';

const VERSION = '2026-08-11.i18n.1';
const HASH = 'a'.repeat(64);

function rankingEntry(): StaticResourceEntry {
  return {
    version: VERSION,
    hash: HASH,
    url: `/data/token-ranking/56.${HASH}.json`,
  };
}

function announcementEntry(): StaticResourceEntry {
  return {
    version: VERSION,
    hash: HASH,
    url: `/data/announcements/${HASH}.json`,
  };
}

function rankingItem() {
  return {
    address: '0x55d398326f99059ff775485246999027b3197955',
    logoUrl: `/data/token-icons/56/${'b'.repeat(64)}.png`,
    symbol: 'USDT',
    status: 'launched',
    visible: true,
    isInternal: false,
    twitterUrls: [],
    telegramUrls: [],
    qqGroups: [],
    otherUrls: [],
  };
}

describe('static localized text', () => {
  it.each([undefined, 1, 2, 99])('uses text fields independently of schemaVersion %s', (schemaVersion) => {
    const payload = {
      schemaVersion, version: VERSION, updatedAt: '2026-08-11T08:00:00Z', futureMetadata: true,
      announcements: [{ id: '1784687400000', publishedAt: '2026/07/22 10:30',
        content: 'Plain fallback', contentI18n: { 'en-US': 'English', 'zh-CN': '中文' }, futureField: true }],
    };
    const item = parseAnnouncementsPayload(payload, { entry: announcementEntry() }).announcements[0]!;
    expect(resolveAnnouncementContent(item, 'zh-CN')).toBe('中文');
    expect(resolveAnnouncementContent(item, 'ja-JP')).toBe('English');
    expect(resolveAnnouncementContent({ ...item, contentI18n: {} }, 'ja-JP')).toBe('Plain fallback');
    const ranking = parseTokenRankingPayload({
      schemaVersion, version: VERSION, updatedAt: payload.updatedAt, chainId: 56,
      items: [{ ...rankingItem(), descriptionI18n: { 'en-US': 'English' }, futureField: true }],
      futureMetadata: true,
    }, { chainId: 56, entry: rankingEntry() });
    expect(resolveTokenRankingDescription(ranking.items[0]!, 'zh-CN')).toBe('English');
    expect(parseTokenRankingPayload({ ...ranking, items: [] }, { chainId: 56, entry: rankingEntry() }).items).toEqual([]);
  });

  it('resolves the current locale, then English, then an empty string', () => {
    const text = {
      'en-US': 'English copy',
      'ko-KR': '한국어 문구',
      'ja-JP': '   ',
      'future-locale': 123,
    };

    expect(resolveStaticLocalizedText(text, 'ko-KR')).toBe('한국어 문구');
    expect(resolveStaticLocalizedText(text, 'ja-JP')).toBe('English copy');
    expect(resolveStaticLocalizedText({ 'ko-KR': 1, 'en-US': null }, 'ko-KR')).toBe('');
    expect(resolveStaticLocalizedText('not-an-object', 'en-US')).toBe('');
  });

  it('parses tolerant ranking text fields without weakening core item validation', () => {
    const parsed = parseTokenRankingPayload({
      schemaVersion: 2,
      defaultLocale: 'unexpected-locale',
      chainId: 56,
      version: VERSION,
      updatedAt: '2026-08-11T08:00:00Z',
      items: [{
        ...rankingItem(),
        description: 'ignored legacy text',
        descriptionI18n: {
          'en-US': 'English ranking description',
          'ko-KR': '한국어 순위 설명',
          'future-locale': { retained: true },
        },
      }],
    }, { chainId: 56, entry: rankingEntry() });

    const item = parsed.items[0]!;
    expect(parsed.schemaVersion).toBe(2);
    expect(item.description).toBe('ignored legacy text');
    expect(item.descriptionI18n?.['future-locale']).toBeUndefined();
    expect(resolveTokenRankingDescription(item, 'ko-KR')).toBe('한국어 순위 설명');
    expect(resolveTokenRankingDescription(item, 'ja-JP')).toBe('English ranking description');

    const missingText = parseTokenRankingPayload({
      schemaVersion: 2,
      chainId: 56,
      version: VERSION,
      updatedAt: '2026-08-11T08:00:00Z',
      items: [{ ...rankingItem(), descriptionI18n: ['invalid'] }],
    }, { chainId: 56, entry: rankingEntry() });
    expect(resolveTokenRankingDescription(missingText.items[0]!, 'zh-CN')).toBe('');

    expect(() => parseTokenRankingPayload({
      schemaVersion: 2,
      chainId: 56,
      version: VERSION,
      updatedAt: '2026-08-11T08:00:00Z',
      items: [{ ...rankingItem(), address: 'invalid' }],
    }, { chainId: 56, entry: rankingEntry() })).toThrow(/rankingItem.address/);
  });

  it('parses tolerant announcement text fields and keeps identity validation strict', () => {
    const parsed = parseAnnouncementsPayload({
      schemaVersion: 2,
      defaultLocale: null,
      version: VERSION,
      updatedAt: '2026-08-11T08:00:00Z',
      announcements: [{
        id: '1784687400000',
        content: 'ignored legacy content',
        contentI18n: {
          'en-US': 'English announcement',
          'ja-JP': '日本語のお知らせ',
          'future-locale': false,
        },
        publishedAt: '2026/07/22 10:30',
      }],
    }, { entry: announcementEntry() });

    const announcement = parsed.announcements[0]!;
    expect(parsed.schemaVersion).toBe(2);
    expect(announcement.content).toBe('ignored legacy content');
    expect(announcement.contentI18n?.['future-locale']).toBeUndefined();
    expect(resolveAnnouncementContent(announcement, 'ja-JP')).toBe('日本語のお知らせ');
    expect(resolveAnnouncementContent(announcement, 'zh-TW')).toBe('English announcement');

    const missingText = parseAnnouncementsPayload({
      schemaVersion: 2,
      version: VERSION,
      updatedAt: '2026-08-11T08:00:00Z',
      announcements: [{
        id: '1784687400000',
        contentI18n: 123,
        publishedAt: '2026/07/22 10:30',
      }],
    }, { entry: announcementEntry() });
    expect(resolveAnnouncementContent(missingText.announcements[0]!, 'zh-CN')).toBe('');

    expect(() => parseAnnouncementsPayload({
      schemaVersion: 2,
      version: VERSION,
      updatedAt: '2026-08-11T08:00:00Z',
      announcements: [{
        id: 'invalid',
        contentI18n: {},
        publishedAt: '2026/07/22 10:30',
      }],
    }, { entry: announcementEntry() })).toThrow(/announcement.id/);
  });
});

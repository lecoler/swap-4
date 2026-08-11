import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createStaticBannerClient,
  normalizeStaticDataBaseUrl,
  parseBannersPayload,
  parseStaticDataManifest,
  resolveStaticDataUrl,
  resolveRuntimeStaticDataBaseUrl,
  selectActiveBanners,
  sha256Hex,
} from '../../src/shared/static-data';
import { parseAnnouncementsPayload } from '../../src/shared/static-data/announcement-schema';

const VERSION = '2026-07-12.banner-test.1';

function readFixtureBytes(filePath: string): Buffer {
  return Buffer.from(readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n'), 'utf8');
}

function makeManifest(hash: string) {
  return {
    schemaVersion: 1 as const,
    revision: VERSION,
    updatedAt: '2026-07-12T11:00:00Z',
    resources: {
      tokenLists: {},
      tokenRankings: {},
      banners: {
        version: VERSION,
        hash,
        url: `/data/banners/${hash}.json`,
      },
    },
  };
}

function makeBanners() {
  return {
    schemaVersion: 1 as const,
    version: VERSION,
    updatedAt: '2026-07-12T11:00:00Z',
    banners: [{
      imageUrl: `/data/banner-images/${'a'.repeat(64)}.png`,
      visible: true,
      linkUrl: 'https://t.me/MuskSwapFinance',
    }],
  };
}

describe('static banner data', () => {
  it('supports safe same-origin root-relative base URLs', () => {
    expect(normalizeStaticDataBaseUrl('/testResources/')).toBe('/testResources');
    expect(normalizeStaticDataBaseUrl('/')).toBe('/');
    expect(resolveStaticDataUrl('/', '/manifest.json', 'https://app.example'))
      .toBe('https://app.example/manifest.json');
    expect(resolveStaticDataUrl('/testResources', '/manifest.json', 'https://app.example'))
      .toBe('https://app.example/testResources/manifest.json');
    expect(() => normalizeStaticDataBaseUrl('//evil.example')).toThrow();
    expect(() => normalizeStaticDataBaseUrl('/testResources?x=1')).toThrow();
    expect(() => normalizeStaticDataBaseUrl('/testResources/../data')).toThrow();
  });

  it('uses the current deployment origin in production', () => {
    const baseUrl = resolveRuntimeStaticDataBaseUrl({
      development: false,
      developmentBaseUrl: 'https://fixed-build-host.example',
    });

    expect(baseUrl).toBe('/');
    if (!baseUrl) throw new Error('Production static-data base URL is required');
    expect(resolveStaticDataUrl(baseUrl, '/manifest.json', 'https://app.muskswap.club'))
      .toBe('https://app.muskswap.club/manifest.json');
    expect(resolveStaticDataUrl(baseUrl, '/manifest.json', 'https://muskswap.club'))
      .toBe('https://muskswap.club/manifest.json');
  });

  it('keeps an explicit static-data override for local development only', () => {
    expect(resolveRuntimeStaticDataBaseUrl({
      development: true,
      developmentBaseUrl: '/testResources/',
    })).toBe('/testResources');
    expect(resolveRuntimeStaticDataBaseUrl({ development: true })).toBeUndefined();
  });

  it('strictly validates manifest and banner payload fields', () => {
    const hash = 'b'.repeat(64);
    const manifest = parseStaticDataManifest(makeManifest(hash));
    const payload = parseBannersPayload(makeBanners(), { entry: manifest.resources.banners });

    expect(payload.banners[0]?.linkUrl).toBe('https://t.me/MuskSwapFinance');
    expect(() => parseBannersPayload({ ...makeBanners(), banners: [{
      imageUrl: `/data/banner-images/${'a'.repeat(64)}.avif`,
      visible: true,
    }] }, { entry: manifest.resources.banners })).toThrow('banner.imageUrl is invalid');
    expect(() => parseBannersPayload({ ...makeBanners(), banners: [{
      imageUrl: `/data/banner-images/${'a'.repeat(64)}.png`,
      visible: true,
      linkUrl: 'javascript:alert(1)',
    }] }, { entry: manifest.resources.banners })).toThrow();
  });

  it('filters hidden and expired banners and resolves only image URLs to the data base', () => {
    const payload = {
      ...makeBanners(),
      banners: [
        ...makeBanners().banners,
        {
          imageUrl: `/data/banner-images/${'c'.repeat(64)}.png`,
          visible: true,
          expiresAt: '2026-07-12T10:59:59Z',
        },
      ],
    };

    const selected = selectActiveBanners(payload, {
      now: new Date('2026-07-12T11:00:00Z'),
      baseUrl: '/testResources',
      origin: 'https://app.example',
    });

    expect(selected).toEqual([expect.objectContaining({
      imageUrl: `https://app.example/testResources/data/banner-images/${'a'.repeat(64)}.png`,
      linkUrl: 'https://t.me/MuskSwapFinance',
    })]);
  });

  it('loads verified banner bytes and falls back to last-known-good cache', async () => {
    const bannerBytes = new TextEncoder().encode(JSON.stringify(makeBanners()));
    const hash = await sha256Hex(bannerBytes);
    const manifestBytes = new TextEncoder().encode(JSON.stringify(makeManifest(hash)));
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(manifestBytes, { status: 200 }))
      .mockResolvedValueOnce(new Response(bannerBytes, { status: 200 }));
    const storage = new Map<string, string>();
    const storageAdapter: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    };
    const client = createStaticBannerClient({
      baseUrl: '/testResources',
      fetcher,
      storage: storageAdapter,
      origin: 'https://app.example',
    });

    await expect(client.getBanners()).resolves.toMatchObject({ source: 'fresh', data: makeBanners() });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(storage.has('w.staticData.banners.v2')).toBe(true);

    const offlineClient = createStaticBannerClient({
      baseUrl: '/testResources',
      fetcher: vi.fn().mockRejectedValue(new Error('offline')),
      storage: storageAdapter,
      origin: 'https://app.example',
      retryDelaysMs: [],
    });
    await expect(offlineClient.getBanners()).resolves.toMatchObject({ source: 'stale', data: makeBanners() });
  });

  it('keeps complete content-addressed static-data JSON fixtures', async () => {
    const root = resolve(process.cwd(), 'tests/fixtures/static-data');
    const manifest = parseStaticDataManifest(JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8')) as unknown);
    const entries = [
      ...Object.values(manifest.resources.tokenLists),
      ...Object.values(manifest.resources.tokenRankings),
      manifest.resources.banners,
      ...(manifest.resources.announcements ? [manifest.resources.announcements] : []),
    ];
    for (const entry of entries) {
      const bytes = readFixtureBytes(resolve(root, entry.url.slice(1)));
      expect(await sha256Hex(bytes)).toBe(entry.hash);
    }

    const bannerEntry = manifest.resources.banners;
    const banners = parseBannersPayload(
      JSON.parse(readFileSync(resolve(root, bannerEntry.url.slice(1)), 'utf8')) as unknown,
      { entry: bannerEntry },
    );
    expect(banners.banners).toEqual([]);

    const announcementEntry = manifest.resources.announcements;
    expect(announcementEntry).toBeTruthy();
    if (!announcementEntry) throw new Error('announcement fixture entry is required');
    const announcements = parseAnnouncementsPayload(
      JSON.parse(readFileSync(resolve(root, announcementEntry.url.slice(1)), 'utf8')) as unknown,
      { entry: announcementEntry },
    );
    expect(announcements).toMatchObject({ schemaVersion: 2, defaultLocale: 'en-US' });
    expect(announcements.announcements).toHaveLength(5);
  });
});

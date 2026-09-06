import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  createStaticDataClient,
  parseStaticDataManifest,
  parseTokenListPayload,
  parseTokenRankingPayload,
  selectVisibleTokenRankings,
  sha256Hex,
} from '../../src/shared/static-data';
import { createMemoryStaticDataCache } from './static-data-cache-test-adapter';

function readFixtureBytes(filePath: string): Buffer {
  return Buffer.from(readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n'), 'utf8');
}

const VERSION = '2026-07-12.ranking-test.1';
const EVM_ADDRESS = '0x55d398326f99059ff775485246999027b3197955';
const SOLANA_ADDRESS = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';

function entry(chainId: number) {
  const hash = 'a'.repeat(64);
  return {
    version: VERSION,
    hash,
    url: `/data/token-ranking/${chainId}.${hash}.json`,
  };
}

function rankingItem(address = EVM_ADDRESS) {
  return {
    address,
    logoUrl: `/data/token-icons/56/${'b'.repeat(64)}.png`,
    symbol: 'USDT',
    status: 'launched' as const,
    description: 'Tether USD test ranking entry.',
    visible: true,
    isInternal: false,
    twitterUrls: ['https://x.com/tether_to'],
    telegramUrls: ['https://t.me/MuskSwapFinance'],
    qqGroups: ['1041887629'],
    otherUrls: ['https://example.com/token'],
  };
}

function rankingPayload(items = [rankingItem()]) {
  return {
    schemaVersion: 1 as const,
    chainId: 56,
    version: VERSION,
    updatedAt: '2026-07-12T12:00:00Z',
    items,
  };
}

describe('static token ranking data', () => {
  it('validates core ranking fields and ignores unknown optional fields', () => {
    expect(parseTokenRankingPayload(rankingPayload(), { chainId: 56, entry: entry(56) }))
      .toEqual(rankingPayload());

    expect(parseTokenRankingPayload({
      ...rankingPayload(),
      items: [{ ...rankingItem(), unknown: true }],
    }, { chainId: 56, entry: entry(56) })).toEqual(rankingPayload());
    expect(() => parseTokenRankingPayload({
      ...rankingPayload(),
      items: [{ ...rankingItem(), status: 'unknown' }],
    }, { chainId: 56, entry: entry(56) })).toThrow('rankingItem.status is invalid');
    expect(() => parseTokenRankingPayload({
      ...rankingPayload(),
      items: [{
        ...rankingItem(),
        logoUrl: `/data/token-icons/56/${'c'.repeat(64)}.avif`,
      }],
    }, { chainId: 56, entry: entry(56) })).toThrow('rankingItem.logoUrl is invalid');
    expect(() => parseTokenRankingPayload({
      ...rankingPayload(),
      items: [{ ...rankingItem(), telegramUrls: ['http://t.me/unsafe'] }],
    }, { chainId: 56, entry: entry(56) })).toThrow('rankingItem.telegramUrls is invalid');
    expect(() => parseTokenRankingPayload({
      ...rankingPayload(),
      items: [rankingItem(), rankingItem(`0x${EVM_ADDRESS.slice(2).toUpperCase()}`)],
    }, { chainId: 56, entry: entry(56) })).toThrow('duplicate addresses');
  });

  it('validates Solana mints and chain-scoped logo paths', () => {
    const payload = {
      ...rankingPayload(),
      chainId: -1,
      items: [{
        ...rankingItem(SOLANA_ADDRESS),
        logoUrl: `/data/token-icons/-1/${'c'.repeat(64)}.png`,
      }],
    };

    expect(parseTokenRankingPayload(payload, { chainId: -1, entry: entry(-1) }).items[0]?.address)
      .toBe(SOLANA_ADDRESS);
    expect(() => parseTokenRankingPayload({
      ...payload,
      items: [{ ...payload.items[0], logoUrl: `/data/token-icons/56/${'c'.repeat(64)}.png` }],
    }, { chainId: -1, entry: entry(-1) })).toThrow('rankingItem.logoUrl is invalid');
  });

  it('selects visible linked tokens in source order and resolves logo URLs', () => {
    const hidden = { ...rankingItem('0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d'), symbol: 'USDC', visible: false };
    const missing = { ...rankingItem('0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d'), symbol: 'USD1' };
    const payload = parseTokenRankingPayload(
      rankingPayload([rankingItem(), hidden, missing]),
      { chainId: 56, entry: entry(56) },
    );

    const selected = selectVisibleTokenRankings(payload, {
      visibleTokenAddresses: new Set([EVM_ADDRESS.toUpperCase()]),
      baseUrl: '/testResources',
      origin: 'https://app.example',
    });

    expect(selected).toEqual([expect.objectContaining({
      symbol: 'USDT',
      logoUrl: `https://app.example/testResources/data/token-icons/56/${'b'.repeat(64)}.png`,
    })]);
  });

  it('loads verified ranking bytes and reuses the chain-scoped cache', async () => {
    const payload = rankingPayload();
    const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
    const hash = await sha256Hex(payloadBytes);
    const manifest = {
      schemaVersion: 1 as const,
      revision: VERSION,
      updatedAt: '2026-07-12T12:00:00Z',
      resources: {
        tokenLists: {},
        tokenRankings: {
          '56': { version: VERSION, hash, url: `/data/token-ranking/56.${hash}.json` },
        },
        banners: { version: VERSION, hash: 'd'.repeat(64), url: `/data/banners/${'d'.repeat(64)}.json` },
      },
    };
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(manifest)))
      .mockResolvedValueOnce(new Response(payloadBytes));
    const values = new Map<string, string>();
    const storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    };
    const persistent = createMemoryStaticDataCache();
    const client = createStaticDataClient({
      baseUrl: '/testResources',
      origin: 'https://app.example',
      fetcher,
      storage,
      persistentCache: persistent.cache,
    });

    await expect(client.getTokenRanking(56)).resolves.toMatchObject({ source: 'fresh', data: payload, hash });
    expect(fetcher).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => {
      expect(persistent.values.get('token-ranking:56')).toMatchObject({ entry: { hash } });
    });
    expect(persistent.writes[persistent.writes.length - 1]?.options).toEqual({
      valueByteLength: payloadBytes.byteLength,
      activeKeys: ['token-ranking:56'],
      protectedKeys: ['token-list:56', 'token-ranking:56'],
    });

    const cachedClient = createStaticDataClient({
      baseUrl: '/testResources',
      origin: 'https://app.example',
      fetcher: vi.fn(),
      storage,
      persistentCache: persistent.cache,
    });
    await expect(cachedClient.getTokenRanking(56, { revalidate: false })).resolves.toMatchObject({
      source: 'cached',
      data: payload,
      hash,
    });
  });

  it('falls back to stale ranking data without crossing chain ids', async () => {
    const payload = rankingPayload();
    const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
    const hash = await sha256Hex(payloadBytes);
    const storageValue = JSON.stringify({
      schemaVersion: 2,
      entry: { version: VERSION, hash, url: `/data/token-ranking/56.${hash}.json` },
      payload,
    });
    const values = new Map<string, string>([
      ['w.staticData.tokenRanking.v2:56', storageValue],
    ]);
    const persistent = createMemoryStaticDataCache({ 'token-ranking:56': JSON.parse(storageValue) });
    const client = createStaticDataClient({
      baseUrl: '/testResources',
      origin: 'https://app.example',
      fetcher: vi.fn().mockRejectedValue(new Error('offline')),
      retryDelaysMs: [],
      persistentCache: persistent.cache,
      storage: {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: (key) => values.delete(key),
      },
    });

    await expect(client.getTokenRanking(56)).resolves.toMatchObject({ source: 'stale', data: payload });
    expect(values.has('w.staticData.tokenRanking.v2:56')).toBe(true);
    expect(persistent.values.get('token-ranking:56')).toMatchObject({ entry: { hash } });
    await expect(client.getTokenRanking(-1, { revalidate: false })).resolves.toMatchObject({
      source: 'cached',
      data: { chainId: -1, items: [] },
    });
  });

  it('keeps non-empty content-addressed BSC and Solana ranking fixtures linked to token lists', async () => {
    const root = resolve(process.cwd(), 'tests/fixtures/static-data');
    const manifest = parseStaticDataManifest(JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8')));

    for (const chainId of [56, -1]) {
      const rankingEntry = manifest.resources.tokenRankings[String(chainId)]!;
      const tokenListEntry = manifest.resources.tokenLists[String(chainId)]!;
      const rankingBytes = readFixtureBytes(resolve(root, rankingEntry.url.slice(1)));
      const ranking = parseTokenRankingPayload(JSON.parse(rankingBytes.toString('utf8')), { chainId, entry: rankingEntry });
      const tokenList = parseTokenListPayload(
        JSON.parse(readFileSync(resolve(root, tokenListEntry.url.slice(1)), 'utf8')),
        { chainId, entry: tokenListEntry },
      );
      const tokenAddresses = new Set(tokenList.tokens.map((token) => chainId > 0 ? token.address.toLowerCase() : token.address));

      expect(await sha256Hex(rankingBytes)).toBe(rankingEntry.hash);
      expect(ranking.items.length).toBeGreaterThanOrEqual(3);
      if (chainId === 56) {
        expect(ranking.items).toHaveLength(14);
        expect(ranking.items[0]).toMatchObject({
          address: '0x1Df197D03967eD707E5AABc2c6Cf0c0d62cb7777',
          symbol: 'QLM',
          status: 'launched',
        });
        expect(ranking).toMatchObject({ schemaVersion: 2, defaultLocale: 'en-US' });
        expect(ranking.items[0]?.descriptionI18n?.['zh-CN']).toContain('QLM v2 简体中文描述');
        expect(ranking.items.some((item) => item.symbol === 'FIST')).toBe(true);
        const internalItems = ranking.items.filter((item) => item.isInternal === true);
        expect(internalItems.length).toBeGreaterThanOrEqual(3);
        expect(new Set(internalItems.map((item) => item.status)).size).toBeGreaterThanOrEqual(2);
      }
      for (const item of ranking.items) {
        expect(tokenAddresses.has(chainId > 0 ? item.address.toLowerCase() : item.address)).toBe(true);
        expect(item.logoUrl).toMatch(/^\/data\/token-icons\/(?:-1|56)\/[0-9a-f]{64}\.(?:png|jpe?g|webp)$/u);
      }
    }
  });
});

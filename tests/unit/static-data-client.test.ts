import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStaticDataClient, sha256Hex } from '../../src/shared/static-data';
import { createMemoryStaticDataCache } from './static-data-cache-test-adapter';

const VERSION = '2026-07-19.static-client.1';

function storageAdapter(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

function delayedResponse(bytes: Uint8Array, delayMs: number, signal?: AbortSignal): Promise<Response> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      globalThis.clearTimeout(timeout);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timeout = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(new Response(bytes.slice().buffer as ArrayBuffer));
    }, delayMs);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function makeFixture() {
  const tokenList = {
    schemaVersion: 2 as const,
    chainId: 56,
    version: VERSION,
    updatedAt: '2026-07-19T00:00:00Z',
    tokens: [{
      address: '0x55d398326f99059ff775485246999027b3197955',
      symbol: 'USDT',
      decimals: 18,
      visible: true,
    }],
  };
  const banners = {
    schemaVersion: 1 as const,
    version: VERSION,
    updatedAt: '2026-07-19T00:00:00Z',
    banners: [{ imageUrl: `/data/banner-images/${'a'.repeat(64)}.png`, visible: true }],
  };
  const ranking = {
    schemaVersion: 1 as const,
    chainId: 56,
    version: VERSION,
    updatedAt: '2026-07-19T00:00:00Z',
    items: [{
      address: '0x55d398326f99059ff775485246999027b3197955',
      logoUrl: `/data/token-icons/56/${'b'.repeat(64)}.png`,
      symbol: 'USDT',
      status: 'launched' as const,
      description: 'Test ranking item.',
      visible: true,
    }],
  };
  const announcements = {
    schemaVersion: 1 as const,
    version: VERSION,
    updatedAt: '2026-07-19T00:00:00Z',
    announcements: [{
      id: '1784422800000',
      content: 'Static client announcement fixture 🔔',
      publishedAt: '2026/07/19 09:00',
    }],
  };
  const tokenListBytes = new TextEncoder().encode(JSON.stringify(tokenList));
  const bannerBytes = new TextEncoder().encode(JSON.stringify(banners));
  const rankingBytes = new TextEncoder().encode(JSON.stringify(ranking));
  const announcementBytes = new TextEncoder().encode(JSON.stringify(announcements));
  const tokenListHash = await sha256Hex(tokenListBytes);
  const bannerHash = await sha256Hex(bannerBytes);
  const rankingHash = await sha256Hex(rankingBytes);
  const announcementHash = await sha256Hex(announcementBytes);
  const manifest = {
    schemaVersion: 2 as const,
    revision: VERSION,
    updatedAt: '2026-07-19T00:00:00Z',
    resources: {
      tokenLists: {
        '56': { version: VERSION, hash: tokenListHash, url: `/data/token-list/56.${tokenListHash}.json` },
      },
      tokenRankings: {
        '56': { version: VERSION, hash: rankingHash, url: `/data/token-ranking/56.${rankingHash}.json` },
      },
      banners: { version: VERSION, hash: bannerHash, url: `/data/banners/${bannerHash}.json` },
      announcements: {
        version: VERSION,
        hash: announcementHash,
        url: `/data/announcements/${announcementHash}.json`,
      },
    },
  };
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
  return { announcementBytes, bannerBytes, manifestBytes, rankingBytes, tokenListBytes };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('static data client request scheduling', () => {
  it('gives the manifest and payload independent timeout budgets', async () => {
    vi.useFakeTimers();
    const fixture = await makeFixture();
    const fetcher = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      return delayedResponse(url.endsWith('/manifest.json') ? fixture.manifestBytes : fixture.bannerBytes, 40, init?.signal ?? undefined);
    });
    const client = createStaticDataClient({
      baseUrl: '/testResources',
      origin: 'https://app.example',
      fetcher,
      storage: storageAdapter(),
      requestTimeoutMs: 50,
      retryDelaysMs: [],
    });

    const result = client.getBanners();
    await vi.advanceTimersByTimeAsync(80);

    await expect(result).resolves.toMatchObject({ source: 'fresh' });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('deduplicates a delayed manifest across all four static data requests', async () => {
    const fixture = await makeFixture();
    let resolveManifest: ((response: Response) => void) | undefined;
    const manifestResponse = new Promise<Response>((resolve) => {
      resolveManifest = resolve;
    });
    const fetcher = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/manifest.json')) return manifestResponse;
      if (url.includes('/token-list/')) return Promise.resolve(new Response(fixture.tokenListBytes));
      if (url.includes('/token-ranking/')) return Promise.resolve(new Response(fixture.rankingBytes));
      if (url.includes('/announcements/')) return Promise.resolve(new Response(fixture.announcementBytes));
      return Promise.resolve(new Response(fixture.bannerBytes));
    });
    const client = createStaticDataClient({
      baseUrl: '/testResources',
      origin: 'https://app.example',
      fetcher,
      storage: storageAdapter(),
      retryDelaysMs: [],
    });

    const requests = Promise.all([
      client.getTokenList(56),
      client.getBanners(),
      client.getTokenRanking(56),
      client.getAnnouncements(),
    ]);
    await Promise.resolve();
    expect(fetcher.mock.calls.filter(([input]) => String(input).endsWith('/manifest.json'))).toHaveLength(1);

    resolveManifest?.(new Response(fixture.manifestBytes));
    await expect(requests).resolves.toEqual([
      expect.objectContaining({ source: 'fresh' }),
      expect.objectContaining({ source: 'fresh' }),
      expect.objectContaining({ source: 'fresh' }),
      expect.objectContaining({ source: 'fresh' }),
    ]);
  });

  it('uses hashes for banner and token-list refreshes while ranking can explicitly refetch', async () => {
    const fixture = await makeFixture();
    const fetcher = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/manifest.json')) return Promise.resolve(new Response(fixture.manifestBytes));
      if (url.includes('/token-list/')) return Promise.resolve(new Response(fixture.tokenListBytes));
      if (url.includes('/token-ranking/')) return Promise.resolve(new Response(fixture.rankingBytes));
      return Promise.resolve(new Response(fixture.bannerBytes));
    });
    const client = createStaticDataClient({
      baseUrl: '/testResources',
      origin: 'https://app.example',
      fetcher,
      storage: storageAdapter(),
      retryDelaysMs: [],
    });

    await expect(Promise.all([
      client.getTokenList(56),
      client.getTokenRanking(56),
      client.getBanners(),
    ])).resolves.toEqual([
      expect.objectContaining({ source: 'fresh' }),
      expect.objectContaining({ source: 'fresh' }),
      expect.objectContaining({ source: 'fresh' }),
    ]);
    await expect(Promise.all([
      client.getTokenList(56),
      client.getTokenRanking(56),
      client.getBanners(),
    ])).resolves.toEqual([
      expect.objectContaining({ source: 'cached' }),
      expect.objectContaining({ source: 'cached' }),
      expect.objectContaining({ source: 'cached' }),
    ]);
    await expect(Promise.all([
      client.getTokenList(56, { refreshPayload: true }),
      client.getTokenRanking(56, { refreshPayload: true }),
      client.getBanners({ refreshPayload: true }),
    ])).resolves.toEqual([
      expect.objectContaining({ source: 'cached' }),
      expect.objectContaining({ source: 'fresh' }),
      expect.objectContaining({ source: 'cached' }),
    ]);

    expect(fetcher.mock.calls.filter(([input]) => String(input).endsWith('/manifest.json'))).toHaveLength(1);
    expect(fetcher.mock.calls.filter(([input]) => String(input).includes('/token-list/'))).toHaveLength(1);
    expect(fetcher.mock.calls.filter(([input]) => String(input).includes('/token-ranking/'))).toHaveLength(2);
    expect(fetcher.mock.calls.filter(([input]) => String(input).includes('/banners/'))).toHaveLength(1);
  });

  it('invokes deferred token payload fetches without rebinding the browser fetch receiver', async () => {
    const fixture = await makeFixture();
    const fetcher = vi.fn(function receiverSensitiveFetcher(
      this: unknown,
      input: RequestInfo | URL,
    ) {
      if (this !== undefined) throw new TypeError('Illegal invocation');
      const url = String(input);
      if (url.endsWith('/manifest.json')) return Promise.resolve(new Response(fixture.manifestBytes));
      if (url.includes('/token-list/')) return Promise.resolve(new Response(fixture.tokenListBytes));
      return Promise.resolve(new Response(fixture.rankingBytes));
    });
    const client = createStaticDataClient({
      baseUrl: '/testResources',
      origin: 'https://app.example',
      fetcher,
      retryDelaysMs: [],
    });

    await expect(client.getTokenList(56)).resolves.toMatchObject({ source: 'fresh' });
    await expect(client.getTokenRanking(56)).resolves.toMatchObject({ source: 'fresh' });
  });

  it('returns fresh announcements before scheduling IndexedDB persistence', async () => {
    vi.useFakeTimers();
    const fixture = await makeFixture();
    const storage = storageAdapter();
    const setItem = vi.spyOn(storage, 'setItem');
    const persistent = createMemoryStaticDataCache();
    const write = vi.spyOn(persistent.cache, 'write');
    const receivers: unknown[] = [];
    const fetcher = vi.fn(function fetchFixture(this: unknown, input: RequestInfo | URL) {
      receivers.push(this);
      return Promise.resolve(new Response(
        String(input).endsWith('/manifest.json') ? fixture.manifestBytes : fixture.announcementBytes,
      ));
    });
    const client = createStaticDataClient({
      baseUrl: '/testResources',
      origin: 'https://app.example',
      fetcher,
      storage,
      persistentCache: persistent.cache,
      retryDelaysMs: [],
    });

    await expect(client.getAnnouncements()).resolves.toMatchObject({ source: 'fresh' });
    expect(receivers).toEqual([undefined, undefined]);
    expect(write).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();

    await vi.runAllTimersAsync();
    expect(write).toHaveBeenCalledWith('announcements', expect.objectContaining({
      payload: expect.objectContaining({ announcements: expect.any(Array) }),
    }), expect.objectContaining({
      activeKeys: expect.arrayContaining(['announcements']),
      protectedKeys: ['announcements'],
      valueByteLength: fixture.announcementBytes.byteLength,
    }));
    expect(setItem).not.toHaveBeenCalled();
  });

  it('migrates a valid announcement cache from localStorage before using it offline', async () => {
    const fixture = await makeFixture();
    const manifest = JSON.parse(new TextDecoder().decode(fixture.manifestBytes)) as {
      resources: { announcements: unknown };
    };
    const payload = JSON.parse(new TextDecoder().decode(fixture.announcementBytes)) as unknown;
    const storage = storageAdapter();
    storage.setItem('w.staticData.announcements.v1', JSON.stringify({
      schemaVersion: 1,
      entry: manifest.resources.announcements,
      payload,
    }));
    const persistent = createMemoryStaticDataCache();
    const client = createStaticDataClient({
      baseUrl: '/testResources',
      origin: 'https://app.example',
      fetcher: vi.fn().mockRejectedValue(new Error('offline')),
      storage,
      persistentCache: persistent.cache,
      retryDelaysMs: [],
    });

    await expect(client.getAnnouncements()).resolves.toMatchObject({ source: 'stale', data: payload });
    expect(storage.getItem('w.staticData.announcements.v1')).toBeNull();
    expect(persistent.values.get('announcements')).toMatchObject({ payload });
  });

  it('retries a failed cold manifest request and succeeds on the next attempt', async () => {
    vi.useFakeTimers();
    const fixture = await makeFixture();
    let manifestCalls = 0;
    const fetcher = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/manifest.json')) {
        manifestCalls += 1;
        return manifestCalls === 1
          ? Promise.reject(new Error('temporary offline'))
          : Promise.resolve(new Response(fixture.manifestBytes));
      }
      return Promise.resolve(new Response(fixture.bannerBytes));
    });
    const client = createStaticDataClient({
      baseUrl: '/testResources',
      origin: 'https://app.example',
      fetcher,
      storage: storageAdapter(),
      retryDelaysMs: [1_000],
    });

    const result = client.getBanners();
    await vi.advanceTimersByTimeAsync(1_000);

    await expect(result).resolves.toMatchObject({ source: 'fresh' });
    expect(manifestCalls).toBe(2);
  });

  it('distinguishes a cold network failure from a valid empty payload', async () => {
    const client = createStaticDataClient({
      baseUrl: '/testResources',
      origin: 'https://app.example',
      fetcher: vi.fn().mockRejectedValue(new Error('offline')),
      storage: storageAdapter(),
      retryDelaysMs: [],
    });

    await expect(client.getBanners()).resolves.toMatchObject({
      source: 'unavailable',
      data: { banners: [] },
    });
  });

  it('isolates missing chain entries as unavailable empty token data', async () => {
    const fixture = await makeFixture();
    const fetcher = vi.fn(async () => new Response(fixture.manifestBytes));
    const client = createStaticDataClient({
      baseUrl: '/testResources',
      origin: 'https://app.example',
      fetcher,
      storage: storageAdapter(),
      retryDelaysMs: [],
    });

    await expect(client.getTokenList(4663)).resolves.toMatchObject({
      source: 'unavailable',
      data: { chainId: 4663, tokens: [] },
    });
    await expect(client.getTokenRanking(4663)).resolves.toMatchObject({
      source: 'unavailable',
      data: { chainId: 4663, items: [] },
    });
    expect(fetcher).toHaveBeenCalledOnce();
  });
});

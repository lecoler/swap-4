import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  createStaticDataClient,
  parseStaticDataManifest,
  parseTokenListPayload,
  sha256Hex,
} from '../../src/shared/static-data';
import { createMemoryStaticDataCache } from './static-data-cache-test-adapter';

function readFixtureBytes(filePath: string): Buffer {
  return Buffer.from(readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n'), 'utf8');
}

const VERSION = '2026-07-12.token-test.1';
const EVM_ADDRESS = '0x55d398326f99059ff775485246999027b3197955';
const V2_ROUTING = {
  routerAddress: '0x10ED43C718714eb63d5aA57B78B54704E256024E',
  additionalBaseAddresses: [EVM_ADDRESS],
} as const;

function makeTokenList(chainId: number) {
  return {
    schemaVersion: 2 as const,
    chainId,
    version: VERSION,
    updatedAt: '2026-07-12T12:00:00Z',
    tokens: [{
      address: EVM_ADDRESS,
      symbol: 'USDT',
      name: 'Tether USD',
      decimals: 18,
      visible: true,
    }],
  };
}

function makeRoutedTokenList() {
  return {
    ...makeTokenList(56),
    tokens: [
      ...makeTokenList(56).tokens,
      {
        address: '0x1111111111111111111111111111111111111111',
        symbol: 'CHILD',
        name: 'Child Token',
        decimals: 18,
        visible: true,
        v2Routing: V2_ROUTING,
      },
    ],
  };
}

function makeManifest(hash: string) {
  return {
    schemaVersion: 1,
    revision: VERSION,
    updatedAt: '2026-07-12T12:00:00Z',
    resources: {
      tokenLists: {
        '56': { version: VERSION, hash, url: `/data/token-list/56.${hash}.json` },
      },
      tokenRankings: {},
      banners: {
        version: VERSION,
        hash: 'a'.repeat(64),
        url: `/data/banners/${'a'.repeat(64)}.json`,
      },
    },
  };
}

describe('static token data', () => {
  it('strictly validates token list chain, address, fields, and visibility', () => {
    const entry = { version: VERSION, hash: 'b'.repeat(64), url: `/data/token-list/56.${'b'.repeat(64)}.json` };
    expect(parseTokenListPayload(makeTokenList(56), { chainId: 56, entry }).tokens).toHaveLength(1);
    expect(parseTokenListPayload({ ...makeTokenList(56), schemaVersion: 1 }, { chainId: 56, entry }).schemaVersion).toBe(1);
    expect(parseTokenListPayload({ ...makeTokenList(56), schemaVersion: 3 }, { chainId: 56, entry }).schemaVersion).toBe(3);
    const { schemaVersion: _schemaVersion, ...withoutSchemaVersion } = makeTokenList(56);
    expect(parseTokenListPayload(withoutSchemaVersion, { chainId: 56, entry }).schemaVersion).toBeUndefined();
    expect(() => parseTokenListPayload({ ...makeTokenList(56), schemaVersion: 0 }, { chainId: 56, entry })).toThrow(
      'tokenList.schemaVersion must be a positive integer',
    );
    expect(() => parseTokenListPayload({ ...makeTokenList(56), chainId: -1 }, { chainId: 56, entry })).toThrow();
    expect(() => parseTokenListPayload({
      ...makeTokenList(56),
      tokens: [{ ...makeTokenList(56).tokens[0], visible: undefined }],
    }, { chainId: 56, entry })).toThrow();
    expect(() => parseTokenListPayload({
      ...makeTokenList(56),
      tokens: [{
        ...makeTokenList(56).tokens[0],
        logoUrl: `/data/token-icons/56/${'c'.repeat(64)}.avif`,
      }],
    }, { chainId: 56, entry })).toThrow('token.logoUrl is invalid');
    expect(parseTokenListPayload(makeRoutedTokenList(), { chainId: 56, entry }).tokens[1]?.v2Routing)
      .toEqual(V2_ROUTING);
    expect(() => parseTokenListPayload({
      ...makeRoutedTokenList(),
      tokens: [makeRoutedTokenList().tokens[1]],
    }, { chainId: 56, entry })).toThrow('missing base token');
    expect(() => parseTokenListPayload({
      ...makeTokenList(-1),
      tokens: [{ ...makeTokenList(-1).tokens[0], v2Routing: V2_ROUTING }],
    }, { chainId: -1, entry })).toThrow();
  });

  it('accepts v2Routing metadata on any EVM chain', () => {
    const entry = { version: VERSION, hash: 'b'.repeat(64), url: `/data/token-list/8453.${'b'.repeat(64)}.json` };
    const payload = {
      ...makeTokenList(8453),
      tokens: [
        ...makeTokenList(8453).tokens,
        {
          address: '0x2222222222222222222222222222222222222222',
          symbol: 'CHILD',
          decimals: 18,
          visible: true,
          v2Routing: V2_ROUTING,
        },
      ],
    };

    expect(parseTokenListPayload(payload, { chainId: 8453, entry }).tokens[1]?.v2Routing).toEqual(V2_ROUTING);
  });

  it('persists a verified v2 token list and reads the latest hash without another payload request', async () => {
    const payload = makeRoutedTokenList();
    const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
    const hash = await sha256Hex(payloadBytes);
    const manifestBytes = new TextEncoder().encode(JSON.stringify(makeManifest(hash)));
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(manifestBytes))
      .mockResolvedValueOnce(new Response(payloadBytes));
    const oldHash = 'f'.repeat(64);
    const values = new Map<string, string>([[
      'w.staticData.tokenList.v2:56',
      JSON.stringify({
        schemaVersion: 2,
        entry: {
          version: VERSION,
          hash: oldHash,
          url: `/data/token-list/56.${oldHash}.json`,
        },
        payload: { ...makeTokenList(56), schemaVersion: 1 },
      }),
    ]]);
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

    await expect(client.getTokenList(56)).resolves.toMatchObject({ source: 'fresh', data: payload });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(values.has('w.staticData.tokenList.v2:56')).toBe(true); // Cleanup belongs to startup maintenance, not resource reads.
    await vi.waitFor(() => {
      expect(persistent.values.get('token-list:56')).toMatchObject({ entry: { hash } });
    });
    expect(persistent.writes[persistent.writes.length - 1]?.options).toEqual({
      valueByteLength: payloadBytes.byteLength,
      activeKeys: ['token-list:56'],
      protectedKeys: ['token-list:56', 'token-ranking:56'],
    });
    expect([...values.keys()].some((key) => key.includes(encodeURIComponent('/testResources')))).toBe(false);
    await expect(client.getTokenList(56)).resolves.toMatchObject({ source: 'cached', data: payload });
    expect(fetcher).toHaveBeenCalledTimes(2);

    const cachedClient = createStaticDataClient({
      baseUrl: '/another-source',
      origin: 'https://app.example',
      fetcher: vi.fn(),
      storage,
      persistentCache: persistent.cache,
    });
    await expect(cachedClient.getTokenList(56, { revalidate: false })).resolves.toMatchObject({
      source: 'cached',
      data: payload,
    });
  });

  it('starts the manifest request while the IndexedDB read is still pending', async () => {
    const payload = makeRoutedTokenList();
    const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
    const hash = await sha256Hex(payloadBytes);
    const manifestBytes = new TextEncoder().encode(JSON.stringify(makeManifest(hash)));
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(manifestBytes))
      .mockResolvedValueOnce(new Response(payloadBytes));
    let resolveRead: ((value: unknown | undefined) => void) | undefined;
    const read = new Promise<unknown | undefined>((resolveReadPromise) => {
      resolveRead = resolveReadPromise;
    });
    const client = createStaticDataClient({
      baseUrl: '/testResources',
      origin: 'https://app.example',
      fetcher,
      persistentCache: {
        read: () => read,
        write: () => Promise.resolve(true),
        remove: () => Promise.resolve(),
      },
    });

    const pending = client.getTokenList(56);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    resolveRead?.(undefined);

    await expect(pending).resolves.toMatchObject({ source: 'fresh', data: payload });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('keeps non-empty BSC and Solana token-list fixtures referenced by the manifest', async () => {
    const root = resolve(process.cwd(), 'tests/fixtures/static-data');
    const manifest = parseStaticDataManifest(JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8')));
    const bscEntry = manifest.resources.tokenLists['56'];
    const solanaEntry = manifest.resources.tokenLists['-1'];
    expect(bscEntry).toBeTruthy();
    expect(solanaEntry).toBeTruthy();
    const bsc = parseTokenListPayload(
      JSON.parse(readFileSync(resolve(root, bscEntry.url.slice(1)), 'utf8')),
      { chainId: 56, entry: bscEntry },
    );
    const solana = parseTokenListPayload(
      JSON.parse(readFileSync(resolve(root, solanaEntry.url.slice(1)), 'utf8')),
      { chainId: -1, entry: solanaEntry },
    );
    expect(bsc.tokens.slice(0, 4).map((token) => token.symbol)).toEqual(['WBNB', 'USDT', 'USDC', 'USD1']);
    expect(bsc.tokens).toHaveLength(18);
    expect(bsc.tokens.some((token) => token.symbol === 'QLM')).toBe(true);
    expect(bsc.tokens.some((token) => token.symbol === 'FIST')).toBe(true);
    expect(solana.tokens.map((token) => token.symbol)).toEqual(['WSOL', 'USDT', 'USDC']);
    expect(await sha256Hex(readFixtureBytes(resolve(root, bscEntry.url.slice(1))))).toBe(bscEntry.hash);
    expect(await sha256Hex(readFixtureBytes(resolve(root, solanaEntry.url.slice(1))))).toBe(solanaEntry.hash);
  });
});

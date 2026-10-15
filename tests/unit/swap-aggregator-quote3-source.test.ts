import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Address, Hex } from 'viem';
import { parseQuote3Pairs } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/quote3';
import { transitSample } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/transit';
import { PoolSourceEngine } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/engine';
import { runProvider, SourceHttp } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/providers';
import { getPoolSourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/profiles';
import { createSourceDiscovery, makeSourceRequest } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/source-discovery';
import { sourceFastRoutes } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/source-fast-routes';
import { selectSourceGraph } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/selection';
import { version } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/identity';
import { discoverCandidatePools, type CombinedDepthReader, type DiscoveryOptions } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-discovery';
import type { AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import type { DiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { candidatePoolKey } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { poolIdentityCache } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-identity-cache';
import type { PoolSourceEvent, PoolSourceRequest, SourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const request: PoolSourceRequest = { chainId: 56, tokenIn: a(1), tokenOut: a(2) };
const profile: SourceProfile = { chainId: 56, revision: 'quote3-test', common: [a(1)], hot: [], wrappedNative: a(9), managers: [],
  networks: {}, quote3: { endpoint: 'https://proxy.test/pools/quote3' }, tokenDecimals: { [a(0)]: 18, [a(1)]: 18, [a(2)]: 6, [a(3)]: 18 },
  lightMs: 500, timeoutMs: 1000, cacheMs: 30000 };
const body = (paths: unknown[] = [[a(1), a(3), a(2)]], chainId = 56) => JSON.stringify({ chainId, updatedAt: 1000,
  dexs: paths.map((bestPath) => ({ bestPath, exchange: ['LiquidMesh'], amountOut: '999999999999999999', ratio: 50, spender: a(99) })) });
const parse = (text = body(), r = request, p = profile) => parseQuote3Pairs(text, transitSample(r, p)!, r, p);
const subscribe = (engine: PoolSourceEngine, type: 'light' | 'full', p = profile) =>
  new Promise<PoolSourceEvent>((resolve) => engine.subscribe({ ...request, type }, p, resolve));
const transitBody = JSON.stringify({ schemaVersion: 1, chainId: 56, tokenIn: a(1), tokenOut: a(2), status: 'ready', coverage: 'partial',
  pools: [{ id: a(10), protocol: 0, token0: a(1), token1: a(2), factory: a(8) }] });
afterEach(async () => { await poolIdentityCache.flush();poolIdentityCache.clearMemory(); });

describe('quote3 currency-pair source', () => {
  it('projects adjacent currencies only, deduplicating routes without interpreting exchange or amounts', () => {
    const pairs = parse(body([[a(1), a(3), a(2)], [a(1).toUpperCase().replace('0X', '0x'), a(3), a(2)]]));
    expect(pairs).toEqual([{ token0: a(1), token1: a(3) }, { token0: a(2), token1: a(3) }]);
    expect(pairs.every((p) => Object.keys(p).length === 2)).toBe(true);
    expect(version([], pairs)).not.toBe(version([]));
    expect(parse(body([]))).toEqual([]);
    expect(() => parse(body([], 1))).toThrow('INVALID_QUOTE3_RESPONSE');
    expect(() => parse('{"chainId":56,"dexs":{}}')).toThrow('INVALID_QUOTE3_RESPONSE');
  });
  it('rejects wrong endpoints, invalid addresses, loops, excessive hops and common-endpoint detours', () => {
    expect(parse(body([[a(2), a(1)], [a(1), 'https://invalid.test', a(2)], [a(1), a(3), a(1), a(2)],
      [a(1), a(3), a(4), a(5), a(6), a(2)], [a(1), a(3), a(4), a(2)]]))).toEqual([]);
    const p = { ...profile, common: [a(1), a(2)] };
    expect(parse(body([[a(1), a(3), a(2)]]), request, p)).toEqual([]);
  });
  it('uses ordinary funding endpoints, respects fixed hops and normalizes native wrapping', async () => {
    const r = { ...request, marketContext: { input: a(0), output: a(3), fixedHops: 1, blocked: [a(2)], fundraising: [a(3)] } };
    const sample = transitSample(r, profile)!;
    expect(sample).toMatchObject({ tokenIn: a(0), tokenOut: a(3) });
    const result = parseQuote3Pairs(body([[a(0), a(9), a(1), a(3)], [a(0), a(2), a(3)]]), sample, r, profile);
    expect(result).toEqual([{ token0: a(1), token1: a(3) }, { token0: a(1), token1: a(9) }]);
    const fetcher = vi.fn<typeof fetch>(async () => new Response(body([[a(0), a(3)]])));
    const update = vi.fn();
    await runProvider('quote3', { request: r, profile, update, signal: new AbortController().signal, http: new SourceHttp(fetcher), goPlus: vi.fn(), honeypot: vi.fn() });
    expect(fetcher).toHaveBeenCalledOnce();
    const params = new URL(String(fetcher.mock.calls[0][0])).searchParams;
    expect(params.get('tokenIn')).toBe(a(0));expect(params.get('tokenOut')).toBe(a(3));
    expect([...params.keys()]).toHaveLength(6);
    expect(update.mock.lastCall?.[0]).toEqual([]);
  });
  it('shares one HTTP request for light/full and cached subscribers, reporting hints separately from pools', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(body())), engine = new PoolSourceEngine(new SourceHttp(fetcher));
    try {
      const events = await Promise.all([subscribe(engine, 'light'), subscribe(engine, 'full')]);
      await subscribe(engine, 'full');expect(fetcher).toHaveBeenCalledOnce();
      expect(events.every((e) => e.status === 'ready' && e.pools.length === 0 && e.unresolved.length === 0 && e.pairs?.length === 2)).toBe(true);
      expect(events[1].sources.find((s) => s.source === 'quote3')).toMatchObject({ status: 'ready', pages: 1, pools: 0, pairs: 2 });
    } finally { engine.dispose(); }
  });
  it('does not block a ready light source and preserves it when quote3 times out', async () => {
    const fetcher = vi.fn<typeof fetch>(async (url, init) => new URL(String(url)).pathname === '/pools/quote' ? new Response(transitBody)
      : new Promise<Response>((_, reject) => { init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }); }));
    const engine = new PoolSourceEngine(new SourceHttp(fetcher)), p = { ...profile, timeoutMs: 60, transit: { endpoint: 'https://proxy.test/pools/quote' } };
    try {
      const full = subscribe(engine, 'full', p), light = await subscribe(engine, 'light', p);
      expect(light.settled).toBe(false);expect(light.pools).toHaveLength(1);
      const event = await full;expect(event.pools).toHaveLength(1);
      expect(event.sources.find((s) => s.source === 'quote3')?.status).toBe('error');
    } finally { engine.dispose(); }
  });
  it('isolates 429 cooldown from other backend paths and makes no request without configured metadata', async () => {
    const fetcher = vi.fn<typeof fetch>(async (url) => new URL(String(url)).pathname === '/pools/quote3'
      ? new Response('', { status: 429, headers: { 'Retry-After': '30' } }) : new Response(transitBody));
    const update = vi.fn(), ctx = { request, profile: { ...profile, transit: { endpoint: 'https://proxy.test/pools/quote' } },
      update, http: new SourceHttp(fetcher), signal: new AbortController().signal, goPlus: vi.fn(), honeypot: vi.fn() };
    await runProvider('quote3', ctx);await runProvider('quote3', ctx);await runProvider('transit', ctx);
    expect(fetcher).toHaveBeenCalledTimes(2);expect(update.mock.lastCall?.[1].status).toBe('ready');
    await runProvider('quote3', { ...ctx, profile: { ...profile, quote3: undefined } });
    await runProvider('quote3', { ...ctx, profile: { ...profile, tokenDecimals: {} } });
    expect(fetcher).toHaveBeenCalledTimes(2);expect(update.mock.lastCall?.[1].status).toBe('skipped');
  });
  it('is chain-configured and enabled only for the validated BSC profile', () => {
    expect(getPoolSourceProfile(56)?.quote3?.endpoint).toBe('https://api.muskswap.club/pools/quote3');
    for (const id of [1, 8453, 42161, 4663, 196, 860621]) expect(getPoolSourceProfile(id)?.quote3).toBeUndefined();
    expect(parseQuote3Pairs(body([[a(1), a(3), a(2)]], 1), transitSample(request, profile)!, { ...request, chainId: 1 }, { ...profile, chainId: 1 })).toHaveLength(2);
  });
  it('uses one combined candidate read for V2/V3/templates, then reuses it across light/full', async () => {
    const generic = { fee: 500, tickSpacing: 10, hooks: a(0) };
    const r: DiscoveryRequest = { tokenIn: a(1), tokenOut: a(2), wrappedNative: a(9), maxHops: 4n, intermediates: [],
      v2Sources: [{ factory: a(20) }], v3Sources: [{ factory: a(21), feeTiers: [500, 3000] }],
      v4Sources: [{ manager: a(22), stateView: a(23), templates: [generic] }] };
    const hashes = { [a(20)]: `0x${'11'.repeat(32)}` as Hex, [a(21)]: `0x${'22'.repeat(32)}` as Hex };
    const together = vi.fn<CombinedDepthReader>(async (jobs) => jobs.map((j) => [j.ids.map(() => 100n), j.ids.map(() => 1)]));
    const separate = vi.fn(), call = vi.fn();
    const client = { deployment: { chainId: 56, revision: 'quote3-test' }, rpc: { call },
      discover: (input: DiscoveryRequest, options: DiscoveryOptions) => discoverCandidatePools(input, separate,
        { ...options, readTogether: together, dynamicPages: true }) } as unknown as AggregatorClient;
    const discover = createSourceDiscovery({ commonTokens: () => profile.common, poolInitCodeHashes: hashes,
      v4TemplatesForPair: (_s, x, y) => [x, y].includes(a(1)) ? [generic] : [], templateRevision: 'quote3-test' });
    const pairs = parse(), event: PoolSourceEvent = { type: 'light', chainId: 56, requestKey: '', collectionId: 1, status: 'ready',
      dispatchReason: 'connected', pools: [], unresolved: [], pairs, candidateVersion: version([], pairs), settled: false, coverage: 'partial', sources: [] };
    const options = { current: () => true }, sourceRequest = makeSourceRequest(r, 56, options);
    expect(sourceFastRoutes(r, event, hashes)).toBeUndefined(); // Pair hints do not skip chain verification.
    expect(selectSourceGraph(sourceRequest, profile, [], new Set(), pairs).paths).toContainEqual([a(1), a(3), a(2)]);
    const light = await discover(r, client, options, profile, sourceRequest, event);
    expect(light.hasRoute).toBe(true);expect(together).toHaveBeenCalledOnce();expect(separate).not.toHaveBeenCalled();expect(call).not.toHaveBeenCalled();
    expect(light.pools.some((p) => p.protocol === 0 && [p.key.currency0, p.key.currency1].includes(a(3)))).toBe(true);
    expect(light.pools.filter((p) => p.protocol === 1 && [p.key.currency0, p.key.currency1].includes(a(3))).map((p) => p.key.fee)).toEqual(expect.arrayContaining([500, 3000]));
    expect(new Set(light.pools.map(candidatePoolKey)).size).toBe(light.pools.length);
    const full = await discover(r, client, options, profile, sourceRequest, { ...event, type: 'full', settled: true });
    expect(full.pools.map(candidatePoolKey).sort()).toEqual(light.pools.map(candidatePoolKey).sort());expect(together).toHaveBeenCalledOnce();
  });
});

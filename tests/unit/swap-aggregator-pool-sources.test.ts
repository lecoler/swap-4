import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Address } from 'viem';
import { PoolSourceEngine } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/engine';
import { SourceHttp, parseSourcePools, runProvider } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/providers';
import { createPoolSourceService } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/service';
import { GoPlusClient } from '../../src/ecosystems/evm/domains/risk/goplus';
import { clearRiskCache, getCachedRisk, buildRiskCacheKey } from '../../src/ecosystems/evm/domains/risk/risk-cache';
import { currencyPaths, currencyPathPlan, directoryQueries } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/scope';
import { selectSourcePools } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/selection';
import { mergePools } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/identity';
import { computeV4PoolId } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { parseFilteredDirectoryPage } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-directory';
import type { PoolSourceEvent, SourceProfile, SourcePool, WorkerInput, WorkerOutput } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import { ROBINHOOD_POOL_DIRECTORY } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/robinhood';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const profile: SourceProfile = { chainId: 4663, revision: 'test', common: [a(2)], hot: [a(5)], wrappedNative: a(9),
  networks: { dexscreener: 'robinhood', goplus: '4663' }, managers: [a(8)], lightMs: 20, cacheMs: 30000, timeoutMs: 100 };
const request = { chainId: 4663, tokenIn: a(2), tokenOut: a(3) };
const raw = { chainId: 'robinhood', pairAddress: a(7), baseToken: { address: a(2) }, quoteToken: { address: a(3) }, labels: ['v2'], liquidity: { usd: 100 } };
const pools = () => parseSourcePools('dexscreener', [raw], a(3), profile);
const engines: PoolSourceEngine[] = [];
const engineFor = (fetcher: typeof fetch) => { const e = new PoolSourceEngine(new SourceHttp(fetcher));engines.push(e);return e; };
afterEach(() => { engines.forEach((e) => e.dispose());engines.length = 0;vi.useRealTimers(); });

describe('pool source stages and failure isolation', () => {
  it('shares light/full collection; publishes fast connected pools without waiting for failed source', async () => {
    vi.useFakeTimers();const fetcher = vi.fn<typeof fetch>(async (url) => {
      if (String(url).includes('goplus')) { await new Promise((r) => setTimeout(r, 50));throw new Error('offline'); }
      return new Response(JSON.stringify([raw]));
    });
    const engine = engineFor(fetcher), events: PoolSourceEvent[] = [];
    engine.subscribe({ ...request, type: 'light' }, profile, (e) => events.push(e));
    engine.subscribe({ ...request, type: 'full' }, profile, (e) => events.push(e));
    await vi.advanceTimersByTimeAsync(1);
    expect(events.map((e) => e.type)).toEqual(['light']);expect(events[0].pools).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(60);
    expect(events.map((e) => e.type)).toEqual(['light', 'full']);expect(fetcher).toHaveBeenCalledTimes(2);
    expect(events[1].coverage).toBe('partial');expect(events[1].pools).toHaveLength(1);
  });
  it('does not cancel the other subscriber; cached stages do not re-fetch; isolates chains', async () => {
    vi.useFakeTimers();const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify([raw])));
    const engine = engineFor(fetcher), events: PoolSourceEvent[] = [];
    const p = { ...profile, networks: { dexscreener: 'robinhood' } };
    const stop = engine.subscribe({ ...request, type: 'light' }, p, () => { throw new Error('cancelled callback'); });
    engine.subscribe({ ...request, type: 'full' }, p, (e) => events.push(e));stop();
    await vi.advanceTimersByTimeAsync(1);expect(events).toHaveLength(1);
    engine.subscribe({ ...request, type: 'full' }, p, (e) => events.push(e));
    await vi.advanceTimersByTimeAsync(1);expect(events).toHaveLength(2);expect(fetcher).toHaveBeenCalledOnce();
    expect(() => engine.subscribe({ ...request, chainId: 1, type: 'full' }, p, () => {})).toThrow('UNSUPPORTED_CHAIN');
  });
  it('bounds a hung provider by the collection deadline', async () => {
    vi.useFakeTimers();const engine = engineFor(vi.fn<typeof fetch>((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    })));
    const events: PoolSourceEvent[] = [];
    engine.subscribe({ ...request, type: 'light' }, profile, (e) => events.push(e));
    engine.subscribe({ ...request, type: 'full' }, profile, (e) => events.push(e));
    await vi.advanceTimersByTimeAsync(120);
    expect(events.map((e) => e.type)).toEqual(['light', 'full']);expect(events[1].status).toBe('error');
  });
  it('ends Robinhood collection at five seconds and reuses its partial snapshot without refetching', async () => {
    vi.useFakeTimers();expect(ROBINHOOD_POOL_DIRECTORY.timeoutMs).toBe(5000);
    const aborted = vi.fn();
    const fetcher = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).includes('goplus')) return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => { aborted();reject(new DOMException('aborted', 'AbortError')); });
      });
      return new Response(JSON.stringify([raw]));
    });
    const p = { ...profile, timeoutMs: ROBINHOOD_POOL_DIRECTORY.timeoutMs }, engine = engineFor(fetcher);
    const full = vi.fn();engine.subscribe({ ...request, type: 'full' }, p, full);
    await vi.advanceTimersByTimeAsync(4999);expect(full).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(full).toHaveBeenCalledOnce();expect(aborted).toHaveBeenCalledOnce();
    expect(full.mock.calls[0][0]).toMatchObject({ status: 'ready', settled: true, coverage: 'partial' });
    expect(full.mock.calls[0][0].pools).toHaveLength(1);
    const cached = vi.fn();engine.subscribe({ ...request, type: 'full' }, p, cached);
    await vi.advanceTimersByTimeAsync(1);
    expect(cached).toHaveBeenCalledOnce();expect(cached.mock.calls[0][0]).toEqual(full.mock.calls[0][0]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(p.cacheMs);
    engine.subscribe({ ...request, type: 'full' }, p, vi.fn());await vi.advanceTimersByTimeAsync(1);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
  it('rearms light for changed usable pools without restarting HTTP or waiting for a hung source', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).includes('goplus')) return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
      await new Promise((r) => setTimeout(r, 40));return new Response(JSON.stringify([raw]));
    });
    const engine = engineFor(fetcher), light = vi.fn(), recovery = vi.fn(), full = vi.fn();
    engine.subscribe({ ...request, type: 'full' }, profile, full);
    engine.subscribe({ ...request, type: 'light' }, profile, light);
    await vi.advanceTimersByTimeAsync(21);
    expect(light).toHaveBeenCalledOnce();expect(light.mock.calls[0][0].pools).toEqual([]);
    engine.subscribe({ ...request, type: 'light', afterVersion: light.mock.calls[0][0].candidateVersion }, profile, recovery);
    await vi.advanceTimersByTimeAsync(1);expect(recovery).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20);
    expect(recovery).toHaveBeenCalledOnce();expect(recovery.mock.calls[0][0].pools).toHaveLength(1);
    expect(full).not.toHaveBeenCalled();expect(fetcher).toHaveBeenCalledTimes(2);
    const unchanged = vi.fn();
    engine.subscribe({ ...request, type: 'light', afterVersion: recovery.mock.calls[0][0].candidateVersion }, profile, unchanged);
    await vi.advanceTimersByTimeAsync(1);expect(unchanged).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60);expect(full).toHaveBeenCalledOnce();expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('cooldown suppresses subsequent HTTP 429 requests', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('', { status: 429, headers: { 'retry-after': '60' } }));
    const http = new SourceHttp(fetcher), signal = new AbortController().signal;
    await expect(http.read('https://source.test/1', {}, signal, 0)).rejects.toThrow('HTTP_429');
    await expect(http.read('https://source.test/2', {}, signal, 0)).rejects.toThrow('RATE_LIMITED');expect(fetcher).toHaveBeenCalledOnce();
  });
  it('cancels only one shared HTTP consumer and preserves the original cache age', async () => {
    let complete!: (r: Response) => void;
    const fetcher = vi.fn<typeof fetch>((_url, init) => new Promise((resolve) => { complete = resolve;expect(init?.credentials).toBe('omit'); }));
    const http = new SourceHttp(fetcher), one = new AbortController(), two = new AbortController();
    const first = http.response('https://source.test/shared', {}, one.signal, 30000);
    const second = http.response('https://source.test/shared', {}, two.signal, 30000);
    one.abort();await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(false);
    complete(new Response('[]'));const result = await second;
    expect(await http.response('https://source.test/shared', {}, two.signal, 30000)).toEqual(result);
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it('a failed subscriber does not prevent the other stage from completing', async () => {
    const engine = engineFor(vi.fn<typeof fetch>(async () => new Response(JSON.stringify([raw]))));
    engine.subscribe({ ...request, type: 'light' }, profile, () => { throw new Error('consumer failure'); });
    const result = await new Promise<PoolSourceEvent>((resolve) => engine.subscribe({ ...request, type: 'full' }, profile, resolve));
    expect(result.pools).toHaveLength(1);
  });
});

describe('scope and untrusted data', () => {
  it('queries only active hot endpoints against common currencies without widening their filters', () => {
    const p = { ...profile, hot: [a(5), a(6)] };
    const hot = directoryQueries({ ...request, tokenIn: a(5), tokenOut: a(6) }, p, []);
    expect(hot).toEqual([{ tokens: [a(5), a(6)], counterparts: [a(0), a(2), a(9)] }]);
    const mixed = directoryQueries({ ...request, tokenIn: a(5) }, p, []);
    expect(mixed.find((q) => q.tokens.includes(a(5)))?.counterparts).toEqual([a(0), a(2), a(9)]);
    expect(mixed.find((q) => q.tokens.includes(a(3)))?.counterparts).toContain(a(5));
  });
  it('limits routes to endpoint counterparts and a common bridge, including short routes', () => {
    const evidence: SourcePool[] = [
      { ...pools()[0], id: a(10), token0: a(3), token1: a(4) },
      { ...pools()[0], id: a(11), token0: a(6), token1: a(7) },
    ];
    const routes = currencyPaths({ ...request, tokenIn: a(3), tokenOut: a(7) }, { ...profile, hot: [] }, evidence);
    expect(routes).toContainEqual([a(3), a(4), a(2), a(6), a(7)]);
    expect(routes).not.toContainEqual([a(3), a(4), a(6), a(7)]);
    const internal = currencyPaths({ ...request, tokenIn: a(3), tokenOut: a(7), marketContext: {
      input: a(3), output: a(6), fixedHops: 1, blocked: [a(7)], fundraising: [a(6)] } }, profile, evidence);
    expect(internal).toContainEqual([a(3), a(4), a(2), a(6)]);
  });
  it('rejects wrong-chain records and forged V4 identity; does not reuse risk fields or calldata', () => {
    expect(parseSourcePools('dexscreener', [{ ...raw, chainId: 'ethereum' }], a(3), profile)).toEqual([]);
    const supplied = parseSourcePools('goplus', { code: 1, result: { [a(3)]: { dex: [
      { liquidity_type: 'UniV2', pair: a(7), liquidity: '10', pool_fee: '0.003', calldata: '0xevil' },
      { liquidity_type: 'UniV4', pair: a(6) },
    ] } } }, a(3), profile);
    expect(supplied).toHaveLength(1);expect(supplied[0].fee).toBe(3000);expect(supplied[0]).not.toHaveProperty('calldata');
    const k = { currency0: a(2), currency1: a(3), fee: 3000, tickSpacing: 60, hooks: a(0) };
    expect(mergePools([[{ ...pools()[0], protocol: 2, manager: a(8), id: `0x${'11'.repeat(32)}`, key: k }]])).toEqual([]);
  });
  it('keeps low fee and unknown depth alongside deep pools', () => {
    const deep = Array.from({ length: 12 }, (_, i) => ({ ...pools()[0], id: a(20 + i), fee: 10000, observations: [
      { source: 'dexscreener' as const, metric: 'usd' as const, value: String(1000 + i), fetchedAt: Date.now() }] }));
    const cheap = { ...pools()[0], id: a(50), fee: 500, observations: [] };
    const unknown = { ...pools()[0], id: a(51), fee: 3000, observations: [] };
    const selected = selectSourcePools([...deep, cheap, unknown]);expect(selected).toHaveLength(8);
    expect(selected).toContain(cheap);expect(selected).toContain(unknown);
  });
  it('bounds parent combinations before enumeration for large third-party directories', () => {
    const many = Array.from({ length: 2000 }, (_, i) => ({ ...pools()[0], id: a(10000 + i), token0: i < 1000 ? a(3) : a(4), token1: a(100 + i) }));
    const result = currencyPathPlan({ ...request, tokenIn: a(3), tokenOut: a(4) }, profile, many);
    expect(result.pruned).toBe(true);expect(result.paths.length).toBeLessThan(300);
    expect(result.paths).toContainEqual([a(3), a(4)]);
  });
  it('treats checksummed WETH and native ETH as one currency node', () => {
    const wrappedNative = '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73' as Address;
    const paths = currencyPaths({ ...request, tokenOut: a(0) }, { ...profile, wrappedNative }, []);
    expect(paths).toEqual([[a(2), wrappedNative.toLowerCase()]]);
  });
  it('reads Robinhood Pools nested identities and raw liquidity without calling raw L USD', () => {
    const key = { currency0: a(2), currency1: a(3), fee: 500, tickSpacing: 10, hooks: a(0) };
    const result = parseSourcePools('rhpools', { chain_id: 4663, snapshot: { timestamp: '1790868356' }, pools: [{
      protocol: 'v4', pool_id: computeV4PoolId(key), manager_address: a(8), currency0: { address: a(2) }, currency1: { address: a(3) },
      fee: { configured_raw: '500' }, pool_key: { ...key, fee: undefined, fee_raw: '500', tick_spacing: '10' },
      liquidity: { status: 'available', active_liquidity_raw: '900719925474099300000', reserve0_raw: null },
    }] }, a(3), profile);
    expect(result).toHaveLength(1);expect(result[0].key).toEqual(key);
    expect(result[0].observations).toEqual([{ source: 'rhpools', metric: 'liquidity', value: '900719925474099300000',
      fetchedAt: expect.any(Number), updatedAt: 1790868356000 }]);
  });
});

describe('schema 5', () => {
  const key = { currency0: a(2), currency1: a(3), fee: 3000, tickSpacing: 60, hooks: a(0) };
  const hash = `0x${'11'.repeat(32)}`;
  const response = (overrides = {}) => ({ schemaVersion: 5, chainId: 4663, status: 'READY', coverageStatus: 'COMPLETE',
    tokens: [a(3)], counterpartTokens: [a(2)], finalizedBlock: '9007199254740993', finalizedBlockHash: hash, datasetRevision: '9007199254740994',
    pools: [{ ...key, poolManager: a(8), poolId: computeV4PoolId(key), initializedBlock: '1', initializedBlockHash: hash }], nextCursor: null, ...overrides });
  it('validates both query sets and full identity without rounding integer fields', () => {
    const parsed = parseFilteredDirectoryPage(JSON.stringify(response()), 4663, [a(3)], [a(2)], 1000);
    expect(parsed.snapshot.finalizedBlock).toBe(9007199254740993n);
    expect(() => parseFilteredDirectoryPage(JSON.stringify(response({ counterpartTokens: [a(4)] })), 4663, [a(3)], [a(2)], 1000)).toThrow();
  });
  it('uses explicit pair filters and shares pagination budget', async () => {
    const queries: unknown[] = [], states: unknown[] = [];
    const http = new SourceHttp(vi.fn<typeof fetch>(async (_url, init) => {
 queries.push(JSON.parse(String(init?.body)));
      const q = queries[queries.length - 1] as { tokens: string[]; counterpartTokens: string[] };
      return new Response(JSON.stringify(response({ tokens: q.tokens, counterpartTokens: q.counterpartTokens, pools: [] })));
    }));
    await runProvider('directory', { request: { ...request, tokenOut: a(5) }, profile: { ...profile,
      directory: { chainId: 4663, endpoint: 'https://directory.test/v2', cacheMs: 30000, timeoutMs: 100, pageSize: 1000 } },
      goPlus: vi.fn(), http, signal: new AbortController().signal, allPools: () => [], update: (_p, s) => states.push(s) });
    expect(queries.some((q) => (q as { tokens: string[] }).tokens.includes(a(5)))).toBe(true);
    expect(queries.every((q) => (q as { counterpartTokens: string[] }).counterpartTokens.length > 0)).toBe(true);
  });
  it('starts one coalesced directory supplement from relevant evidence before another source times out', async () => {
    vi.useFakeTimers();
    const queries: { tokens: Address[]; counterpartTokens: Address[]; at: number }[] = [];
    const start = Date.now(), full = vi.fn();
    const fetcher = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).includes('goplus')) return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
      if (String(url).includes('dexscreener')) {
        await new Promise((r) => setTimeout(r, 200));
        return new Response(JSON.stringify([{ ...raw, baseToken: { address: a(3) }, quoteToken: { address: a(4) } }]));
      }
      const q = JSON.parse(String(init?.body));queries.push({ ...q, at: Date.now() - start });
      return new Response(JSON.stringify(response({ tokens: q.tokens, counterpartTokens: q.counterpartTokens, pools: [] })));
    });
    const p = { ...profile, lightMs: 1000, timeoutMs: 20000,
      directory: { chainId: 4663, endpoint: 'https://directory.test/v2', cacheMs: 30000, timeoutMs: 20000, pageSize: 1000 } };
    const engine = engineFor(fetcher);engine.subscribe({ ...request, type: 'full' }, p, full);
    await vi.advanceTimersByTimeAsync(199);
    const initial = queries.length;expect(initial).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(100);expect(queries).toHaveLength(initial);
    await vi.advanceTimersByTimeAsync(2);
    const supplement = queries.slice(initial);expect(supplement.length).toBeGreaterThan(0);
    expect(supplement.every((q) => q.at === 300)).toBe(true);
    expect(supplement.some((q) => q.tokens.includes(a(4)))).toBe(true);
    expect(full).not.toHaveBeenCalled();
    const allPairs = queries.flatMap((q) => q.tokens.flatMap((t) => q.counterpartTokens.map((c) => [t, c].sort().join(':'))));
    expect(new Set(allPairs).size).toBe(allPairs.length);
    const queryCount = queries.length;
    await vi.advanceTimersByTimeAsync(10000);
    expect(full).toHaveBeenCalledOnce();expect(queries).toHaveLength(queryCount);
    expect(full.mock.calls[0][0].coverage).toBe('partial');expect(vi.getTimerCount()).toBe(0);
  });
  it('retracts old pages after cursor 409 and restarts the filtered group once', async () => {
    const oldKey = { ...key, currency1: a(5) }, newKey = { ...oldKey, fee: 500 };
    const row = (k: typeof key) => ({ ...k, poolManager: a(8), poolId: computeV4PoolId(k), initializedBlock: '1', initializedBlockHash: hash });
    const published: SourcePool[][] = [];let starts = 0;
    const http = new SourceHttp(vi.fn<typeof fetch>(async (url, init) => {
      const q = JSON.parse(String(init?.body));const hot = q.tokens.includes(a(5));
      if (hot && new URL(String(url)).searchParams.has('cursor')) return new Response('', { status: 409 });
      if (hot) starts++;
      return new Response(JSON.stringify(response({ tokens: q.tokens, counterpartTokens: q.counterpartTokens,
        pools: hot ? [row(starts === 1 ? oldKey : newKey)] : [], nextCursor: hot && starts === 1 ? 'old' : null })));
    }));
    await runProvider('directory', { request: { ...request, tokenOut: a(5) }, profile: { ...profile,
      directory: { chainId: 4663, endpoint: 'https://directory.test/v2', cacheMs: 30000, timeoutMs: 100, pageSize: 1000 } },
      goPlus: vi.fn(), http, signal: new AbortController().signal, allPools: () => [], update: (p) => published.push(p) });
    expect(starts).toBe(2);
    expect(published.some((p) => p.some((pool) => pool.id === computeV4PoolId(oldKey)))).toBe(true);
    expect(published[published.length - 1].map((p) => p.id)).toEqual([computeV4PoolId(newKey)]);
  });
});

describe('legacy worker transport fallback', () => {
  it('serves worker and risk from one HTTP request; cancelling the worker keeps risk alive', async () => {
    clearRiskCache();
    let complete!: (response: Response) => void;
    const fetcher = vi.fn<typeof fetch>(() => new Promise((resolve) => { complete = resolve; }));
    vi.stubGlobal('fetch', fetcher);
    const port = { postMessage: vi.fn<(v: WorkerInput) => void>(), terminate: vi.fn(),
      onmessage: null as ((e: MessageEvent<WorkerOutput>) => void) | null, onerror: null, onmessageerror: null };
    const service = createPoolSourceService(() => profile, () => port);
    const cancel = service.subscribe({ ...request, type: 'full' }, () => {});
    try {
      port.onmessage!({ data: { kind: 'ready' } } as MessageEvent<WorkerOutput>);
      const risk = new GoPlusClient().getTokenSecurity(4663, a(3));
      port.onmessage!({ data: { kind: 'goplus-read', id: 1, chainId: 4663, token: a(3), maxAgeMs: 30000 } } as MessageEvent<WorkerOutput>);
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
      port.onmessage!({ data: { kind: 'goplus-cancel', id: 1 } } as MessageEvent<WorkerOutput>);
      expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(false);
      complete(new Response(JSON.stringify({ code: 1, result: { [a(3)]: { buy_tax: '0.01', dex: [] } } })));
      expect(await risk).toMatchObject({ buy_tax: '0.01' });
      port.onmessage!({ data: { kind: 'goplus-read', id: 2, chainId: 4663, token: a(3), maxAgeMs: 30000 } } as MessageEvent<WorkerOutput>);
      await vi.waitFor(() => expect(port.postMessage).toHaveBeenCalledWith(expect.objectContaining({ kind: 'goplus-result', id: 2,
        result: expect.objectContaining({ payload: expect.objectContaining({ buy_tax: '0.01' }) }) })));
      expect(port.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'goplus-result', id: 1 }));
      expect(getCachedRisk(buildRiskCacheKey(4663, a(3)))).toMatchObject({ buy_tax: '0.01' });
      expect(fetcher).toHaveBeenCalledOnce();
    } finally { cancel();vi.unstubAllGlobals();clearRiskCache(); }
  });
  it('uses the same engine when Worker is absent without requiring caller changes', async () => {
    const engine = engineFor(vi.fn<typeof fetch>(async () => new Response(JSON.stringify([raw]))));
    const service = createPoolSourceService(() => ({ ...profile, networks: { dexscreener: 'robinhood' } }),
      () => { throw new Error('Worker unsupported'); }, async () => engine);
    const results = await Promise.all(['light', 'full'].map((type) => new Promise<PoolSourceEvent>((resolve) => service.subscribe({ ...request, type: type as 'light' | 'full' }, resolve))));
    expect(results.map((r) => r.type)).toEqual(['light', 'full']);expect(results[1].pools).toHaveLength(1);
  });
  it('recovers from handshake timeout and ignores cancelled listeners', async () => {
    vi.useFakeTimers();const engine = engineFor(vi.fn<typeof fetch>(async () => new Response(JSON.stringify([raw]))));
    const port = { postMessage: vi.fn<(v: WorkerInput) => void>(), terminate: vi.fn(),
      onmessage: null as ((e: MessageEvent<WorkerOutput>) => void) | null, onerror: null, onmessageerror: null };
    const service = createPoolSourceService(() => profile, () => port, async () => engine), callback = vi.fn();
    service.subscribe({ ...request, type: 'light' }, callback)();
    service.subscribe({ ...request, type: 'full' }, callback);
    await vi.advanceTimersByTimeAsync(2200);
    expect(port.terminate).toHaveBeenCalledOnce();expect(port.postMessage).not.toHaveBeenCalled();expect(callback).toHaveBeenCalledOnce();
  });
  it('dispatches after ready, then replays only outstanding stages after a runtime failure', async () => {
    const engine = engineFor(vi.fn<typeof fetch>(async () => new Response(JSON.stringify([raw]))));
    const port = { postMessage: vi.fn<(v: WorkerInput) => void>(), terminate: vi.fn(),
      onmessage: null as ((e: MessageEvent<WorkerOutput>) => void) | null,
      onerror: null as ((e: ErrorEvent) => void) | null, onmessageerror: null };
    const fallback = vi.fn(async () => engine), service = createPoolSourceService(() => profile, () => port, fallback);
    const light = vi.fn();service.subscribe({ ...request, type: 'light' }, light);
    const full = new Promise<PoolSourceEvent>((resolve) => service.subscribe({ ...request, type: 'full' }, resolve));
    expect(port.postMessage).not.toHaveBeenCalled();
    port.onmessage!({ data: { kind: 'ready' } } as MessageEvent<WorkerOutput>);
    expect(port.postMessage).toHaveBeenCalledTimes(2);expect(fallback).not.toHaveBeenCalled();
    port.onmessage!({ data: { kind: 'result', id: 1, event: { type: 'light' } } } as MessageEvent<WorkerOutput>);
    port.onerror!({} as ErrorEvent);expect((await full).pools).toHaveLength(1);
    expect(light).toHaveBeenCalledOnce();expect(port.terminate).toHaveBeenCalledOnce();expect(fallback).toHaveBeenCalledOnce();
  });
});

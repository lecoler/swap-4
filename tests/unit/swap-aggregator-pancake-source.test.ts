import { describe, expect, it, vi } from 'vitest';
import { toHex, type Address, type Hex } from 'viem';
import { computeInfinityPoolId } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { parsePancakePools, pancakePair } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/pancake';
import { PoolSourceEngine } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/engine';
import { runProvider, SourceHttp } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/providers';
import { getPoolSourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/profiles';
import { mergePools } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/identity';
import { sourceFastRoutes } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/source-fast-routes';
import { createDiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { BSC_AGGREGATOR_PROFILE } from '../../src/ecosystems/evm/domains/swap-aggregator/config/bsc';
import type { PoolSourceEvent, SourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const hash = (n: number) => `0x${n.toString(16).padStart(64, '0')}` as Hex;
const request = { chainId: 56, tokenIn: a(1), tokenOut: a(2) };
const profile: SourceProfile = { chainId: 56, revision: 'test', common: [a(1)], hot: [], wrappedNative: a(9), managers: [],
  infinitySources: [{ protocol: 4, manager: a(4) }, { protocol: 5, manager: a(5) }],
  networks: {}, pancake: { endpoint: 'https://proxy.test/pools/quote2' }, lightMs: 10, timeoutMs: 500, cacheMs: 30000 };
const tokens = { token0: { address: a(1), decimals: 18 }, token1: { address: a(2), decimals: 6 } };
const pair = { ...tokens, protocol: 'v2', address: a(10), reserve0: '900719925474099312345678', reserve1: '0' };
const body = (pools: unknown[] = [pair], overrides = {}) => JSON.stringify({ chainId: 56, updatedAt: 1000, pools, ...overrides });
const transitBody = JSON.stringify({ schemaVersion: 1, chainId: 56, tokenIn: a(1), tokenOut: a(2), status: 'ready', coverage: 'partial',
  pools: [{ id: a(10), protocol: 0, token0: a(1), token1: a(2), factory: a(8) }] });
const transitProfile = { ...profile, transit: { endpoint: 'https://proxy.test/pools/quote' }, tokenDecimals: { [a(1)]: 18, [a(2)]: 6 } };
const subscribe = (engine: PoolSourceEngine, type: 'light' | 'full', p = profile) =>
  new Promise<PoolSourceEvent>((resolve) => engine.subscribe({ ...request, type }, p, resolve));

describe('Pancake candidate source', () => {
  it('enables only BSC, using the existing chain configuration', () => {
    expect(getPoolSourceProfile(56)?.pancake?.endpoint).toBe('https://api.muskswap.club/pools/quote2');
    for (const chain of [1, 8453, 42161, 4663, 196, 860621]) expect(getPoolSourceProfile(chain)?.pancake).toBeUndefined();
  });
  it('preserves raw integers and timestamps without treating reserves as USD or execution state', () => {
    const pools = parsePancakePools(body([pair, { ...tokens, protocol: 'v3', address: a(11), fee: 500, liquidity: '12345678901234567890',
      sqrtRatioX96: '123', tick: 4, calldata: 'untrusted', spender: a(77) }]), request, profile, 2000);
    expect(pools.map((p) => p.protocol)).toEqual([0, 1]);
    expect(pools[0].observations).toEqual([
      { source: 'pancake', metric: 'reserve0', value: pair.reserve0, fetchedAt: 2000, updatedAt: 1000 },
      { source: 'pancake', metric: 'reserve1', value: '0', fetchedAt: 2000, updatedAt: 1000 },
    ]);
    expect(pools[1]).toMatchObject({ fee: 500, observations: [{ metric: 'liquidity', value: '12345678901234567890' }] });
    expect(pools[1]).not.toHaveProperty('spender');expect(pools[1]).not.toHaveProperty('sqrtRatioX96');
    expect(pools.every((p) => p.observations.every((o) => o.metric !== 'usd'))).toBe(true);
    expect(mergePools([pools, pools])).toHaveLength(2);
  });
  it('retains unresolved CL/Bin hints without accepting keys that fail the PoolId hash', () => {
    const pools = parsePancakePools(body([
      { ...tokens, protocol: 'infinityCl', id: hash(1), poolManager: a(4), dynamic: true, fee: 0, liquidity: '100', tickSpacing: 50 },
      { ...tokens, protocol: 'infinityBin', id: hash(2), poolManager: a(5), dynamic: false, fee: 201, binStep: 10,
        activeId: 42, reserveOfBin: { 42: { reserveX: '1', reserveY: '2' }, 43: { reserveX: '1000', reserveY: '2000' } } },
      { ...tokens, protocol: 'infinityCl', id: hash(3), poolManager: a(99), fee: 500 },
    ]), request, profile, 2000);
    expect(pools.map((p) => p.protocol)).toEqual([4, 5]);
    expect(pools.every((p) => !p.infinityKey && p.fee === undefined)).toBe(true);
    expect(pools[1].observations).toEqual([]); // Bin ranges do not become total/current reserves.
  });
  it('reconstructs the observed CL key locally from fee, tick spacing and hook bitmap', () => {
    const key = { currency0: a(0), currency1: '0x87033d521f1a5db206860f2688ca161719f85187' as Address,
      hooks: '0x9a9b5331ce8d74b2b721291d57de696e878353fd' as Address,
      poolManager: '0xa0ffb9c1ce1fe56963b0321b32e7a0302114058b' as Address, fee: 67,
      parameters: toHex(0x0a0055, { size: 32 }) };
    const row = { protocol: 'infinityCl', id: '0x1da0ad2e54147b95fa88e01a8d66576c820227b99d5ca15ab890745cd1198d00',
      token0: { address: key.currency0 }, token1: { address: key.currency1 }, poolManager: key.poolManager,
      fee: 67, dynamic: false, hooks: key.hooks, hooksRegistrationBitmap: '0x0055', tickSpacing: 10, liquidity: '5771674122762870365871' };
    const p = { ...profile, infinitySources: [{ protocol: 4 as const, manager: key.poolManager }] };
    expect(parsePancakePools(body([row]), request, p, 2000)[0].infinityKey).toEqual(key);
    for (const change of [{ fee: 68 }, { tickSpacing: 11 }, { hooks: a(1) }, { hooksRegistrationBitmap: '0x10000' }])
      expect(parsePancakePools(body([{ ...row, ...change }]), request, p, 2000)[0].infinityKey).toBeUndefined();
  });
  it('uses the dynamic flag and supports Bin parameters; omitted zero hook fields require an exact hash match', () => {
    for (const protocol of ['infinityCl', 'infinityBin'] as const) {
      const cl = protocol === 'infinityCl', key = { currency0: a(1), currency1: a(2), hooks: a(0),
        poolManager: cl ? a(4) : a(5), fee: cl ? 0x800000 : 201, parameters: toHex(10n << 16n, { size: 32 }) };
      const row = { ...tokens, protocol, id: computeInfinityPoolId(key), poolManager: key.poolManager,
        dynamic: cl, fee: cl ? 500 : 201, tickSpacing: 10, binStep: 10 };
      expect(parsePancakePools(body([row]), request, profile, 2000)[0].infinityKey).toEqual(key);
      expect(parsePancakePools(body([{ ...row, id: hash(42) }]), request, profile, 2000)[0].infinityKey).toBeUndefined();
    }
  });
  it('rejects malformed identity fields and mismatched chains', () => {
    expect(() => parsePancakePools(body([], { chainId: 1 }), request, profile, 2000)).toThrow('INVALID_PANCAKE_RESPONSE');
    expect(() => parsePancakePools(body([], { pools: {} }), request, profile, 2000)).toThrow('INVALID_PANCAKE_RESPONSE');
    expect(parsePancakePools(body([null, { ...pair, address: hash(1) }, { ...pair, token1: tokens.token0 },
      { ...pair, protocol: 'v3', fee: -1 }, { ...pair, protocol: 'stable' }]), request, profile, 2000)).toEqual([]);
  });
  it('uses funding endpoints for internal markets, retaining native zero and avoiding fixed-token queries', async () => {
    const r = { ...request, marketContext: { input: a(0), output: a(3), fixedHops: 1, blocked: [a(2)], fundraising: [a(3)] } };
    expect(pancakePair(r)).toEqual({ addressA: a(0), addressB: a(3) });
    expect(pancakePair({ ...r, marketContext: { ...r.marketContext, output: a(2) } })).toBeUndefined();
    const fetcher = vi.fn<typeof fetch>(async () => new Response(body()));
    await runProvider('pancake', { request: r, profile, http: new SourceHttp(fetcher), signal: new AbortController().signal,
      goPlus: vi.fn(), honeypot: vi.fn(), update: vi.fn() });
    expect(fetcher).toHaveBeenCalledOnce();
    const url = new URL(String(fetcher.mock.calls[0][0]));
    expect(Object.fromEntries(url.searchParams)).toEqual({ chainId: '56', addressA: a(0), addressB: a(3) });
  });
  it('shares one HTTP request between light/full and repeated subscriptions', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(body()));
    const engine = new PoolSourceEngine(new SourceHttp(fetcher));
    try {
      const events = await Promise.all([subscribe(engine, 'light'), subscribe(engine, 'full')]);
      await subscribe(engine, 'full');
      expect(fetcher).toHaveBeenCalledOnce();expect(events.every((e) => e.pools.length === 1)).toBe(true);
      expect(events[1].sources.find((s) => s.source === 'pancake')).toMatchObject({ status: 'ready', pages: 1, coverage: 'partial' });
    } finally { engine.dispose(); }
  });
  it('does not hold light for a slow source, and keeps its timeout isolated from Transit', async () => {
    const fetcher = vi.fn<typeof fetch>(async (url, init) => new URL(String(url)).pathname === '/pools/quote'
      ? new Response(transitBody) : new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      }));
    const engine = new PoolSourceEngine(new SourceHttp(fetcher));
    try {
      const full = subscribe(engine, 'full', { ...transitProfile, timeoutMs: 60 });
      const light = await subscribe(engine, 'light', { ...transitProfile, timeoutMs: 60 });
      expect(light.settled).toBe(false);expect(light.pools).toHaveLength(1);
      const final = await full;expect(final.pools).toHaveLength(1);
      expect(final.sources.find((s) => s.source === 'pancake')?.status).toBe('error');
      expect(final.sources.find((s) => s.source === 'transit')?.status).toBe('ready');
    } finally { engine.dispose(); }
  });
  it('isolates 429 cooldown from other sources on the same backend', async () => {
    const fetcher = vi.fn<typeof fetch>(async (url) => new URL(String(url)).pathname === '/pools/quote2'
      ? new Response('', { status: 429, headers: { 'Retry-After': '30' } }) : new Response(transitBody));
    const http = new SourceHttp(fetcher), update = vi.fn();
    const ctx = { request, profile: transitProfile, http, update, signal: new AbortController().signal, goPlus: vi.fn(), honeypot: vi.fn() };
    await runProvider('pancake', ctx);await runProvider('pancake', ctx);await runProvider('transit', ctx);
    expect(fetcher).toHaveBeenCalledTimes(2);expect(update.mock.calls[1][1].status).toBe('error');
    expect(update.mock.lastCall?.[1]).toMatchObject({ source: 'transit', status: 'ready' });
  });
  it('keeps the original CREATE2 check on the fast route', () => {
    const p = getPoolSourceProfile(56)!, tokenIn = '0x55d398326f99059ff775485246999027b3197955', tokenOut = BSC_AGGREGATOR_PROFILE.wrappedNative;
    const r = { chainId: 56, tokenIn, tokenOut } as const;
    const real = { protocol: 'v2', address: '0x16b9a82891338f9ba80e2d6970fdda79d1eb0dae', token0: { address: tokenIn }, token1: { address: tokenOut } };
    const pools = parsePancakePools(body([real, { ...real, address: a(77) }]), r, p, 2000);
    const event = { pools } as PoolSourceEvent;
    const fast = sourceFastRoutes(createDiscoveryRequest(56, tokenIn, tokenOut), event, BSC_AGGREGATOR_PROFILE.initCodeHashes);
    expect(fast?.pools.map((pool) => pool.pool)).toEqual([real.address]);
  });
});

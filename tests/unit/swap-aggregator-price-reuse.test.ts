import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Address } from 'viem';
import { beginPricePoolDiscovery, capturePricePoolHints, pricePath, pricePoolScope, restorePricePoolHints, rememberPricePools, waitForPricePoolDiscovery } from '../../src/ecosystems/evm/domains/swap-aggregator/price-pools';
import { getTokenPrices } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/market-prices';
import type { AggregatorDeployment, Candidates, Pool, PoolSnapshot } from '../../src/ecosystems/evm/domains/swap-aggregator/types';

const mocks = vi.hoisted(() => ({ discover: vi.fn(), classify: vi.fn(), prices: vi.fn() }));
const a = (n:number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/client', () => ({
  stableHash: (value:unknown) => JSON.stringify(value),
  AggregatorClient: class { discover = mocks.discover; },
}));
vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/config', () => ({
  getAggregatorDeployment: (chainId:number) => ({ chainId, revision: 'price-flight' }),
}));
vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/market-client', () => ({
  getMarketClient: () => ({ config: { priceBases: [a(1)], priceSources: { wrappedNative: a(1) } },
    revision: 'market-flight', classify: mocks.classify, prices: mocks.prices }),
}));
const deployment = { chainId: 4663, revision: 'price-flight' } as AggregatorDeployment;
const token = (n:number) => ({ chainId: 4663, address: a(n), symbol: 'T', decimals: 18 });
const pool = (n:number, id = n + 100):Pool => ({ protocol: 0, source: a(10), reader: a(0), pool: a(id), sourceIndex: 0n,
  key: { currency0: a(1), currency1: a(n), fee: 3000, tickSpacing: 0, hooks: a(0) } });
const remember = (n:number, depth = 10n) => rememberPricePools(pricePoolScope(deployment), { pools: [pool(n)], depths: [depth] } as unknown as Candidates);
const price = (n:number) => ({ token: a(n), usdValid: true, usdPrice: { mantissa: 2n, exponent10: 0 } });
beforeEach(() => { vi.resetAllMocks(); });
afterEach(() => { vi.restoreAllMocks();vi.useRealTimers(); });

describe('market price discovery reuse', () => {
  it('does not let duplicate cleanup remove a newer discovery', async () => {
    const releaseOld = beginPricePoolDiscovery('generation', [a(9)]);releaseOld();
    const releaseNew = beginPricePoolDiscovery('generation', [a(9)]);releaseOld();
    let finished = false;
    const waiting = waitForPricePoolDiscovery('generation', a(9)).then(() => { finished = true; });
    await Promise.resolve();expect(finished).toBe(false);
    releaseNew();await waiting;expect(finished).toBe(true);
  });
  it('waits for the main token discovery and prices from its pools without another depth call', async () => {
    mocks.classify.mockResolvedValue([{ readStatus: 0 }]);
    mocks.prices.mockResolvedValue([{ token: a(2), usdValid: true, usdPrice: { mantissa: 2n, exponent10: 0 } }]);
    mocks.discover.mockReset();
    const release = beginPricePoolDiscovery(pricePoolScope(deployment), [a(2)]);
    const first = getTokenPrices(4663, [token(2)]);
    const duplicate = getTokenPrices(4663, [token(2)]);
    await vi.waitFor(() => expect(mocks.classify).toHaveBeenCalledOnce());
    expect(mocks.prices).not.toHaveBeenCalled();expect(mocks.discover).not.toHaveBeenCalled();
    rememberPricePools(pricePoolScope(deployment), { pools: [{ protocol: 0, source: a(10), pool: a(11), reader: a(0),
      key: { currency0: a(1), currency1: a(2), fee: 3000, tickSpacing: 0, hooks: a(0) } }], depths: [10n] } as unknown as Candidates);
    release();
    expect(await first).toEqual({ [a(2)]: 2 });expect(await duplicate).toEqual(await first);
    expect(mocks.prices).toHaveBeenCalledOnce();expect(mocks.discover).not.toHaveBeenCalled();
    expect(mocks.prices.mock.calls[0][1].get(a(2))[0].pool).toBe(a(11));
  });

  it('falls back when discovery finishes without a price source and isolates the chain', async () => {
    mocks.classify.mockResolvedValue([{ readStatus: 0 }]);mocks.prices.mockResolvedValue([]);
    mocks.discover.mockReset().mockResolvedValue({});
    const release = beginPricePoolDiscovery(pricePoolScope(deployment), [a(3)]);
    const waiting = getTokenPrices(4663, [token(3)]);
    await Promise.resolve();expect(mocks.discover).not.toHaveBeenCalled();
    await getTokenPrices(56, [{ ...token(3), chainId: 56 }]);
    expect(mocks.discover).toHaveBeenCalledOnce();
    release();await waiting;
    expect(mocks.discover).toHaveBeenCalledTimes(2);
  });

  it('uses published pools immediately while the main route search is still unfinished', async () => {
    mocks.classify.mockResolvedValue([{ readStatus: 0 }]);mocks.prices.mockResolvedValue([price(21)]);
    const release = beginPricePoolDiscovery(pricePoolScope(deployment), [a(21)]);
    try {
      const waiting = getTokenPrices(4663, [token(21)]);
      await vi.waitFor(() => expect(mocks.classify).toHaveBeenCalledOnce());
      remember(21);
      expect(await waiting).toEqual({ [a(21)]: 2 });
      expect(mocks.discover).not.toHaveBeenCalled();
    } finally { release(); }
  });

  it('does not wait for a slow fallback after the main quote supplies a price path', async () => {
    let finish!:() => void;
    mocks.classify.mockResolvedValue([{ readStatus: 0 }]);mocks.prices.mockResolvedValue([price(22)]);
    mocks.discover.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    const waiting = getTokenPrices(4663, [token(22)]);
    await vi.waitFor(() => expect(mocks.discover).toHaveBeenCalledOnce());
    remember(22);
    expect(await waiting).toEqual({ [a(22)]: 2 });
    finish();
  });

  it('prepares both missing sources in parallel and keeps one batched price read', async () => {
    const finishes:(() => void)[] = [];
    mocks.classify.mockResolvedValue([{ readStatus: 0 }, { readStatus: 0 }]);
    mocks.discover.mockImplementation(() => new Promise<void>((resolve) => { finishes.push(resolve); }));
    mocks.prices.mockResolvedValue([price(23), price(24)]);
    const waiting = getTokenPrices(4663, [token(23), token(24)]);
    await vi.waitFor(() => expect(mocks.discover).toHaveBeenCalledTimes(2));
    remember(23);remember(24);finishes.forEach((finish) => finish());
    expect(await waiting).toEqual({ [a(23)]: 2, [a(24)]: 2 });
    expect(mocks.prices).toHaveBeenCalledOnce();
    expect(mocks.prices.mock.calls[0][0]).toEqual([a(23), a(24)]);
  });

  it('repairs a partial cached result when a source arrives without repricing the successful side', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    mocks.classify.mockImplementation((tokens:Address[]) => Promise.resolve(tokens.map(() => ({ readStatus: 0 }))));
    mocks.discover.mockResolvedValue({});mocks.prices.mockResolvedValueOnce([price(1)]).mockResolvedValueOnce([price(25)]);
    expect(await getTokenPrices(4663, [token(1), token(25)])).toEqual({ [a(1)]: 2 });
    await getTokenPrices(4663, [token(25), token(1)]);
    expect(mocks.prices).toHaveBeenCalledOnce();
    remember(25);
    expect(await getTokenPrices(4663, [token(25), token(1)])).toEqual({ [a(1)]: 2, [a(25)]: 2 });
    expect(mocks.prices.mock.calls[1][0]).toEqual([a(25)]);
    expect(mocks.discover).toHaveBeenCalledOnce();
    // More depth observations and changes of amount do not invalidate a successful USD price.
    remember(25, 20n);await getTokenPrices(4663, [token(1), token(25)]);
    expect(mocks.prices).toHaveBeenCalledTimes(2);
  });

  it('captures paths at request time so a late source is not hidden by an in-flight empty result', async () => {
    let finish!:(value:ReturnType<typeof price>[]) => void;
    mocks.classify.mockResolvedValue([{ readStatus: 0 }]);mocks.discover.mockResolvedValue({});
    mocks.prices.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; })).mockResolvedValueOnce([price(26)]);
    const waiting = getTokenPrices(4663, [token(26)]);
    await vi.waitFor(() => expect(mocks.prices).toHaveBeenCalledOnce());
    remember(26);finish([]);expect(await waiting).toEqual({});
    expect(await getTokenPrices(4663, [token(26)])).toEqual({ [a(26)]: 2 });
    expect(mocks.prices).toHaveBeenCalledTimes(2);
  });

  it('still bounds main-discovery waiting and does not repeatedly request an unavailable price', async () => {
    vi.useFakeTimers();
    mocks.classify.mockResolvedValue([{ readStatus: 0 }]);mocks.discover.mockResolvedValue({});mocks.prices.mockResolvedValue([]);
    const release = beginPricePoolDiscovery(pricePoolScope(deployment), [a(27)]);
    try {
      const waiting = getTokenPrices(4663, [token(27)]);
      await vi.advanceTimersByTimeAsync(4_999);expect(mocks.discover).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);expect(await waiting).toEqual({});
      await vi.advanceTimersByTimeAsync(1_000);await getTokenPrices(4663, [token(27)]);
      expect(mocks.discover).toHaveBeenCalledOnce();expect(mocks.prices).toHaveBeenCalledOnce();
    } finally { release(); }
  });
});

describe('cached independent price sources', () => {
  const snapshot = (depth:bigint, sqrtPriceX96 = 1n << 96n):PoolSnapshot => ({ depth, state: depth ? 1 : 2, sqrtPriceX96,
    reserve0: 0n, reserve1: 0n, tick: 0, lpFee: 0, protocolFee: 0 });
  const observe = (scope:string, pools:Pool[], snapshots:PoolSnapshot[]) => rememberPricePools(scope,
    { pools, snapshots, depths: snapshots.map((s) => s.depth) } as unknown as Candidates);

  it.each([false, true])('selects the deep MOONCOIN/SPCX pool instead of the first ETH/USDG pool (reversed order=%s)', (reversed) => {
    // Real snapshots from block 0x492021c: ETH-side quote was $0.0009476,
    // SPCX-side quote $0.0006172; target-token virtual reserves differ by >200000x.
    const target = '0x6187fcb95dcc42a8d47c2f3906e523fee5bfd09e' as Address;
    const spcx = '0x4a0e65a3eccec6dbe60ae065f2e7bb85fae35eea' as Address;
    const usdg = '0x5fc5360d0400a0fd4f2af552add042d716f1d168' as Address;
    const values = [
      { currency: a(0), fee: 100000, tick: 1000, L: 233733221344945936n, sqrt: 133353717591942568746772852985930n },
      { currency: usdg, fee: 50000, tick: 500, L: 12010433792452n, sqrt: 2595166745866949762362285005639846954n },
      { currency: spcx, fee: 8388608, tick: 8, L: 164989758420329193169514n, sqrt: 39174561017376518140777772315871n },
    ];
    if (reversed)values.reverse();
    const scope = `mooncoin-${reversed}`;
    observe(scope, values.map((v, i) => ({ ...pool(50, 500 + i), protocol: 2, key: { currency0: v.currency, currency1: target,
      fee: v.fee, tickSpacing: v.tick, hooks: v.currency === spcx ? a(99) : a(0) } })), values.map((v) => snapshot(v.L, v.sqrt)));
    expect(pricePath(scope, target, [a(1), usdg, spcx], a(1))?.[0].key.currency0).toBe(spcx);
  });

  it('compares reserves in the target token, not raw L or quote-token decimals, across V2/V3/V4', () => {
    const scope = 'target-units', q = 1n << 96n;
    const pools:Pool[] = [
      { ...pool(81), protocol: 2, key: { ...pool(81).key, currency0: a(2) } },
      { ...pool(81, 501), protocol: 1, key: { ...pool(81).key, currency0: a(3) } },
      { ...pool(81, 502), key: { ...pool(81).key, currency0: a(81), currency1: a(90) } },
    ];
    observe(scope, pools, [snapshot(1_000_000n, q / 1_000_000n), snapshot(100n, q * 100n),
      { ...snapshot(50n), reserve0: 20_000n, reserve1: 1n }]);
    expect(pricePath(scope, a(81), [a(2), a(3), a(90)], a(1))?.[0].pool).toBe(a(502));
  });

  it('uses a deeper connected multi-hop source, skips dead ends and stays within four hops', () => {
    const scope = 'connected-depth', p = (x:number, y:number, id:number) => ({ ...pool(y, id), key: { ...pool(y).key, currency0: a(x) } });
    const pools = [p(80, 1, 600), p(80, 2, 601), p(80, 3, 602), p(3, 4, 603), p(4, 5, 604), p(5, 1, 605)];
    const snapshots = [10n, 1000n, 500n, 500n, 500n, 500n].map((d) => ({ ...snapshot(d), reserve0: d, reserve1: d }));
    observe(scope, pools, snapshots);
    expect(pricePath(scope, a(80), [a(1)], a(1))?.map((v) => v.pool)).toEqual([a(602), a(603), a(604), a(605)]);
    // Break the final connection: the isolated deep branch cannot override the usable direct pool.
    observe(scope, [pools[5]], [{ ...snapshots[5], depth: 0n, state: 2 }]);
    expect(pricePath(scope, a(80), [a(1)], a(1))?.map((v) => v.pool)).toEqual([a(600)]);
  });

  it('captures the deepest sources independently of transaction selection and restores identities without stale depth', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000), scope = 'price-hints';
    const shallow = pool(31, 301), deep = pool(31, 302), v3 = { ...pool(32), protocol: 1 as const };
    const v4 = { ...pool(33), protocol: 2 as const, key: { ...pool(33).key, currency0: a(0), hooks: a(999), fee: 8388608 } };
    rememberPricePools(scope, { pools: [shallow, deep, v3, v4], depths: [1n, 100n, 10n, 10n] } as unknown as Candidates);
    const hints = capturePricePoolHints(scope, [a(31), a(32), a(33)], [a(1)], a(1));
    expect(hints).toEqual([deep, v3, v4]);
    now.mockReturnValue(1_800_000_061_000);
    expect(pricePath(scope, a(31), [a(1)], a(1))).toBeUndefined();
    restorePricePoolHints(scope, hints);
    expect(pricePath(scope, a(31), [a(1)], a(1))?.[0].pool).toBe(deep.pool);
    expect(pricePath(scope, a(32), [a(1)], a(1))?.[0].protocol).toBe(2);
    expect(pricePath(scope, a(33), [a(1)], a(1))?.[0]).toMatchObject({ protocol: 3, key: v4.key });
    // Even a smaller fresh measured depth supersedes a cached hint; old depth was not restored.
    rememberPricePools(scope, { pools: [shallow], depths: [2n] } as unknown as Candidates);
    expect(pricePath(scope, a(31), [a(1)], a(1))?.[0].pool).toBe(shallow.pool);
    expect(pricePath('other-chain', a(31), [a(1)], a(1))).toBeUndefined();
  });
  it('does not resurrect a pool just observed to have zero depth', () => {
    const scope = 'price-zero', p = pool(36, 306);
    rememberPricePools(scope, { pools: [p], depths: [0n] } as unknown as Candidates);
    restorePricePoolHints(scope, [p]);
    expect(pricePath(scope, a(36), [a(1)], a(1))).toBeUndefined();
  });
  it('ignores absent, malformed and oversized optional cached price sources', () => {
    restorePricePoolHints('bad-hints', undefined);
    restorePricePoolHints('bad-hints', [{ ...pool(40), key: undefined }] as unknown as Pool[]);
    restorePricePoolHints('bad-hints', Array.from({ length: 9 }, () => pool(40)));
    expect(pricePath('bad-hints', a(40), [a(1)], a(1))).toBeUndefined();
  });
});

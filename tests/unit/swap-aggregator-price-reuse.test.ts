import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Address } from 'viem';
import { beginPricePoolDiscovery, capturePricePoolHints, pricePath, pricePoolScope, restorePricePoolHints, rememberPricePools, rememberPriceSourceMetadata, waitForPricePoolDiscovery } from '../../src/ecosystems/evm/domains/swap-aggregator/price-pools';
import { getTokenPrices, subscribePriceChanges } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/market-prices';
import type { AggregatorDeployment, Candidates, Pool, PoolSnapshot } from '../../src/ecosystems/evm/domains/swap-aggregator/types';

const mocks = vi.hoisted(() => ({ discover: vi.fn(), classify: vi.fn(), prices: vi.fn(), peek: vi.fn() }));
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
    revision: 'market-flight', classify: mocks.classify, prices: mocks.prices, peek: mocks.peek }),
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
  it('replaces an in-flight old path before either caller receives its price', async () => {
    mocks.classify.mockImplementation((tokens:Address[]) => Promise.resolve(tokens.map(() => ({ readStatus: 0 }))));
    let finish!: (value: ReturnType<typeof price>[]) => void;
    mocks.prices.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce([{ ...price(120), usdPrice: { mantissa: 3n, exponent10: 0 } }]);
    remember(120);
    const old = getTokenPrices(4663, [token(120)]);
    await vi.waitFor(() => expect(mocks.prices).toHaveBeenCalledOnce());
    rememberPricePools(pricePoolScope(deployment), { pools: [pool(120, 5120)], depths: [100n] } as unknown as Candidates);
    const current = getTokenPrices(4663, [token(120)]);
    finish([price(120)]);
    expect(await old).toEqual({ [a(120)]: 3 });expect(await current).toEqual({ [a(120)]: 3 });
    expect(mocks.prices.mock.calls[1][1].get(a(120))[0].pool).toBe(a(5120));
    await getTokenPrices(4663, [token(120)]);expect(mocks.prices).toHaveBeenCalledTimes(2);
  });
  it('invalidates changed reserves on the same price path but ignores duplicate and unrelated reads', async () => {
    mocks.classify.mockImplementation((tokens:Address[]) => Promise.resolve(tokens.map(() => ({ readStatus: 0 }))));
    mocks.prices.mockResolvedValueOnce([price(121)]).mockResolvedValueOnce([{ ...price(121), usdPrice: { mantissa: 4n, exponent10: 0 } }]);
    const record = (reserve: bigint) => rememberPricePools(pricePoolScope(deployment), {
      pools: [pool(121)], depths: [100n], snapshots: [{ state: 1, depth: 100n, reserve0: reserve, reserve1: 10n,
        sqrtPriceX96: 0n, tick: 0, lpFee: 0, protocolFee: 0 }],
    } as unknown as Candidates);
    record(20n);await getTokenPrices(4663, [token(121)]);
    const changed = vi.fn(), stop = subscribePriceChanges(4663, [token(121)], changed);
    try {
      record(20n);remember(122);await getTokenPrices(4663, [token(121)]);
      expect(changed).not.toHaveBeenCalled();expect(mocks.prices).toHaveBeenCalledOnce();
      record(40n);expect(changed).toHaveBeenCalledOnce();
      expect(await getTokenPrices(4663, [token(121)])).toEqual({ [a(121)]: 4 });
      expect(mocks.prices).toHaveBeenCalledTimes(2);
    } finally { stop(); }
  });
  it('uses the identified raising pool even when its zero active depth excludes it from ordinary price sources', async () => {
    const official = { protocol: 2, factory: a(10), pool: a(4107), manager: a(0), stateView: a(0), key: pool(107).key };
    const market = { readStatus: 1, launchStage: 1, executionProtocol: 2, validFields: 3n, quoteToken: a(108), pool: official };
    mocks.peek.mockReturnValue(market);mocks.classify.mockResolvedValue([market]);mocks.prices.mockResolvedValue([price(107)]);
    remember(107, 1000n); // A deep but unrelated ordinary pool must not replace the identified market.
    rememberPricePools(pricePoolScope(deployment), { pools: [pool(107, 4107)], depths: [0n] } as unknown as Candidates);
    remember(108);
    await getTokenPrices(4663, [token(107)]);
    expect(mocks.prices.mock.calls[0][1].get(a(107)).map((p:{ pool: Address }) => p.pool)).toEqual([a(4107), pool(108).pool]);
    expect(mocks.discover).not.toHaveBeenCalled();
  });
  it('notifies the page only when independent pricing sources change, including full metadata arriving after light', () => {
    remember(101);const changed = vi.fn();
    const stop = subscribePriceChanges(4663, [token(101)], changed);
    remember(101, 20n);remember(102);expect(changed).not.toHaveBeenCalled();
    rememberPricePools(pricePoolScope(deployment), { pools: [pool(101, 3001)], depths: [30n] } as unknown as Candidates);
    expect(changed).toHaveBeenCalledTimes(1);
    rememberPriceSourceMetadata(pricePoolScope(deployment), [{ pool: pool(101), marketTokens: [a(101)] }]);
    expect(changed).toHaveBeenCalledTimes(2);
    stop();rememberPricePools(pricePoolScope(deployment), { pools: [pool(101)], depths: [0n] } as unknown as Candidates);
    expect(changed).toHaveBeenCalledTimes(2);
  });
  it('prices a curve through its fundraising currency and refreshes when that currency gains a better price source', async () => {
    const curve = { readStatus: 1, executionProtocol: 4, quoteToken: a(104) };
    mocks.peek.mockImplementation((t:Address) => t === a(103) ? curve : undefined);
    mocks.classify.mockResolvedValue([curve]);mocks.prices.mockResolvedValue([price(103)]);
    remember(103);remember(104); // An unrelated ordinary pool for the curve token must not enter its price path.
    await getTokenPrices(4663, [token(103)]);
    expect(mocks.prices.mock.calls[0][1].get(a(103))[0].pool).toBe(pool(104).pool);
    const changed = vi.fn(), stop = subscribePriceChanges(4663, [token(103)], changed);
    rememberPricePools(pricePoolScope(deployment), { pools: [pool(104, 3104)], depths: [100n] } as unknown as Candidates);
    expect(changed).toHaveBeenCalledOnce();
    await getTokenPrices(4663, [token(103)]);
    expect(mocks.prices).toHaveBeenCalledTimes(2);
    expect(mocks.prices.mock.calls[1][1].get(a(103))[0].pool).toBe(a(3104));
    expect(mocks.discover).not.toHaveBeenCalled();stop();
  });
  it('reuses pending main discovery for the fundraising path instead of probing the internal token', async () => {
    const curve = { readStatus: 1, executionProtocol: 4, quoteToken: a(106) };
    mocks.peek.mockReturnValue(curve);mocks.classify.mockResolvedValue([curve]);mocks.prices.mockResolvedValue([price(105)]);
    const release = beginPricePoolDiscovery(pricePoolScope(deployment), [a(105)]);
    try {
      const job = getTokenPrices(4663, [token(105)]);
      await vi.waitFor(() => expect(mocks.classify).toHaveBeenCalledOnce());
      expect(mocks.prices).not.toHaveBeenCalled();remember(106);
      expect(await job).toEqual({ [a(105)]: 2 });
      expect(mocks.prices.mock.calls[0][1].get(a(105))[0].pool).toBe(pool(106).pool);
      expect(mocks.discover).not.toHaveBeenCalled();
    } finally { release(); }
  });
  it('reprices only the changed price source, including a previously successful price, without discovery', async () => {
    mocks.classify.mockImplementation((tokens:Address[]) => Promise.resolve(tokens.map(() => ({ readStatus: 0 }))));
    mocks.prices.mockResolvedValueOnce([price(1), price(91)]).mockResolvedValueOnce([{ ...price(91), usdPrice: { mantissa: 3n, exponent10: 0 } }]);
    remember(91);
    expect(await getTokenPrices(4663, [token(1), token(91)])).toEqual({ [a(1)]: 2, [a(91)]: 2 });
    rememberPricePools(pricePoolScope(deployment), { pools: [pool(91, 999)], depths: [100n] } as unknown as Candidates);
    expect(await getTokenPrices(4663, [token(1), token(91)])).toEqual({ [a(1)]: 2, [a(91)]: 3 });
    expect(mocks.prices.mock.calls[1][0]).toEqual([a(91)]);
    await getTokenPrices(4663, [token(1), token(91)]);
    expect(mocks.prices).toHaveBeenCalledTimes(2);expect(mocks.discover).not.toHaveBeenCalled();
  });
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
    await getTokenPrices(1, [{ ...token(3), chainId: 1 }]);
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
    remember(26);finish([]);expect(await waiting).toEqual({ [a(26)]: 2 });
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

  it('does not let extreme virtual liquidity displace a verified market, and uses observed USD liquidity without new reads', () => {
    const scope = 'market-evidence', target = a(94), official = { ...pool(94, 501), protocol: 2 };
    const thin = { ...pool(94, 502), protocol: 1 }, deep = pool(94, 503);
    rememberPriceSourceMetadata(scope, [{ pool: official, marketTokens: [target] }, { pool: thin, liquidityUsd: 100 }, { pool: deep, liquidityUsd: 10000 }]);
    expect(pricePath(scope, target, [a(1)], a(1))).toBeUndefined(); // Metadata alone is never a usable chain pool.
    observe(scope, [thin, deep], [snapshot(10n ** 30n), { ...snapshot(100n), reserve1: 100n }]);
    expect(pricePath(scope, target, [a(1)], a(1))?.[0].pool).toBe(deep.pool);
    observe(scope, [official], [snapshot(10n)]);
    expect(pricePath(scope, target, [a(1)], a(1))?.[0].pool).toBe(official.pool);
    observe(scope, [official], [snapshot(0n)]);
    expect(pricePath(scope, target, [a(1)], a(1))?.[0].pool).toBe(deep.pool);
  });

  it('replaces a former classified market and does not extend classification evidence with liquidity updates', () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_900_000_000_000), scope = 'market-replacement';
    const target = a(95), old = pool(95, 501), next = pool(95, 502), deep = pool(95, 503);
    const read = () => observe(scope, [old, next, deep], [old, next, deep].map(() => ({ ...snapshot(10n), reserve1: 10n })));
    read();
    rememberPriceSourceMetadata(scope, [{ pool: old, marketTokens: [target] }, { pool: deep, liquidityUsd: 1000 }]);
    expect(pricePath(scope, target, [a(1)], a(1))?.[0].pool).toBe(old.pool);
    rememberPriceSourceMetadata(scope, [{ pool: next, marketTokens: [target] }]);
    expect(pricePath(scope, target, [a(1)], a(1))?.[0].pool).toBe(next.pool);
    clock.mockReturnValue(1_900_000_061_000);read();
    rememberPriceSourceMetadata(scope, [{ pool: next, liquidityUsd: 1 }, { pool: deep, liquidityUsd: 1000 }]);
    expect(pricePath(scope, target, [a(1)], a(1))?.[0].pool).toBe(deep.pool);
  });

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

  it.each([false, true])('uses deep bridges at each hop even when only the thin direct bridge has external TVL (%s)', (reverse) => {
    const scope = `deep-bridges-${reverse}`;
    const p = (x:number, y:number, id:number) => ({ ...pool(y, id), key: { ...pool(y).key, currency0: a(x) } });
    const main = p(80, 2, 701), thin = p(2, 1, 702), deep = p(2, 3, 703), anchor = p(3, 1, 704);
    const entries = [{ pool: main, d: 1000n }, { pool: thin, d: 1n }, { pool: deep, d: 10000n }, { pool: anchor, d: 10000n }];
    if (reverse) entries.reverse();
    rememberPriceSourceMetadata(scope, [{ pool: main, liquidityUsd: 1000 }, { pool: thin, liquidityUsd: 10 }]);
    observe(scope, entries.map((e) => e.pool), entries.map(({ d }) => ({ ...snapshot(d), reserve0: d, reserve1: d })));
    expect(pricePath(scope, a(80), [a(1)], a(1))?.map((p) => p.pool)).toEqual([main.pool, deep.pool, anchor.pool]);
    // A quote asks for its counterparty's USD bridge independently, making
    // that counterparty the start currency of the same cached graph.
    expect(pricePath(scope, a(2), [a(1)], a(1), [a(80)])?.map((p) => p.pool)).toEqual([deep.pool, anchor.pool]);
  });
  it.each([[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].map((order) => ({ order })))(
    'ranks a partially covered USD group consistently for insertion order $order', ({ order }) => {
      const scope = `partial-usd-${order.join('-')}`, target = a(96);
      const entries = [{ pool: pool(96, 801), reserve: 100n, liquidityUsd: 100 },
        { pool: pool(96, 802), reserve: 1000n, liquidityUsd: 10 },
        { pool: pool(96, 803), reserve: 500n }];
      rememberPriceSourceMetadata(scope, entries.slice(0, 2).map(({ pool, liquidityUsd }) => ({ pool, liquidityUsd })));
      observe(scope, order.map((i) => entries[i].pool), order.map((i) => ({ ...snapshot(10n), reserve1: entries[i].reserve })));
      expect(pricePath(scope, target, [a(1)], a(1))?.[0].pool).toBe(entries[1].pool.pool);
    });
  it.each([false, true])('does not let a large parent-child reserve hide a tiny later USD reserve (%s)', (reverse) => {
    const scope = `bridge-bottleneck-${reverse}`, parent = a(97), child = a(98);
    const largeChild = { ...pool(98, 901), key: { ...pool(98).key, currency0: parent, currency1: child } };
    const tinyUsd = pool(98, 902), main = pool(97, 903);
    // Actual LABUBU/1CAKE, 1CAKE/USDT and LABUBU/WBNB reserves from the
    // three-step source audit: the apparent deep child bridge ends in a tiny pool.
    const entries = [{ pool: largeChild, state: { ...snapshot(10n), reserve0: 2372500571821680441779555n, reserve1: 436563047094864270n } },
      { pool: tinyUsd, state: { ...snapshot(10n), reserve0: 7523693814353346277610n, reserve1: 4454013810931154n } },
      { pool: main, state: { ...snapshot(10n), reserve0: 1281435064701137419820n, reserve1: 255368817848077321527284n } }];
    if (reverse) entries.reverse();
    observe(scope, entries.map((v) => v.pool), entries.map((v) => v.state));
    expect(pricePath(scope, parent, [a(1)], a(1))?.map((v) => v.pool)).toEqual([main.pool]);
  });
  it.each([false, true])('uses complete USD evidence across different quote currencies instead of extreme virtual reserves (%s)', (reverse) => {
    const scope = `complete-usd-paths-${reverse}`, target = a(99);
    const virtual = { ...pool(99, 911), protocol: 1, key: { ...pool(99).key, currency0: a(2) } }, deep = pool(99, 912);
    const entries = [{ pool: virtual, state: snapshot(10n ** 30n), liquidityUsd: 100 },
      { pool: deep, state: { ...snapshot(100n), reserve0: 100n, reserve1: 100n }, liquidityUsd: 10000 }];
    if (reverse) entries.reverse();
    rememberPriceSourceMetadata(scope, entries.map(({ pool, liquidityUsd }) => ({ pool, liquidityUsd })));
    observe(scope, entries.map((v) => v.pool), entries.map((v) => v.state));
    expect(pricePath(scope, target, [a(1), a(2)], a(1))?.[0].pool).toBe(deep.pool);
  });
  it.each([false, true])('retains the USD-deep intermediate venue before selecting a complete reference bridge (%s)', (reverse) => {
    const scope = `complete-usd-intermediate-${reverse}`, target = a(100), middle = a(101);
    const first = { ...pool(101, 921), key: { ...pool(101).key, currency0: target, currency1: middle } };
    const virtual = { ...pool(101, 922), protocol: 1 }, deep = pool(101, 923);
    const entries = [{ pool: first, state: { ...snapshot(1000n), reserve0: 1000n, reserve1: 1000n }, liquidityUsd: 1000 },
      { pool: virtual, state: snapshot(10n ** 30n), liquidityUsd: 1 },
      { pool: deep, state: { ...snapshot(100n), reserve0: 100n, reserve1: 100n }, liquidityUsd: 100 }];
    if (reverse) entries.reverse();
    rememberPriceSourceMetadata(scope, entries.map(({ pool, liquidityUsd }) => ({ pool, liquidityUsd })));
    observe(scope, entries.map((v) => v.pool), entries.map((v) => v.state));
    expect(pricePath(scope, target, [a(1)], a(1))?.map((v) => v.pool)).toEqual([first.pool, deep.pool]);
  });
  it.each([false, true])('compares a duplicate intermediate pair in the currency actually entering that hop (%s)', (reverse) => {
    const scope = `intermediate-direction-${reverse}`, target = a(103), middle = a(104);
    const first = { ...pool(104, 951), key: { ...pool(104).key, currency0: target, currency1: middle } };
    const thin = pool(104, 952), deep = pool(104, 953), direct = pool(103, 954);
    const entries = [{ pool: first, state: { ...snapshot(1000n), reserve0: 1000n, reserve1: 1000n } },
      { pool: thin, state: { ...snapshot(100n), reserve0: 1000000n, reserve1: 1n } },
      { pool: deep, state: { ...snapshot(100n), reserve0: 1n, reserve1: 100n } },
      { pool: direct, state: { ...snapshot(10n), reserve0: 10n, reserve1: 10n } }];
    if (reverse) entries.reverse();
    observe(scope, entries.map((v) => v.pool), entries.map((v) => v.state));
    expect(pricePath(scope, target, [a(1)], a(1))?.map((v) => v.pool)).toEqual([first.pool, deep.pool]);
  });
  it('ignores USD metadata gaps on dead ends, excluded currencies and branches outside the anchor or hop boundary', () => {
    const scope = 'complete-usd-noise', target = a(102);
    const virtual = { ...pool(102, 931), protocol: 1 }, deep = { ...pool(102, 932), key: { ...pool(102).key, currency0: a(2) } };
    const dead = { ...pool(102, 933), key: { ...pool(102).key, currency0: a(3) } };
    const excluded = { ...pool(102, 934), key: { ...pool(102).key, currency0: a(4) } }, afterAnchor = pool(5, 935);
    const fiveHop = [102, 6, 7, 8, 9].map((x, i) => ({ ...pool(i === 4 ? 1 : 6 + i, 940 + i),
      key: { ...pool(1).key, currency0: a(x), currency1: a(i === 4 ? 1 : 6 + i) } }));
    rememberPriceSourceMetadata(scope, [{ pool: virtual, liquidityUsd: 100 }, { pool: deep, liquidityUsd: 10000 }]);
    observe(scope, [virtual, deep, dead, excluded, afterAnchor, ...fiveHop], [snapshot(10n ** 30n),
      ...[deep, dead, excluded, afterAnchor, ...fiveHop].map(() => ({ ...snapshot(100n), reserve0: 100n, reserve1: 100n }))]);
    expect(pricePath(scope, target, [a(1), a(2)], a(1), [a(4)])?.[0].pool).toBe(deep.pool);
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

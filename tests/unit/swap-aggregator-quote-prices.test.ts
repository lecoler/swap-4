import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeAbiParameters, getAddress, parseAbiParameters, type Address, type Hex } from 'viem';
import { BSC_AGGREGATOR_DEPLOYMENT as deployment } from '../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc';
import { getAggregatorProfile } from '../../src/ecosystems/evm/domains/swap-aggregator/config/profiles';
import { computeV2PoolAddress, computeV3PoolAddress, INFINITY_HOP } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { quotedPriceLegs, quotePricePath } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-price-path';
import { pricePoolScope, rememberPricePools } from '../../src/ecosystems/evm/domains/swap-aggregator/price-pools';
import { getTokenPrices, subscribePriceChanges } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/market-prices';
import { HandlerTokenPriceClient } from '../../src/ecosystems/evm/domains/handler/handler-token-price-client';
import { buildHandlerPriceContextKey } from '../../src/ecosystems/evm/domains/handler/handler-price-context';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Candidates, RawAggregatorQuote, RouteQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/types';

const mocks = vi.hoisted(() => ({ prices: vi.fn(), classify: vi.fn(), peek: vi.fn() }));
const profile = getAggregatorProfile(56), wrapped = profile.wrappedNative;
const usd = '0x55d398326f99059ff775485246999027b3197955' as Address;
const a = (n:number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const token = (n:number) => ({ chainId: 56, address: a(n), symbol: 'T', decimals: 18 });
vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/market-client', () => ({ getMarketClient: () => ({
  config: { priceBases: [usd, wrapped], priceSources: { wrappedNative: wrapped } },
  classify: mocks.classify, prices: mocks.prices, peek: mocks.peek,
}) }));
const step = (adapter:Address, tokens:Address[], hopData:Hex[]):RouteQuote['plan']['segments'][number] => ({
  fundingAmount: 1n, amountInMax: 1n, amountOut: 2n,
  segment: { adapter, params: { tokens, hopData, recipient: a(99), context: '0x' } },
});
function v2(from:Address, to:Address, venue = 1) {
  const factory = profile.sources.v2Sources[venue].factory;
  const pool = computeV2PoolAddress(factory, from, to, profile.initCodeHashes[factory]);
  return { pool, factory, step: step(deployment.sourceAdapters![factory], [from, to], [encodeAbiParameters(parseAbiParameters('address'), [pool])]) };
}
const raw = (steps:RouteQuote['plan']['segments'], hash = 1) => ({ kind: 'swap-aggregator-v1', deployment,
  routeHash: `0x${hash.toString(16).padStart(64, '0')}`, quote: { amountIn: 1n, amountOut: 2n, feeAmount: 0n, feeToken: usd,
    plan: { feeNode: 0n, segments: steps } },
}) as RawAggregatorQuote;
const context = (value:RawAggregatorQuote) => ({ quoteResult: { sourceId: 'external:swap-aggregator', raw: value,
  requestKey: 'price-test', routeLabel: '', routeTokens: [] } satisfies QuoteResult });
const path = (value:RawAggregatorQuote, from:Address) => quotePricePath(quotedPriceLegs(value), from, [usd, wrapped], wrapped, () => undefined);
const result = (address:Address, value:bigint) => ({ token: address, usdValid: true, usdPrice: { mantissa: value, exponent10: 0 } });
beforeEach(() => {
  vi.resetAllMocks();mocks.classify.mockImplementation(async (tokens:Address[]) => tokens.map(() => ({ readStatus: 0 })));
});
afterEach(() => vi.restoreAllMocks());

describe('market prices follow the selected quote pools', () => {
  it('uses the quoted multihop pools in either direction, without a depth read or a different direct pool', () => {
    const first = v2(usd, a(11)), last = v2(a(11), a(12), 2);
    expect(path(raw([first.step, last.step]), a(12))?.map((p) => p.pool)).toEqual([last.pool, first.pool]);
    expect(path(raw([v2(a(12), a(11), 2).step, v2(a(11), usd).step]), a(12))?.map((p) => p.pool)).toEqual([last.pool, first.pool]);
    expect(path(raw([first.step]), usd)).toEqual([]);
  });
  it('decodes Pancake V3 with its pool deployer and preserves native Infinity CL/Bin keys', () => {
    const source = profile.sources.v3Sources[1], fee = 2500;
    const pool = computeV3PoolAddress(source.factory, a(13), usd, fee, profile.initCodeHashes[source.factory], source.poolDeployer);
    const v3 = step(deployment.contracts.PancakeV3Adapter!, [usd, a(13)], [encodeAbiParameters(parseAbiParameters('address,uint24'), [pool, fee])]);
    expect(path(raw([v3]), a(13))?.[0]).toMatchObject({ protocol: 2, factory: source.factory, pool, key: { fee } });
    for (const source of profile.sources.infinitySources!) {
      const key = { currency0: a(0), currency1: a(14), fee: 0x800000, hooks: a(15), poolManager: source.manager, parameters: `0x${'a00c2'.padStart(64, '0')}` as Hex };
      const leg = step(deployment.sourceAdapters![source.manager], [a(0), a(14)], [encodeAbiParameters(INFINITY_HOP, [{ key, hookData: '0x' }])]);
      expect(path(raw([step(a(0), [wrapped, a(0)], ['0x']), leg]), a(14))?.[0]).toMatchObject({
        protocol: source.protocol + 1, manager: source.manager, parameters: key.parameters, key: { hooks: getAddress(key.hooks), fee: key.fee },
      });
    }
  });
  it('keeps the V4 manager/key and does not substitute another pool for an unknown adapter', () => {
    const key = { currency0: a(0), currency1: a(16), fee: 3000, tickSpacing: 60, hooks: a(17) };
    const leg = step(deployment.contracts.UniswapV4Adapter!, [a(0), a(16)], [encodeAbiParameters(
      parseAbiParameters('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)'), [{ key, hookData: '0x' }])]);
    expect(path(raw([leg]), a(16))?.[0]).toMatchObject({ protocol: 3, manager: profile.sources.v4Sources[0].manager, key });
    expect(path(raw([step(a(999), [usd, a(16)], ['0x'])]), a(16))).toBeUndefined();
  });
  it('uses an outside bridge only after traversing the quoted pool and refuses a bridge that loops back', () => {
    const selected = v2(a(18), a(19)), bridge = quotedPriceLegs(raw([v2(a(19), usd).step]))[0].pool!;
    const legs = quotedPriceLegs(raw([selected.step]));
    expect(quotePricePath(legs, a(18), [usd], wrapped, () => [bridge])?.map((p) => p.pool)).toEqual([selected.pool, bridge.pool]);
    expect(quotePricePath(legs, a(18), [usd], wrapped, () => [legs[0].pool!, bridge])).toBeUndefined();
  });
  it('forwards the selected quote through the public price client and bypasses another pool in the candidate cache', async () => {
    const old = v2(usd, a(21)), selected = v2(usd, a(21), 2);
    rememberPricePools(pricePoolScope(deployment), { pools: [{ protocol: 0, source: old.factory, pool: old.pool, reader: a(0),
      key: { currency0: a(21), currency1: usd, fee: 0, tickSpacing: 0, hooks: a(0) } }], depths: [999999n] } as unknown as Candidates);
    mocks.prices.mockResolvedValue([result(a(21), 7n)]);
    expect(await new HandlerTokenPriceClient().getTokenPrices(56, [token(21)], undefined, context(raw([selected.step])))).toEqual({ [a(21)]: 7 });
    expect(mocks.prices.mock.calls[0][1].get(a(21))[0].pool).toBe(selected.pool);
  });
  it('does not reuse or overwrite a new route price when an old route RPC finishes late', async () => {
    const previous = context(raw([v2(usd, a(22)).step], 2)), current = context(raw([v2(usd, a(22), 2).step], 3));
    let finish!:(values:unknown[]) => void;
    mocks.prices.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; })).mockResolvedValueOnce([result(a(22), 9n)]);
    const old = getTokenPrices(56, [token(22)], previous);
    await vi.waitFor(() => expect(mocks.prices).toHaveBeenCalledOnce());
    expect(await getTokenPrices(56, [token(22)], current)).toEqual({ [a(22)]: 9 });
    finish([result(a(22), 2n)]);await old;
    expect(await getTokenPrices(56, [token(22)], current)).toEqual({ [a(22)]: 9 });
    expect(mocks.prices).toHaveBeenCalledTimes(2);
    expect(buildHandlerPriceContextKey(56, previous.quoteResult)).not.toBe(buildHandlerPriceContextKey(56, current.quoteResult));
  });
  it('prices a curve using the fundraising bridge from the same quote', async () => {
    const selected = v2(usd, a(24));
    const curve = step(deployment.contracts.FlapCurveAdapter!, [a(24), a(25)], ['0x']);
    const market = { readStatus: 1, executionProtocol: 4, quoteToken: a(24) };
    mocks.peek.mockReturnValue(market);mocks.classify.mockResolvedValue([market]);mocks.prices.mockResolvedValue([result(a(25), 5n)]);
    await getTokenPrices(56, [token(25)], context(raw([selected.step, curve], 5)));
    expect(mocks.prices.mock.calls[0][1].get(a(25)).map((p:{ pool: Address }) => p.pool)).toEqual([selected.pool]);
  });
  it('does not return a cached old pool price when the new route price is unavailable', async () => {
    mocks.prices.mockResolvedValueOnce([result(a(26), 6n)]).mockResolvedValueOnce([]);
    const first = context(raw([v2(usd, a(26)).step], 6));
    const second = context(raw([v2(usd, a(26), 2).step], 7));
    expect(await getTokenPrices(56, [token(26)], first)).toEqual({ [a(26)]: 6 });
    expect(await getTokenPrices(56, [token(26)], second)).toEqual({});
  });
  it('refreshes changed state on the selected pool but ignores a deeper competing pool', async () => {
    const selected = v2(usd, a(23)), other = v2(usd, a(23), 2), ctx = context(raw([selected.step], 4));
    const record = (p:ReturnType<typeof v2>, reserve:bigint) => rememberPricePools(pricePoolScope(deployment), {
      pools: [{ protocol: 0, source: p.factory, pool: p.pool, reader: a(0), key: { currency0: a(23), currency1: usd, fee: 0, tickSpacing: 0, hooks: a(0) } }],
      depths: [reserve], snapshots: [{ state: 1, depth: reserve, reserve0: reserve, reserve1: 10n, sqrtPriceX96: 0n, tick: 0, lpFee: 0, protocolFee: 0 }],
    } as unknown as Candidates);
    mocks.prices.mockResolvedValueOnce([result(a(23), 3n)]).mockResolvedValueOnce([result(a(23), 4n)]);
    record(selected, 10n);await getTokenPrices(56, [token(23)], ctx);
    const changed = vi.fn(), stop = subscribePriceChanges(56, [token(23)], changed, ctx);
    try {
      record(other, 99999n);await getTokenPrices(56, [token(23)], ctx);
      expect(changed).not.toHaveBeenCalled();expect(mocks.prices).toHaveBeenCalledOnce();
      record(selected, 20n);expect(changed).toHaveBeenCalledOnce();
      expect(await getTokenPrices(56, [token(23)], ctx)).toEqual({ [a(23)]: 4 });
    } finally { stop(); }
  });
});

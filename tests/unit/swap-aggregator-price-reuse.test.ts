import { describe, expect, it, vi } from 'vitest';
import type { Address } from 'viem';
import { beginPricePoolDiscovery, pricePoolScope, rememberPricePools, waitForPricePoolDiscovery } from '../../src/ecosystems/evm/domains/swap-aggregator/price-pools';
import { getTokenPrices } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/market-prices';
import type { AggregatorDeployment, Candidates } from '../../src/ecosystems/evm/domains/swap-aggregator/types';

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
});

import { describe, expect, it } from 'vitest';
import { getAggregatorProfile } from '../../src/ecosystems/evm/domains/swap-aggregator/config/profiles';
import { computeV2PoolAddress, computeV3PoolAddress } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { resolvePoolIdentity } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-identity';
import { getAggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/config';
import { isAggregatorChain } from '../../src/ecosystems/evm/domains/swap-aggregator/chain-support';
import { xlayerSourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/xlayer';
import { createXlayerMarketConfig } from '../../src/ecosystems/evm/domains/swap-aggregator/config/xlayer-markets';
const p = getAggregatorProfile(196);
const usdc = '0x74b7f16337b8972027f6196a17a631ac6de26d22', weth = '0x5a77f1443d16ee5761d310e38b62f77f726bc71c';
const algebraPool = '0xac50cd06b1672e9e41e0d5eaaad963ec3e49ea23', zero = '0x0000000000000000000000000000000000000000';
describe('X Layer aggregator migration', () => {
  it('enables the verified router without changing other chains', () => {
    expect(isAggregatorChain(196)).toBe(true);
    expect(getAggregatorDeployment(196)?.contracts.SwapExecutor).toBe('0x650942A36cB611a50a8d518af301bb5220fFFAbc');
    for (const chain of [1, 56, 4663, 8453, 42161]) expect(isAggregatorChain(chain)).toBe(true);
  });
  it('finds canonical V2 pools for every retained venue', () => {
    const pairs = [usdc, usdc, '0x04994c499e4e03e3f424f60206a08dbc93d7533c'] as const;
    const expected = ['0x50974759d958dbac777fb9d32a68b6aebcee2ee2', '0x8bc3b18232dcea4e10ecbcde6d56f2c68fe1f3c7', '0xd9c9daa466b649d3877fffeced24a9aabea2c128'];
    p.sources.v2Sources.forEach((s, i) => expect(computeV2PoolAddress(s.factory, pairs[i], p.wrappedNative, p.initCodeHashes[s.factory]).toLowerCase()).toBe(expected[i]));
    expect(p.sources.v2Sources.map((s) => p.v2FeePips[s.factory])).toEqual([3000, 2500, 3000]);
  });
  it('resolves Algebra independently of direction and dynamic fee', () => {
    const s = p.sources.v3Sources[1];
    for (const fee of [0, 500, 1972, 10000]) {
      expect(computeV3PoolAddress(s.factory, usdc, weth, fee, p.initCodeHashes[s.factory], s.poolDeployer, s.poolType).toLowerCase()).toBe(algebraPool);
      const request = { ...p.sources, tokenIn: usdc, tokenOut: weth, wrappedNative: p.wrappedNative, intermediates: [], maxHops: 4n } as const;
      expect(resolvePoolIdentity(request, { protocol: 1, address: algebraPool, token0: usdc, token1: weth, fee, tokens: new Set([weth]) }, p.initCodeHashes)?.source).toBe(s.factory);
    }
    expect(computeV3PoolAddress(s.factory, weth, usdc, 1972, p.initCodeHashes[s.factory], s.poolDeployer).toLowerCase()).not.toBe(algebraPool);
  });
  it('keeps Worker sources and price anchors chain-specific', () => {
    expect(xlayerSourceProfile().chainId).toBe(196);
    expect(xlayerSourceProfile().networks).toEqual({ dexscreener: 'xlayer', geckoterminal: 'x-layer' });
    const market = createXlayerMarketConfig({ chainId: 196, revision: 'test', executor: zero,
      contracts: { MarketLens: zero, PoolClassifier: zero, TokenPriceLens: zero } });
    expect(market.sources).toEqual([]);expect(market.priceSources.anchors[0].token).toBe(p.wrappedNative);
  });
});

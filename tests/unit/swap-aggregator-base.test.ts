import { describe, expect, it } from 'vitest';
import { baseSourceProfile, BASE_DISCOVERY_POLICY } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/base';
import { getPoolSourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/profiles';
import { subgraphQuery } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/subgraph/provider';
import { getAggregatorProfile } from '../../src/ecosystems/evm/domains/swap-aggregator/config/profiles';
import { createBaseMarketConfig } from '../../src/ecosystems/evm/domains/swap-aggregator/config/base-markets';
import { computeV2PoolAddress, computeV3PoolAddress } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { BASE_TOKEN_PROFILE } from '../../src/ecosystems/evm/config/profiles/base/tokens';
import { getAggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/config';
import { isAggregatorChain } from '../../src/ecosystems/evm/domains/swap-aggregator/chain-support';
import { getMarketConfig } from '../../src/ecosystems/evm/domains/swap-aggregator/market-config';
import { getTaxSimulatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/tax-simulator-config';

const profile = baseSourceProfile(), config = getAggregatorProfile(8453);
const zero = '0x0000000000000000000000000000000000000000', usdc = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
describe('Base aggregator integration', () => {
  it('enables the verified Base deployment and binds market and tax services to its router', () => {
    expect(isAggregatorChain(8453)).toBe(true);
    const deployment = getAggregatorDeployment(8453)!;
    expect(deployment.contracts.SwapExecutor).toBe('0x650942A36cB611a50a8d518af301bb5220fFFAbc');
    expect(getMarketConfig(8453)?.deployment.executor).toBe(deployment.contracts.SwapExecutor);
    expect(getTaxSimulatorDeployment(deployment)).toMatchObject({
      chainId: 8453, executor: deployment.contracts.SwapExecutor, quoter: deployment.contracts.FixedRouteQuoter,
    });
    expect(isAggregatorChain(1)).toBe(true);expect(isAggregatorChain(4663)).toBe(true);
  });
  it('uses Base common currencies, pool identities and all enabled V3 fees', () => {
    expect(config.maxHops).toBe(4);
    expect(config.intermediates).toEqual(BASE_TOKEN_PROFILE.commonTokens.map((t) => t.address));
    expect(BASE_DISCOVERY_POLICY.commonTokens()).toEqual(config.intermediates);
    const v2 = config.sources.v2Sources[0], v3 = config.sources.v3Sources[0];
    expect(v3.feeTiers).toEqual([100, 200, 300, 400, 500, 3000, 10000]);
    expect(computeV2PoolAddress(v2.factory, usdc, config.wrappedNative, config.initCodeHashes[v2.factory]).toLowerCase()).toBe('0x88a43bbdf9d098eec7bceda4e2494615dfd9bb9c');
    expect(computeV3PoolAddress(v3.factory, usdc, config.wrappedNative, 500, config.initCodeHashes[v3.factory]).toLowerCase()).toBe('0xd0b53d9277642d899df5c87a3966a349a798f224');
  });
  it('configures one query per protocol, V2/V3 IDs, ordinary endpoints and Base-only Honeypot support', () => {
    expect(getPoolSourceProfile(8453)).toEqual(profile);expect(profile.networks.honeypot).toBe('8453');
    const r = { chainId: 8453, tokenIn: zero, tokenOut: usdc } as const;
    for (const protocol of [0, 1]) {
      const query = subgraphQuery(r, profile, profile.subgraphs![protocol]);
      const ids = JSON.parse(query.match(/id_in:(\[[^\]]*\])/)![1]);
      expect(ids).toHaveLength(protocol ? 21 : 3);expect(new Set(ids).size).toBe(ids.length);
      expect(query).not.toContain('token0_in');
    }
    const v4 = subgraphQuery(r, profile, profile.subgraphs![2]);
    expect(v4).toContain('feeTier tickSpacing hooks');expect(v4).toContain(zero);
    expect(v4).toContain('totalValueLockedUSD');expect(v4).not.toContain(' liquidity');
    const token = '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf';
    expect(subgraphQuery({ ...r, tokenOut: token }, profile, profile.subgraphs![0])).toContain(`token1:"${token}"`);
  });
  it('uses an empty launchpad registry and the Base native-price oracle', () => {
    const market = createBaseMarketConfig({ chainId: 8453, revision: 'test', executor: zero,
      contracts: { MarketLens: zero, PoolClassifier: zero, TokenPriceLens: zero } });
    expect(market.sources).toEqual([]);expect(market.priceSources.wrappedNative).toBe(config.wrappedNative);
    expect(market.priceSources.anchors[0].oracle).toBe('0x71041dddad3595f9ced3dccfbe3d1f4b0a16bb70');
  });
});

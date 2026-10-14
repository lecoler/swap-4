import { describe, expect, it } from 'vitest';
import { arbitrumSourceProfile, ARBITRUM_DISCOVERY_POLICY } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/arbitrum';
import { getPoolSourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/profiles';
import { subgraphQuery } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/subgraph/provider';
import { getAggregatorProfile } from '../../src/ecosystems/evm/domains/swap-aggregator/config/profiles';
import { createArbitrumMarketConfig } from '../../src/ecosystems/evm/domains/swap-aggregator/config/arbitrum-markets';
import { computeV2PoolAddress, computeV3PoolAddress } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { ARBITRUM_TOKEN_PROFILE } from '../../src/ecosystems/evm/config/profiles/arbitrum/tokens';
import { getAggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/config';
import { isAggregatorChain } from '../../src/ecosystems/evm/domains/swap-aggregator/chain-support';
import { ARBITRUM_EVM_CHAIN_REGISTRATION } from '../../src/ecosystems/evm/config/registrations/arbitrum';

const profile = arbitrumSourceProfile(), config = getAggregatorProfile(42161);
const zero = '0x0000000000000000000000000000000000000000', usdc = '0xaf88d065e77c8cc2239327c5edb3a432268e5831';
describe('Arbitrum aggregator integration', () => {
  it('enables the verified same-address router and chain capabilities', () => {
    expect(isAggregatorChain(42161)).toBe(true);
    expect(getAggregatorDeployment(42161)?.contracts.SwapExecutor).toBe('0x650942A36cB611a50a8d518af301bb5220fFFAbc');
    expect(ARBITRUM_EVM_CHAIN_REGISTRATION.core.capabilities.poolDetection).toBe(true);
    expect(ARBITRUM_EVM_CHAIN_REGISTRATION.loaders.tokenPrices).toBeTypeOf('function');
    for (const chain of [1, 56, 4663, 8453]) expect(isAggregatorChain(chain)).toBe(true);
  });
  it('uses chain-scoped common currencies and canonical pool identities', () => {
    expect(config.maxHops).toBe(4);
    expect(config.intermediates).toEqual(ARBITRUM_TOKEN_PROFILE.commonTokens.map((t) => t.address));
    expect(ARBITRUM_DISCOVERY_POLICY.commonTokens()).toEqual(config.intermediates);
    const v2 = config.sources.v2Sources[0], v3 = config.sources.v3Sources[0];
    expect(v3.feeTiers).toEqual([100, 500, 3000, 10000]);
    expect(computeV2PoolAddress(v2.factory, usdc, config.wrappedNative, config.initCodeHashes[v2.factory]).toLowerCase()).toBe('0xf64dfe17c8b87f012fcf50fbda1d62bfa148366a');
    expect(computeV3PoolAddress(v3.factory, usdc, config.wrappedNative, 500, config.initCodeHashes[v3.factory]).toLowerCase()).toBe('0xc6962004f452be9203591991d15f6b388e09e8d0');
  });
  it('queries all three subgraphs with one request per protocol and excludes unsupported Honeypot', () => {
    expect(getPoolSourceProfile(42161)).toEqual(profile);
    expect(profile.networks.honeypot).toBeUndefined();
    expect(profile.subgraphs!.map((s) => s.endpoint)).toEqual([2, 3, 4].map((v) => `https://api.muskswap.club/graph/arbitrum/v${v}`));
    const r = { chainId: 42161, tokenIn: zero, tokenOut: usdc } as const;
    for (const protocol of [0, 1]) {
      const query = subgraphQuery(r, profile, profile.subgraphs![protocol]);
      const ids = JSON.parse(query.match(/id_in:(\[[^\]]*\])/)![1]);
      expect(ids).toHaveLength(protocol ? 24 : 6);expect(new Set(ids).size).toBe(ids.length);
    }
    const token = '0x912ce59144191c1204e64559fe8253a0e49e6548';
    expect(subgraphQuery({ ...r, tokenOut: token }, profile, profile.subgraphs![2])).toContain(`token1:"${token}"`);
  });
  it('provides ordinary token prices without launchpad detection RPCs', () => {
    const market = createArbitrumMarketConfig({ chainId: 42161, revision: 'test', executor: zero,
      contracts: { MarketLens: zero, PoolClassifier: zero, TokenPriceLens: zero } });
    expect(market.sources).toEqual([]);
    expect(market.priceSources.anchors[0]).toMatchObject({ token: config.wrappedNative, oracle: '0x639fe6ab55c921f74e7fac1ee960c0b6293ba612', maxAge: 3600n });
  });
});

import { getAddress, isAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import { isSelectableEvmChainId } from '../../src/config/networks';
import type {
  EvmChainRegistration,
  EvmGasProfile,
  EvmHandlerProfile,
  EvmInternalMarketAggregatorProfile,
  EvmLiquidityProfile,
  EvmRouteFiProfile,
  EvmTokenProfile,
  EvmUnifiedSwapProfile,
} from '../../src/ecosystems/evm/config/chain-registration';
import { loadEvmChainRegistration } from '../../src/ecosystems/evm/config/chain-registry';
import { installEvmChainProfilesForTest } from '../../src/ecosystems/evm/config/chain-feature-profiles';
import { getChain } from '../../src/ecosystems/evm/config/chains';
import { getRpcNodeConfig } from '../../src/ecosystems/evm/config/node';
import { getRouteFiOnchainConfig } from '../../src/ecosystems/evm/domains/routefi/onchain/config';
import { getCommonTokens, resolveDefaultTokenPair } from '../../src/ecosystems/evm/domains/tokens/common-tokens';
import { getEnabledLiquidityDexConfigs } from '../../src/ecosystems/evm/features/liquidity/config/dex-config';

interface CompleteProfileSet {
  gas: EvmGasProfile;
  tokens: EvmTokenProfile;
  liquidity: EvmLiquidityProfile;
  routeFi?: EvmRouteFiProfile;
  unified?: EvmUnifiedSwapProfile;
  handler?: EvmHandlerProfile;
  internalMarketAggregator?: EvmInternalMarketAggregatorProfile;
}

async function loadCompleteProfileSet(registration: EvmChainRegistration<number>): Promise<CompleteProfileSet> {
  const [gas, tokens, liquidity, routeFi, unified, handler, internalMarketAggregator] = await Promise.all([
    registration.loaders.gas(),
    registration.loaders.tokens(),
    registration.loaders.liquidity(),
    registration.loaders.routeFi?.(),
    registration.loaders.unified?.(),
    registration.loaders.handlerProfile?.(),
    registration.loaders.internalMarketAggregator?.(),
  ]);
  return { gas, tokens, liquidity, routeFi, unified, handler, internalMarketAggregator };
}

function expectValidAddress(address: string): void {
  expect(isAddress(address), address).toBe(true);
  if (/[a-f]/.test(address.slice(2)) && /[A-F]/.test(address.slice(2))) {
    expect(getAddress(address), address).toBe(address);
  }
}

function assertCompleteRegistration(
  registration: EvmChainRegistration<number>,
  profiles: CompleteProfileSet,
): void {
  const chainId = registration.core.descriptor.chainId;
  expect(profiles.gas.chainId).toBe(chainId);
  expect(profiles.tokens.chainId).toBe(chainId);
  expect(profiles.liquidity.chainId).toBe(chainId);
  expect(Boolean(registration.loaders.routeFi)).toBe(registration.core.capabilities.routeFi);
  expect(Boolean(profiles.routeFi)).toBe(registration.core.capabilities.routeFi);
  expect(Boolean(profiles.unified)).toBe(Boolean(registration.loaders.unified));
  expect(Boolean(registration.loaders.handlerProfile)).toBe(registration.core.capabilities.handler !== 'none');
  expect(Boolean(registration.loaders.handlerStrategy)).toBe(registration.core.capabilities.handler !== 'none');
  expect(Boolean(profiles.handler)).toBe(registration.core.capabilities.handler !== 'none');
  expect(Boolean(profiles.internalMarketAggregator)).toBe(Boolean(registration.loaders.internalMarketAggregator));

  expect(registration.core.nativeCurrency.decimals).toBeGreaterThanOrEqual(0);
  expect(registration.core.nativeCurrency.decimals).toBeLessThanOrEqual(255);
  expectValidAddress(registration.core.wrappedNative.address);
  const commonAddresses = new Set(
    profiles.tokens.commonTokens.map((token) => {
      expect(token.chainId).toBe(chainId);
      expect(token.decimals).toBeGreaterThanOrEqual(0);
      expect(token.decimals).toBeLessThanOrEqual(255);
      expectValidAddress(token.address);
      return token.address.toLowerCase();
    }),
  );
  expect(commonAddresses.has(profiles.tokens.defaultTokenOutAddress.toLowerCase())).toBe(true);
  expect(commonAddresses.has(registration.core.wrappedNative.address.toLowerCase())).toBe(true);

  if (profiles.routeFi) {
    expectValidAddress(profiles.routeFi.contracts.quoteEngine);
    expectValidAddress(profiles.routeFi.contracts.swapExecutor);
  }
  if (profiles.handler) {
    expect(profiles.handler.priceMode).toBe(registration.core.capabilities.handler);
    // Independent selection/price helpers do not change a retained legacy Handler's ABI capabilities.
    if (!registration.loaders.tokenPrices) expect(profiles.handler.poolDetection).toBe(registration.core.capabilities.poolDetection);
    else {
      expect(registration.core.capabilities.poolDetection).toBe(true);
      expect(registration.loaders.selection).toEqual(expect.any(Function));
      expect(registration.core.capabilities.selectionFailurePolicy).toBe('block');
    }
    expectValidAddress(profiles.handler.address);
  }
  if (profiles.unified) {
    expect(profiles.unified.protocolFamily).toBe('unified');
    expect(profiles.unified.protocolVersion).not.toBe('');
    expect(profiles.unified.profileRevision).not.toBe('');
    expect(profiles.unified.abiAdapterRevision).not.toBe('');
    expectValidAddress(profiles.unified.quoteFacade);
    expectValidAddress(profiles.unified.executor);
    expectValidAddress(profiles.unified.wrappedNative);
    expectValidAddress(profiles.unified.childRouter);
    expectValidAddress(profiles.unified.internalAdapter);
  }
  if (profiles.internalMarketAggregator) {
    expect(profiles.internalMarketAggregator.chainId).toBe(chainId);
    expectValidAddress(profiles.internalMarketAggregator.contracts.quoteEngine);
    expectValidAddress(profiles.internalMarketAggregator.contracts.swapExecutor);
    expectValidAddress(profiles.internalMarketAggregator.contracts.approvalSpender);
    expectValidAddress(profiles.internalMarketAggregator.contracts.internalMarketAdapter);
    for (const venue of Object.values(profiles.internalMarketAggregator.venues)) {
      if (venue.sellApprovalSpender) expectValidAddress(venue.sellApprovalSpender);
    }
  }

  expect(profiles.liquidity.dexConfigs.some((config) => config.enabled && config.dexType.endsWith('-v2'))).toBe(true);
  const hasEnabledV3 = profiles.liquidity.dexConfigs.some(
    (config) => config.enabled && config.dexType.endsWith('-v3'),
  );
  expect(hasEnabledV3).toBe(chainId !== 860621);
  for (const config of profiles.liquidity.dexConfigs) {
    expect(config.chainId).toBe(chainId);
    for (const address of [config.factory, config.router, config.positionManager, config.wrappedNative]) {
      if (address) expectValidAddress(address);
    }
  }
}

describe('EVM chain feature profile completeness', () => {
  it.each([56, 8453, 1, 42161, 860621, 196, 4663])('keeps chain %s core and feature profiles internally consistent', async (chainId) => {
    const registration = await loadEvmChainRegistration(chainId);
    const profiles = await loadCompleteProfileSet(registration);
    const legacyChain = getChain(chainId);

    assertCompleteRegistration(registration, profiles);
    expect(registration.core.nativeCurrency).toEqual(legacyChain.nativeCurrency);
    expect(registration.core.expectedBlockTimeMs).toBe(legacyChain.expectedBlockTimeMs);
    expect(registration.core.feeConfigVersion).toBe(legacyChain.feeConfigVersion);
    expect(registration.core.explorer.url).toBe(legacyChain.blockExplorerUrl);
    expect(registration.core.wrappedNative).toEqual(legacyChain.wrappedNative);
    expect(registration.core.rpcPolicy.endpointSource).toBe('rpc-json');
    expect(getRpcNodeConfig(chainId).httpNodes.length).toBeGreaterThan(0);
    expect('internalMarketAggregator' in registration.loaders).toBe(chainId === 56);
    expect('unified' in registration.loaders).toBe(chainId === 56);
  });

  it('accepts a test-only RouteFi plus standard V2/V3 registration without production registration', async () => {
    const chainId = 777_777;
    const nativeAddress = '0x0000000000000000000000000000000000000000' as const;
    const wrappedAddress = '0x1111111111111111111111111111111111111111' as const;
    const stableAddress = '0x2222222222222222222222222222222222222222' as const;
    const registration = {
      core: {
        descriptor: { chainId, key: 'fixture', name: 'Fixture EVM', iconSrc: '/fixture.png' },
        nativeCurrency: { name: 'Fixture', symbol: 'FIX', decimals: 18 },
        expectedBlockTimeMs: 1_000,
        feeConfigVersion: '1',
        explorer: { url: 'https://example.com' },
        wrappedNative: { symbol: 'WFIX', address: wrappedAddress, decimals: 18, standard: 'weth9' },
        rpcPolicy: {
          endpointSource: 'rpc-json',
          startupSelection: 'primary-only',
          fullSelection: 'idle-after-primary-content',
        },
        capabilities: {
          routeFi: true,
          handler: 'none',
          poolDetection: false,
          internalPools: [],
          marketFallback: 'strict-pair',
          riskDetection: true,
          kline: true,
          currentPrice: true,
        },
      },
      loaders: {
        gas: async () => ({ chainId, presets: [] }),
        tokens: async () => ({
          chainId,
          commonTokens: [
            { chainId, address: nativeAddress, symbol: 'FIX', decimals: 18 },
            { chainId, address: wrappedAddress, symbol: 'WFIX', decimals: 18 },
            { chainId, address: stableAddress, symbol: 'USD', decimals: 6 },
          ],
          defaultTokenOutAddress: stableAddress,
        }),
        routeFi: async () => ({
          chainId,
          contracts: {
            quoteEngine: '0x3333333333333333333333333333333333333333',
            swapExecutor: '0x4444444444444444444444444444444444444444',
          },
          defaultSlippageBps: 100,
          defaultDeadlineSeconds: 300,
        }),
        liquidity: async () => ({
          chainId,
          estimateContractGasBeforeSubmit: true,
          dexConfigs: [
            {
              chainId,
              dexType: 'uniswap-v2',
              label: 'Standard V2',
              enabled: true,
              factory: '0x5555555555555555555555555555555555555555',
              router: '0x6666666666666666666666666666666666666666',
              wrappedNative: wrappedAddress,
              sourceUrl: 'https://example.com/v2',
              verifiedAt: '2026-07-23',
            },
            {
              chainId,
              dexType: 'uniswap-v3',
              label: 'Standard V3',
              enabled: true,
              factory: '0x7777777777777777777777777777777777777777',
              positionManager: '0x8888888888888888888888888888888888888888',
              wrappedNative: wrappedAddress,
              feeTiers: [{ fee: 3000, label: '0.3%', tickSpacing: 60 }],
              sourceUrl: 'https://example.com/v3',
              verifiedAt: '2026-07-23',
            },
          ],
        }),
      },
    } as const satisfies EvmChainRegistration<typeof chainId>;

    const profiles = await loadCompleteProfileSet(registration);
    assertCompleteRegistration(registration, profiles);
    installEvmChainProfilesForTest(registration, {
      gas: profiles.gas,
      tokens: profiles.tokens,
      routeFi: profiles.routeFi,
      liquidity: profiles.liquidity,
    });

    const commonTokens = getCommonTokens(chainId);
    expect(resolveDefaultTokenPair(chainId, commonTokens).tokenOut?.address).toBe(stableAddress);
    expect(getRouteFiOnchainConfig(chainId)).toMatchObject({
      enabled: true,
      chainId,
      chainName: 'Fixture EVM',
    });
    expect(getEnabledLiquidityDexConfigs(chainId).map((config) => config.dexType)).toEqual([
      'uniswap-v2',
      'uniswap-v3',
    ]);
    expect(isSelectableEvmChainId(chainId)).toBe(false);
    await expect(loadEvmChainRegistration(chainId)).rejects.toThrow(`Unsupported selectable EVM chain ${chainId}`);
    expect(getRpcNodeConfig(chainId).httpNodes).toEqual([]);
  });
});

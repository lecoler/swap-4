import fs from 'node:fs';
import { getAddress } from 'viem';
import { beforeAll, describe, expect, it } from 'vitest';
import { isSelectableEvmChainId } from '../../src/config/networks';
import { getChainAsset } from '../../src/ecosystems/evm/assets/asset-manifest';
import { getTokenAsset } from '../../src/ecosystems/evm/assets/token-asset-manifest';
import { loadEvmChainRegistration } from '../../src/ecosystems/evm/config/chain-registry';
import { installEvmChainProfilesForTest } from '../../src/ecosystems/evm/config/chain-feature-profiles';
import { getRpcNodeConfig } from '../../src/ecosystems/evm/config/node';
import {
  X_LAYER_CHAIN_ID,
  X_LAYER_DYORSWAP_VENUE_KEY,
  X_LAYER_HANDLER_ADDRESS,
  X_LAYER_POTATOSWAP_VENUE_KEY,
  X_LAYER_QUICKSWAP_VENUE_KEY,
  X_LAYER_ROUTEFI_QUOTE_ENGINE_ADDRESS,
  X_LAYER_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  X_LAYER_UNISWAP_V3_ADAPTER_ADDRESS,
  X_LAYER_UNISWAP_V3_FACTORY_ADDRESS,
  X_LAYER_UNISWAP_V3_POSITION_MANAGER_ADDRESS,
  X_LAYER_UNISWAP_V3_QUOTER_ADDRESS,
  X_LAYER_UNISWAP_V3_ROUTER_ADDRESS,
  X_LAYER_UNISWAP_V3_VENUE_KEY,
  X_LAYER_USDC_ADDRESS,
  X_LAYER_USDT0_ADDRESS,
  X_LAYER_USDT_ADDRESS,
  X_LAYER_WETH_ADDRESS,
  X_LAYER_WOKB_ADDRESS,
} from '../../src/ecosystems/evm/config/profiles/xlayer/addresses';
import { X_LAYER_GAS_PROFILE } from '../../src/ecosystems/evm/config/profiles/xlayer/gas';
import { X_LAYER_HANDLER_PROFILE } from '../../src/ecosystems/evm/config/profiles/xlayer/handler';
import { X_LAYER_LIQUIDITY_PROFILE } from '../../src/ecosystems/evm/config/profiles/xlayer/liquidity';
import { X_LAYER_ROUTEFI_PROFILE } from '../../src/ecosystems/evm/config/profiles/xlayer/routefi';
import { X_LAYER_TOKEN_PROFILE } from '../../src/ecosystems/evm/config/profiles/xlayer/tokens';
import { X_LAYER_EVM_CHAIN_REGISTRATION } from '../../src/ecosystems/evm/config/registrations/xlayer';
import { getChain, ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { resolveDefaultTokenPair } from '../../src/ecosystems/evm/domains/tokens/common-tokens';
import {
  buildRouteFiProtocolLabels,
  buildRouteFiRouteLabel,
} from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';

const X_LAYER_CHAIN = getChain(X_LAYER_CHAIN_ID);
const X_LAYER_DESCRIPTOR = X_LAYER_EVM_CHAIN_REGISTRATION.core.descriptor;

describe('X Layer production profiles', () => {
  beforeAll(() => {
    installEvmChainProfilesForTest(X_LAYER_EVM_CHAIN_REGISTRATION, {
      gas: X_LAYER_GAS_PROFILE,
      tokens: X_LAYER_TOKEN_PROFILE,
      routeFi: X_LAYER_ROUTEFI_PROFILE,
      handlerProfile: X_LAYER_HANDLER_PROFILE,
      liquidity: X_LAYER_LIQUIDITY_PROFILE,
    });
  });

  it('keeps every production address complete and checksummed', () => {
    const addresses = [
      X_LAYER_WOKB_ADDRESS,
      X_LAYER_USDC_ADDRESS,
      X_LAYER_USDT_ADDRESS,
      X_LAYER_USDT0_ADDRESS,
      X_LAYER_WETH_ADDRESS,
      X_LAYER_ROUTEFI_QUOTE_ENGINE_ADDRESS,
      X_LAYER_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
      X_LAYER_HANDLER_ADDRESS,
      X_LAYER_UNISWAP_V3_ADAPTER_ADDRESS,
      X_LAYER_UNISWAP_V3_FACTORY_ADDRESS,
      X_LAYER_UNISWAP_V3_ROUTER_ADDRESS,
      X_LAYER_UNISWAP_V3_QUOTER_ADDRESS,
      X_LAYER_UNISWAP_V3_POSITION_MANAGER_ADDRESS,
      ...X_LAYER_LIQUIDITY_PROFILE.dexConfigs.flatMap((config) => [
        config.factory,
        'router' in config ? config.router : config.positionManager,
        config.wrappedNative,
      ]),
    ];

    for (const address of addresses) {
      expect(address).toHaveLength(42);
      expect(getAddress(address)).toBe(address);
    }
  });

  it('freezes chain facts, assets and supported capabilities', () => {
    expect(X_LAYER_DESCRIPTOR).toEqual({
      chainId: 196,
      key: 'xlayer',
      name: 'X Layer',
      iconSrc: '/assets/chains/xlayer.webp',
    });
    expect(X_LAYER_CHAIN).toMatchObject({
      id: 196,
      geckoNetwork: 'x-layer',
      expectedBlockTimeMs: 1_000,
      blockExplorerUrl: 'https://www.oklink.com/zh-hans/x-layer/evm',
    });
    expect(X_LAYER_EVM_CHAIN_REGISTRATION.core.capabilities).toEqual({
      routeFi: true,
      handler: 'internal-anchor',
      poolDetection: true,
      selectionFailurePolicy: 'block',
      internalPools: [],
      marketFallback: 'strict-pair',
      riskDetection: true,
      kline: true,
      currentPrice: true,
    });
    expect(getChainAsset(X_LAYER_CHAIN_ID).src).toBe('/assets/chains/xlayer.webp');
    expect(getTokenAsset(X_LAYER_CHAIN_ID, ZERO_ADDRESS).src).toBe(
      '/assets/native/xlayer.png',
    );
    expect(getTokenAsset(X_LAYER_CHAIN_ID, X_LAYER_WOKB_ADDRESS).src).toBe(
      '/assets/native/xlayer.png',
    );
    expect(getTokenAsset(X_LAYER_CHAIN_ID, X_LAYER_USDC_ADDRESS).src).toBe(
      '/assets/shared/usdc.webp',
    );
    expect(getTokenAsset(X_LAYER_CHAIN_ID, X_LAYER_USDT_ADDRESS).src).toBe(
      '/assets/shared/usdt.png',
    );
    expect(getTokenAsset(X_LAYER_CHAIN_ID, X_LAYER_USDT0_ADDRESS).src).toBe(
      '/assets/shared/usdt0.svg',
    );
  });

  it('freezes Token, Gas, RouteFi, Handler and X Layer liquidity profiles', () => {
    expect(X_LAYER_TOKEN_PROFILE.commonTokens.map((token) => token.symbol)).toEqual([
      'OKB',
      'WOKB',
      'USDT',
      'USD₮0',
    ]);
    expect(X_LAYER_TOKEN_PROFILE.defaultTokenOutAddress).toBe(X_LAYER_USDT_ADDRESS);
    expect(
      resolveDefaultTokenPair(X_LAYER_CHAIN_ID, [...X_LAYER_TOKEN_PROFILE.commonTokens]),
    ).toMatchObject({
      tokenIn: { symbol: 'OKB', address: ZERO_ADDRESS },
      tokenOut: { symbol: 'USDT', address: X_LAYER_USDT_ADDRESS },
    });
    expect(X_LAYER_GAS_PROFILE.presets.map((preset) => [preset.key, preset.gwei])).toEqual([
      ['standard', '0.03'],
      ['fast', '0.1'],
      ['instant', '0.5'],
    ]);
    expect(X_LAYER_ROUTEFI_PROFILE.contracts).toEqual({
      quoteEngine: X_LAYER_ROUTEFI_QUOTE_ENGINE_ADDRESS,
      swapExecutor: X_LAYER_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
    });
    expect(X_LAYER_HANDLER_PROFILE).toEqual({
      chainId: X_LAYER_CHAIN_ID,
      address: X_LAYER_HANDLER_ADDRESS,
      schemaVersion: 'xlayer-handler-v2-scientific-price',
      priceMode: 'internal-anchor',
      priceFormat: 'usd-scientific-v2',
      poolDetection: false,
      routedTax: true,
      independentTax: false,
      taxSampleWei: 1_000_000_000_000_000n,
    });
    expect(
      X_LAYER_LIQUIDITY_PROFILE.dexConfigs.map((config) => config.dexType),
    ).toEqual([
      'uniswap-v2',
      'uniswap-v3',
      'potatoswap-v2',
      'dyorswap-v2',
      'xls-v2',
      'okie-v2',
    ]);
    expect(
      X_LAYER_LIQUIDITY_PROFILE.dexConfigs.some((config) =>
        config.label.toLowerCase().includes('quick'),
      ),
    ).toBe(false);
  });

  it('uses X Layer venue metadata and a neutral unknown-route fallback', () => {
    const legs = [
      { protocolType: 0, venueKey: X_LAYER_POTATOSWAP_VENUE_KEY },
      { protocolType: 0, venueKey: X_LAYER_DYORSWAP_VENUE_KEY },
      { protocolType: 6, venueKey: X_LAYER_QUICKSWAP_VENUE_KEY },
      { protocolType: 1, venueKey: X_LAYER_UNISWAP_V3_VENUE_KEY },
    ];

    expect(buildRouteFiProtocolLabels(legs, X_LAYER_ROUTEFI_PROFILE)).toEqual([
      'PotatoSwap V2',
      'DYORSwap V2',
      'QuickSwap Algebra V3',
      'Uniswap V3',
    ]);
    expect(buildRouteFiRouteLabel(legs, X_LAYER_ROUTEFI_PROFILE)).toBe(
      'PotatoSwap V2 -> DYORSwap V2 -> QuickSwap Algebra V3 -> Uniswap V3',
    );
    expect(
      X_LAYER_ROUTEFI_PROFILE.venueMetadata[X_LAYER_DYORSWAP_VENUE_KEY],
    ).toEqual({
      label: 'DYORSwap V2',
      iconSrc: '/assets/pools/dyorswap.webp',
    });
    expect(
      X_LAYER_ROUTEFI_PROFILE.venueMetadata[X_LAYER_UNISWAP_V3_VENUE_KEY],
    ).toEqual({
      label: 'Uniswap V3',
      iconSrc: '/assets/pools/uniswapv3.webp',
    });
    expect(
      buildRouteFiProtocolLabels(
        [{ protocolType: 99, venueKey: `0x${'1'.repeat(64)}` }],
        X_LAYER_ROUTEFI_PROFILE,
      ),
    ).toEqual(['交易路径']);
  });

  it('enables descriptor, Registry, funded Handler and four RPCs atomically', async () => {
    expect(isSelectableEvmChainId(X_LAYER_CHAIN_ID)).toBe(true);
    expect(getRpcNodeConfig(X_LAYER_CHAIN_ID).httpNodes.map((node) => ({
      id: node.id,
      verifiedChainId: node.verifiedChainId,
      batchSupported: node.batchSupported,
      disabled: node.disabled,
    }))).toEqual([
      { id: 'h196-eb6b', verifiedChainId: 196, batchSupported: true, disabled: false },
      { id: 'h196-rpc', verifiedChainId: 196, batchSupported: true, disabled: false },
      { id: 'h196-1c4c', verifiedChainId: 196, batchSupported: true, disabled: false },
      { id: 'h196-xlayerrpc', verifiedChainId: 196, batchSupported: true, disabled: false },
    ]);
    await expect(loadEvmChainRegistration(X_LAYER_CHAIN_ID)).resolves.toBe(
      X_LAYER_EVM_CHAIN_REGISTRATION,
    );
    await expect(
      X_LAYER_EVM_CHAIN_REGISTRATION.loaders.handlerProfile(),
    ).resolves.toBe(X_LAYER_HANDLER_PROFILE);

    const deployment = JSON.parse(
      fs.readFileSync('ca/xlayer/deployments/x-layer-mainnet.json', 'utf8'),
    ) as {
      chainId: number;
      handlerAddress: string;
      fundingTxHash: string;
    };
    expect(deployment).toMatchObject({
      chainId: X_LAYER_CHAIN_ID,
      handlerAddress: X_LAYER_HANDLER_ADDRESS,
      fundingTxHash:
        '0x20933d53c67bc22e4ff8e00cebcf10da7a3cd3ac652b119c892ea2b6386bd3eb',
    });
  });
});

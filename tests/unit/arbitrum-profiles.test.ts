import { getAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import deployment from '../../ca/arbitrum/deployments/arbitrum-one-mainnet.json';
import { ARBITRUM_EVM_CHAIN_REGISTRATION } from '../../src/ecosystems/evm/config/registrations/arbitrum';
import {
  ARBITRUM_DAI_ADDRESS,
  ARBITRUM_ROUTEFI_QUOTE_ENGINE_ADDRESS,
  ARBITRUM_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  ARBITRUM_UNISWAP_V2_FACTORY_ADDRESS,
  ARBITRUM_UNISWAP_V2_ROUTER_ADDRESS,
  ARBITRUM_UNISWAP_V3_FACTORY_ADDRESS,
  ARBITRUM_UNISWAP_V3_POSITION_MANAGER_ADDRESS,
  ARBITRUM_USDC_ADDRESS,
  ARBITRUM_USDT0_ADDRESS,
  ARBITRUM_WETH_ADDRESS,
} from '../../src/ecosystems/evm/config/profiles/arbitrum/addresses';
import { ARBITRUM_GAS_PROFILE } from '../../src/ecosystems/evm/config/profiles/arbitrum/gas';
import { ARBITRUM_HANDLER_PROFILE } from '../../src/ecosystems/evm/config/profiles/arbitrum/handler';
import { ARBITRUM_LIQUIDITY_PROFILE } from '../../src/ecosystems/evm/config/profiles/arbitrum/liquidity';
import { ARBITRUM_ROUTEFI_PROFILE } from '../../src/ecosystems/evm/config/profiles/arbitrum/routefi';
import { ARBITRUM_TOKEN_PROFILE } from '../../src/ecosystems/evm/config/profiles/arbitrum/tokens';

const expectedAddresses = [
  ARBITRUM_WETH_ADDRESS,
  ARBITRUM_USDC_ADDRESS,
  ARBITRUM_USDT0_ADDRESS,
  ARBITRUM_DAI_ADDRESS,
  ARBITRUM_ROUTEFI_QUOTE_ENGINE_ADDRESS,
  ARBITRUM_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  ARBITRUM_UNISWAP_V2_FACTORY_ADDRESS,
  ARBITRUM_UNISWAP_V2_ROUTER_ADDRESS,
  ARBITRUM_UNISWAP_V3_FACTORY_ADDRESS,
  ARBITRUM_UNISWAP_V3_POSITION_MANAGER_ADDRESS,
  ARBITRUM_HANDLER_PROFILE.address,
] as const;

describe('Arbitrum One production profiles', () => {
  it('keeps every configured address complete and checksummed', () => {
    for (const address of expectedAddresses) {
      expect(address).toHaveLength(42);
      expect(getAddress(address)).toBe(address);
    }
  });

  it('uses the funded and verified Handler deployment record atomically', () => {
    expect(ARBITRUM_HANDLER_PROFILE).toMatchObject({
      chainId: 42161,
      address: '0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3',
      schemaVersion: 'arbitrum-handler-v2-scientific-price',
      priceMode: 'internal-anchor',
      priceFormat: 'usd-scientific-v2',
      poolDetection: false,
      routedTax: true,
      independentTax: false,
      taxSampleWei: 100_000_000_000_000n,
    });
    expect(deployment).toEqual({
      schemaVersion: 1,
      chainId: 42161,
      handlerAddress: ARBITRUM_HANDLER_PROFILE.address,
      deploymentTxHash: '0x5f4d61a4a86a4688927784c622d67a285177cc8bfdde0cd81d00b47c6e28cc2a',
      fundingTxHash: '0xd4495eae4c4ede3f8ccf241755c702d52560484152d67866499c211bed9858ac',
    });
  });

  it('keeps core, token, RouteFi and Gas profiles on Chain ID 42161', () => {
    expect(ARBITRUM_EVM_CHAIN_REGISTRATION.core).toMatchObject({
      descriptor: {
        chainId: 42161,
        key: 'arbitrum',
        name: 'Arbitrum One',
        iconSrc: '/assets/chains/arbitrum.svg',
      },
      expectedBlockTimeMs: 250,
      explorer: {
        url: 'https://arbiscan.io',
        iconSrc: '/assets/chains/arbitrum.svg',
      },
    });
    expect(ARBITRUM_TOKEN_PROFILE.commonTokens.map((token) => token.symbol)).toEqual([
      'ETH',
      'WETH',
      'USDC',
      'USD₮0',
      'DAI',
    ]);
    expect(ARBITRUM_TOKEN_PROFILE.defaultTokenOutAddress).toBe(ARBITRUM_USDC_ADDRESS);
    expect(ARBITRUM_ROUTEFI_PROFILE.contracts).toEqual({
      quoteEngine: ARBITRUM_ROUTEFI_QUOTE_ENGINE_ADDRESS,
      swapExecutor: ARBITRUM_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
    });
    expect(ARBITRUM_GAS_PROFILE.presets.map((preset) => preset.gwei)).toEqual([
      '0.03',
      '0.1',
      '0.5',
    ]);
    expect(ARBITRUM_GAS_PROFILE.fixedPriceMinimum).toBe('latest-block-base-fee');
  });

  it('reuses only the standard Uniswap V2/V3 liquidity adapters', () => {
    expect(ARBITRUM_LIQUIDITY_PROFILE.dexConfigs.map((config) => config.dexType)).toEqual([
      'uniswap-v2',
      'uniswap-v3',
    ]);
    expect(ARBITRUM_LIQUIDITY_PROFILE.dexConfigs[1]?.feeTiers).toEqual([
      { fee: 3000, label: '0.3%', tickSpacing: 60 },
      { fee: 500, label: '0.05%', tickSpacing: 10 },
      { fee: 100, label: '0.01%', tickSpacing: 1 },
      { fee: 10000, label: '1%', tickSpacing: 200 },
    ]);
  });
});

import { getAddress, isAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import { ETHEREUM_GAS_PROFILE } from '../../src/ecosystems/evm/config/profiles/ethereum/gas';
import { ETHEREUM_HANDLER_PROFILE } from '../../src/ecosystems/evm/config/profiles/ethereum/handler';
import { ETHEREUM_LIQUIDITY_PROFILE } from '../../src/ecosystems/evm/config/profiles/ethereum/liquidity';
import { ETHEREUM_ROUTEFI_PROFILE } from '../../src/ecosystems/evm/config/profiles/ethereum/routefi';
import { ETHEREUM_TOKEN_PROFILE } from '../../src/ecosystems/evm/config/profiles/ethereum/tokens';
import { ETHEREUM_EVM_CHAIN_REGISTRATION } from '../../src/ecosystems/evm/config/registrations/ethereum';

function expectChecksummedAddress(address: string): void {
  expect(isAddress(address), address).toBe(true);
  if (/[a-f]/.test(address.slice(2)) && /[A-F]/.test(address.slice(2))) {
    expect(getAddress(address), address).toBe(address);
  }
}

describe('Ethereum chain profiles', () => {
  it('enables registered aggregator selection while retaining shared capabilities', () => {
    expect(ETHEREUM_EVM_CHAIN_REGISTRATION.core).toMatchObject({
      descriptor: { chainId: 1, key: 'ethereum', name: 'Ethereum' },
      expectedBlockTimeMs: 12_000,
      capabilities: {
        routeFi: true,
        handler: 'internal-anchor',
        poolDetection: true,
        selectionFailurePolicy: 'block',
        internalPools: [],
      },
    });
  });

  it('retains the legacy Handler ABI capabilities for its remaining consumers', async () => {
    expect(ETHEREUM_HANDLER_PROFILE).toEqual({
      chainId: 1,
      address: '0xE1710aFa506B405F99A8c6800087a63aab00148D',
      schemaVersion: 'ethereum-handler-v3-scientific-price',
      priceMode: 'internal-anchor',
      priceFormat: 'usd-scientific-v2',
      poolDetection: false,
      routedTax: true,
      independentTax: false,
      taxSampleWei: 100_000_000_000_000n,
    });
    expectChecksummedAddress(ETHEREUM_HANDLER_PROFILE.address);
    await expect(ETHEREUM_EVM_CHAIN_REGISTRATION.loaders.handlerProfile()).resolves.toBe(
      ETHEREUM_HANDLER_PROFILE,
    );
  });

  it('defines the confirmed token set and USDC default pair', () => {
    expect(ETHEREUM_TOKEN_PROFILE.commonTokens.map((token) => token.symbol)).toEqual([
      'ETH',
      'WETH',
      'USDC',
      'USDT',
      'DAI',
    ]);
    expect(ETHEREUM_TOKEN_PROFILE.defaultTokenOutAddress).toBe(
      ETHEREUM_TOKEN_PROFILE.commonTokens[2]?.address,
    );
    for (const token of ETHEREUM_TOKEN_PROFILE.commonTokens) {
      expectChecksummedAddress(token.address);
      expect(token.logoUrl).toMatch(/^\/assets\//);
    }
  });

  it('maps the absolute gasPrice presets and base-fee safety policy', () => {
    expect(ETHEREUM_GAS_PROFILE).toEqual({
      chainId: 1,
      fixedPriceMinimum: 'latest-block-base-fee',
      presets: [
        { key: 'standard', labelKey: 'Standard', gwei: '0.2' },
        { key: 'fast', labelKey: 'Fast', gwei: '0.5' },
        { key: 'instant', labelKey: 'Instant', gwei: '0.75' },
      ],
    });
  });

  it('freezes RouteFi and standard Uniswap V2/V3 candidates', () => {
    expect(ETHEREUM_ROUTEFI_PROFILE).toMatchObject({
      chainId: 1,
      contracts: {
        quoteEngine: '0x8d0E9B200739D102EdDfcBA77cb1d702ed8D1032',
        swapExecutor: '0xE017950655792c18DA965De44394BB19eDa3d309',
      },
      defaultSlippageBps: 100,
      defaultDeadlineSeconds: 1_200,
    });
    for (const address of Object.values(ETHEREUM_ROUTEFI_PROFILE.contracts)) {
      expectChecksummedAddress(address);
    }
    expect(ETHEREUM_LIQUIDITY_PROFILE.dexConfigs.map((config) => config.dexType)).toEqual([
      'uniswap-v2',
      'uniswap-v3',
    ]);
    expect(ETHEREUM_LIQUIDITY_PROFILE.dexConfigs[1]?.feeTiers).toEqual([
      { fee: 3000, label: '0.3%', tickSpacing: 60 },
      { fee: 500, label: '0.05%', tickSpacing: 10 },
      { fee: 100, label: '0.01%', tickSpacing: 1 },
      { fee: 10000, label: '1%', tickSpacing: 200 },
    ]);
  });
});

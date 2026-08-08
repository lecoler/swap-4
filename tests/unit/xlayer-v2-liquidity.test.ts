import { decodeFunctionData, getAddress } from 'viem';
import { beforeAll, describe, expect, it } from 'vitest';
import { installEvmChainProfilesForTest } from '../../src/ecosystems/evm/config/chain-feature-profiles';
import {
  X_LAYER_CHAIN_ID,
  X_LAYER_USDC_ADDRESS,
  X_LAYER_WOKB_ADDRESS,
} from '../../src/ecosystems/evm/config/profiles/xlayer/addresses';
import { X_LAYER_LIQUIDITY_PROFILE } from '../../src/ecosystems/evm/config/profiles/xlayer/liquidity';
import { X_LAYER_EVM_CHAIN_REGISTRATION } from '../../src/ecosystems/evm/config/registrations/xlayer';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { loadLiquidityAdapter } from '../../src/ecosystems/evm/features/liquidity/adapters/liquidity-adapter-registry';
import { v2RouterAbi } from '../../src/ecosystems/evm/features/liquidity/adapters/v2/v2-abis';
import type { LiquidityDexType } from '../../src/ecosystems/evm/features/liquidity/types';

const okb: Token = {
  chainId: X_LAYER_CHAIN_ID,
  address: ZERO_ADDRESS,
  symbol: 'OKB',
  decimals: 18,
};
const usdc: Token = {
  chainId: X_LAYER_CHAIN_ID,
  address: X_LAYER_USDC_ADDRESS,
  symbol: 'USDC',
  decimals: 6,
};

describe('X Layer liquidity production profile V2 venues', () => {
  beforeAll(() => {
    installEvmChainProfilesForTest(X_LAYER_EVM_CHAIN_REGISTRATION, {
      liquidity: X_LAYER_LIQUIDITY_PROFILE,
    });
  });

  it('keeps the five reviewed V2 venues alongside official Uniswap V3', () => {
    expect(
      X_LAYER_LIQUIDITY_PROFILE.dexConfigs.flatMap((config) => (
        'swapFeeBps' in config ? [[config.dexType, config.swapFeeBps]] : []
      )),
    ).toEqual([
      ['uniswap-v2', 30],
      ['potatoswap-v2', 25],
      ['dyorswap-v2', 30],
      ['xls-v2', 25],
      ['okie-v2', 25],
    ]);
    expect(
      X_LAYER_LIQUIDITY_PROFILE.dexConfigs.some((config) =>
        config.label.toLowerCase().includes('quick'),
      ),
    ).toBe(false);
    expect(
      X_LAYER_LIQUIDITY_PROFILE.dexConfigs.some(
        (config) => config.dexType === 'uniswap-v3',
      ),
    ).toBe(true);
  });

  it('keeps every candidate address complete and checksummed', () => {
    for (const config of X_LAYER_LIQUIDITY_PROFILE.dexConfigs) {
      const executor = 'router' in config ? config.router : config.positionManager;
      for (const address of [config.factory, executor, config.wrappedNative]) {
        expect(address).toHaveLength(42);
        expect(getAddress(address)).toBe(address);
      }
      expect(config.wrappedNative).toBe(X_LAYER_WOKB_ADDRESS);
      expect(config.sourceUrl).toMatch(/^https:\/\/(?:www\.oklink\.com|developers\.uniswap\.org)\//);
    }
  });

  it.each(
    X_LAYER_LIQUIDITY_PROFILE.dexConfigs.flatMap((config) => (
      'router' in config ? [[config.dexType, config.router] as const] : []
    )),
  )('maps %s to the shared V2 adapter and its own Router', async (dexType, router) => {
    const adapter = await loadLiquidityAdapter(dexType, X_LAYER_CHAIN_ID);
    expect(adapter.dexType).toBe(dexType);

    const transaction = await adapter.buildAddLiquidityTx({
      chainId: X_LAYER_CHAIN_ID,
      dexType: dexType as LiquidityDexType,
      tokenA: okb,
      tokenB: usdc,
      account: '0x1111111111111111111111111111111111111111',
      amountA: '0.01',
      amountB: '1',
      slippageBps: 100,
    });
    const decoded = decodeFunctionData({ abi: v2RouterAbi, data: transaction.data });

    expect(transaction.to).toBe(router);
    expect(decoded.functionName).toBe('addLiquidityETH');
    expect(decoded.args?.[0]).toBe(X_LAYER_USDC_ADDRESS);
  });
});

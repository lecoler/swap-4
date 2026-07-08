import { describe, expect, it } from 'vitest';
import {
  LIQUIDITY_DEX_CONFIGS,
  assertLiquidityDexConfig,
  getEnabledLiquidityDexConfigs,
  getLiquidityDexConfigs,
} from '../../src/ecosystems/evm/features/liquidity/config/dex-config';

describe('liquidity dex config', () => {
  it('keeps source metadata for every config', () => {
    expect(LIQUIDITY_DEX_CONFIGS.length).toBeGreaterThan(0);
    LIQUIDITY_DEX_CONFIGS.forEach((config) => {
      expect(config.sourceUrl).toMatch(/^https:\/\//);
      expect(config.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(() => assertLiquidityDexConfig(config)).not.toThrow();
    });
  });

  it('exposes only retained V2/V3 liquidity configs', () => {
    const bscConfigs = getLiquidityDexConfigs(56);
    expect(bscConfigs.map((config) => config.dexType)).toEqual([
      'pancake-v2',
      'pancake-v3',
      'fstswap-v2',
      'uniswap-v2',
      'uniswap-v3',
    ]);

    const ethConfigs = getLiquidityDexConfigs(1);
    expect(ethConfigs.map((config) => config.dexType)).toEqual(['uniswap-v2', 'uniswap-v3']);

    expect(getEnabledLiquidityDexConfigs(56).map((config) => config.dexType)).toEqual([
      'pancake-v2',
      'pancake-v3',
      'fstswap-v2',
      'uniswap-v2',
      'uniswap-v3',
    ]);
    expect(getEnabledLiquidityDexConfigs(1).map((config) => config.dexType)).toEqual(['uniswap-v2', 'uniswap-v3']);
  });

  it('exposes official Uniswap V2/V3 deployments on BNB Chain', () => {
    const bscUniswapV2 = getLiquidityDexConfigs(56).find((config) => config.dexType === 'uniswap-v2');
    const bscUniswapV3 = getLiquidityDexConfigs(56).find((config) => config.dexType === 'uniswap-v3');

    expect(bscUniswapV2).toMatchObject({
      enabled: true,
      factory: '0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6',
      router: '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24',
      wrappedNative: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    });
    expect(bscUniswapV3).toMatchObject({
      enabled: true,
      factory: '0xdB1d10011AD0Ff90774D0C6Bb92e5C5c8b4461F7',
      positionManager: '0x7b8A01B39D58278b5DE7e48c8449c9f4F5170613',
      wrappedNative: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    });
    expect(bscUniswapV3?.feeTiers?.some((tier) => tier.fee === 3000 && tier.tickSpacing === 60)).toBe(true);
  });

  it('exposes FSTSwap V2 deployment on BNB Chain', () => {
    const fstswapV2 = getLiquidityDexConfigs(56).find((config) => config.dexType === 'fstswap-v2');

    expect(fstswapV2).toMatchObject({
      enabled: true,
      label: 'FST',
      factory: '0x9A272d734c5a0d7d84E0a892e891a553e8066dce',
      router: '0x1B6C9c20693afDE803B27F8782156c0f892ABC2d',
      wrappedNative: '0x0efb5FD2402A0967B92551d6AF54De148504A115',
    });
  });

  it('does not retain V4 or Pancake Infinity liquidity configs', () => {
    expect(LIQUIDITY_DEX_CONFIGS.some((config) => config.dexType.endsWith('-v4'))).toBe(false);
    expect(LIQUIDITY_DEX_CONFIGS.some((config) => config.label.includes('Infinity'))).toBe(false);
  });
});

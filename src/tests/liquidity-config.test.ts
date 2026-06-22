import { describe, expect, it } from 'vitest';
import {
  LIQUIDITY_DEX_CONFIGS,
  assertLiquidityDexConfig,
  getEnabledLiquidityDexConfigs,
  getLiquidityDexConfigs,
} from '../liquidity/config/dex-config';

describe('liquidity dex config', () => {
  it('keeps source metadata for every config', () => {
    expect(LIQUIDITY_DEX_CONFIGS.length).toBeGreaterThan(0);
    LIQUIDITY_DEX_CONFIGS.forEach((config) => {
      expect(config.sourceUrl).toMatch(/^https:\/\//);
      expect(config.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(() => assertLiquidityDexConfig(config)).not.toThrow();
    });
  });

  it('hides V4 liquidity configs from enabled user choices while keeping V2/V3 visible', () => {
    const bscConfigs = getLiquidityDexConfigs(56);
    expect(bscConfigs.map((config) => config.dexType)).toContain('pancake-v2');
    expect(bscConfigs.map((config) => config.dexType)).toContain('pancake-v3');
    expect(bscConfigs.map((config) => config.dexType)).toContain('uniswap-v2');
    expect(bscConfigs.map((config) => config.dexType)).toContain('uniswap-v3');
    expect(bscConfigs.find((config) => config.dexType === 'pancake-v4')?.enabled).toBe(false);
    expect(bscConfigs.find((config) => config.dexType === 'uniswap-v4')?.enabled).toBe(false);

    const ethConfigs = getLiquidityDexConfigs(1);
    expect(ethConfigs.map((config) => config.dexType)).toContain('uniswap-v2');
    expect(ethConfigs.map((config) => config.dexType)).toContain('uniswap-v3');
    expect(ethConfigs.find((config) => config.dexType === 'uniswap-v4')?.enabled).toBe(false);

    expect(getEnabledLiquidityDexConfigs(56).map((config) => config.dexType)).not.toContain('pancake-v4');
    expect(getEnabledLiquidityDexConfigs(56).map((config) => config.dexType)).not.toContain('uniswap-v4');
    expect(getEnabledLiquidityDexConfigs(56).map((config) => config.dexType)).toContain('uniswap-v2');
    expect(getEnabledLiquidityDexConfigs(56).map((config) => config.dexType)).toContain('uniswap-v3');
    expect(getEnabledLiquidityDexConfigs(1).map((config) => config.dexType)).not.toContain('uniswap-v4');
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

  it('keeps official Pancake Infinity BSC addresses while the UI entry is temporarily disabled', () => {
    const pancakeV4 = getLiquidityDexConfigs(56).find((config) => config.dexType === 'pancake-v4');

    expect(pancakeV4?.enabled).toBe(false);
    expect(pancakeV4?.disabledReason).toContain('暂时隐藏');
    expect(pancakeV4?.sourceUrl).toContain('pancakeswap/infinity-periphery');
    expect(pancakeV4?.pancakeInfinity).toMatchObject({
      vault: '0x238a358808379702088667322f80aC48bAd5e6c4',
      clPoolManager: '0xa0FfB9c1CE1Fe56963B0321B32E7A0302114058b',
      binPoolManager: '0xC697d2898e0D09264376196696c51D7aBbbAA4a9',
      clPositionManager: '0x55f4c8abA71A1e923edC303eb4fEfF14608cC226',
      binPositionManager: '0x3D311D6283Dd8aB90bb0031835C8e606349e2850',
      clQuoter: '0xd0737C9762912dD34c3271197E362Aa736Df0926',
      binQuoter: '0xC631f4B0Fc2Dd68AD45f74B2942628db117dD359',
    });
    expect(pancakeV4?.feeTiers?.some((tier) => tier.poolKind === 'CL' && tier.tickSpacing === 10)).toBe(true);
    expect(pancakeV4?.feeTiers?.some((tier) => tier.poolKind === 'Bin' && tier.binStep === 10)).toBe(true);
  });

  it('keeps official Uniswap V4 deployments while the UI entries are temporarily disabled', () => {
    const ethUniswapV4 = getLiquidityDexConfigs(1).find((config) => config.dexType === 'uniswap-v4');
    const bscUniswapV4 = getLiquidityDexConfigs(56).find((config) => config.dexType === 'uniswap-v4');

    expect(ethUniswapV4).toMatchObject({
      enabled: false,
      disabledReason: expect.stringContaining('暂时隐藏'),
      poolManager: '0x000000000004444c5dc75cB358380D2e3dE08A90',
      positionManager: '0xbD216513d74C8cf14cf4747E6AaA6420FF64ee9e',
      quoter: '0x52f0E24D1c21C8A0cB1e5a5dD6198556BD9E1203',
      stateView: '0x7FFE42C4A5DEeA5b0fec41C94C136Cf115597227',
      permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    });
    expect(bscUniswapV4).toMatchObject({
      enabled: false,
      disabledReason: expect.stringContaining('暂时隐藏'),
      poolManager: '0x28e2Ea090877bF75740558f6BFB36A5ffeE9e9dF',
      positionManager: '0x7A4a5c919aE2541AeD11041A1AEeE68f1287f95b',
      quoter: '0x9F75dD27D6664c475B90e105573E550ff69437B0',
      stateView: '0xD13Dd3D6E93f276FAfc9Db9E6BB47C1180aeE0c4',
      permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    });
    expect(ethUniswapV4?.feeTiers?.some((tier) => tier.fee === 500 && tier.tickSpacing === 10)).toBe(true);
    expect(bscUniswapV4?.feeTiers?.some((tier) => tier.fee === 3000 && tier.tickSpacing === 60)).toBe(true);
  });
});

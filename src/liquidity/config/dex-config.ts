import type { LiquidityDexConfig, LiquidityDexType } from '../types';
import { PANCAKE_LIQUIDITY_CONFIGS } from './pancake';
import { UNISWAP_LIQUIDITY_CONFIGS } from './uniswap';

export const LIQUIDITY_DEX_CONFIGS: LiquidityDexConfig[] = [
  ...PANCAKE_LIQUIDITY_CONFIGS,
  ...UNISWAP_LIQUIDITY_CONFIGS,
];

export function getLiquidityDexConfigs(chainId: number): LiquidityDexConfig[] {
  return LIQUIDITY_DEX_CONFIGS.filter((config) => config.chainId === chainId);
}

export function getEnabledLiquidityDexConfigs(chainId: number): LiquidityDexConfig[] {
  return getLiquidityDexConfigs(chainId).filter((config) => config.enabled);
}

export function getLiquidityDexConfig(
  chainId: number,
  dexType: LiquidityDexType,
): LiquidityDexConfig | undefined {
  return LIQUIDITY_DEX_CONFIGS.find((config) => config.chainId === chainId && config.dexType === dexType);
}

export function assertLiquidityDexConfig(config: LiquidityDexConfig): void {
  if (!config.sourceUrl || !config.verifiedAt) throw new Error(`Liquidity config ${config.dexType} misses source metadata`);
  if (!config.enabled) {
    if (!config.disabledReason) throw new Error(`Disabled liquidity config ${config.dexType} misses disabled reason`);
    return;
  }
  if (config.dexType.endsWith('-v2') && (!config.factory || !config.router || !config.wrappedNative)) {
    throw new Error(`V2 liquidity config ${config.dexType} misses factory/router/wrappedNative`);
  }
  if (
    config.dexType.endsWith('-v3') &&
    (!config.factory || !config.positionManager || !config.wrappedNative || !config.feeTiers?.length)
  ) {
    throw new Error(`V3 liquidity config ${config.dexType} misses factory/positionManager/wrappedNative/fee tiers`);
  }
  if (config.dexType === 'pancake-v4') {
    if (!config.wrappedNative || !config.feeTiers?.length || !config.pancakeInfinity) {
      throw new Error(`Pancake Infinity config ${config.dexType} misses wrappedNative/fee tiers/infinity addresses`);
    }
    return;
  }
  if (config.dexType === 'uniswap-v4' && (!config.poolManager || !config.positionManager || !config.stateView)) {
    throw new Error(`Uniswap V4 liquidity config ${config.dexType} misses poolManager/positionManager/stateView`);
  }
}

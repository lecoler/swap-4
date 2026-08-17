import type { LiquidityDexConfig, LiquidityDexType } from '../types';
import { getLoadedEvmFeatureProfiles } from '../../../config/chain-feature-profiles';

export function getLiquidityDexConfigs(chainId: number): LiquidityDexConfig[] {
  return [...(getLoadedEvmFeatureProfiles(chainId).liquidity?.dexConfigs ?? [])];
}

export function getEnabledLiquidityDexConfigs(chainId: number): LiquidityDexConfig[] {
  return getLiquidityDexConfigs(chainId).filter((config) => config.enabled);
}

export function getLiquidityDexConfig(
  chainId: number,
  dexType: LiquidityDexType,
): LiquidityDexConfig | undefined {
  return getLiquidityDexConfigs(chainId).find((config) => config.dexType === dexType);
}

export function shouldEstimateLiquidityContractGas(chainId: number): boolean {
  return getLoadedEvmFeatureProfiles(chainId).liquidity?.estimateContractGasBeforeSubmit === true;
}

export function assertLiquidityDexConfig(config: LiquidityDexConfig): void {
  if (!config.sourceUrl || !config.verifiedAt) throw new Error(`Liquidity config ${config.dexType} misses source metadata`);
  if (!config.enabled) {
    if (!config.disabledReason) throw new Error(`Disabled liquidity config ${config.dexType} misses disabled reason`);
    return;
  }
  if (config.dexType.endsWith('-v2')) {
    if (!config.factory || !config.router || !config.wrappedNative) {
      throw new Error(`V2 liquidity config ${config.dexType} misses factory/router/wrappedNative`);
    }
    if (typeof config.supportsFeeOnTransferNativeRemoval !== 'boolean') {
      throw new Error(`V2 liquidity config ${config.dexType} misses native removal capability`);
    }
  }
  if (
    config.dexType.endsWith('-v3') &&
    (!config.factory || !config.positionManager || !config.wrappedNative || !config.feeTiers?.length)
  ) {
    throw new Error(`V3 liquidity config ${config.dexType} misses factory/positionManager/wrappedNative/fee tiers`);
  }
}

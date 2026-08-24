import type { EvmFeatureProfileKey } from './config/chain-feature-profiles';
import { isUnifiedSwapRuntime } from './domains/unified/core/chain-engine';

const LEGACY_SWAP_FEATURE_PROFILES = [
  'tokens',
  'gas',
  'routeFi',
  'handlerProfile',
] as const satisfies readonly EvmFeatureProfileKey[];

const UNIFIED_SWAP_FEATURE_PROFILES = [
  'tokens',
  'gas',
  'unified',
  'handlerProfile',
] as const satisfies readonly EvmFeatureProfileKey[];

export const LIQUIDITY_FEATURE_PROFILES = [
  'tokens',
  'gas',
  'liquidity',
] as const satisfies readonly EvmFeatureProfileKey[];

export function swapFeatureProfilesForChain(
  chainId: number,
): readonly EvmFeatureProfileKey[] {
  return isUnifiedSwapRuntime(chainId)
    ? UNIFIED_SWAP_FEATURE_PROFILES
    : LEGACY_SWAP_FEATURE_PROFILES;
}

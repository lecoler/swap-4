import type { RouteFiOnchainConfig, RouteFiOnchainDisabledConfig } from './types';
import {
  getLoadedEvmCoreProfile,
  getLoadedEvmFeatureProfiles,
} from '../../../config/chain-feature-profiles';

const DEFAULT_DISABLED_REASON = 'RouteFi Onchain CA is not enabled on this chain';

export function getRouteFiOnchainConfig(chainId: number): RouteFiOnchainConfig {
  const core = getLoadedEvmCoreProfile(chainId);
  const profile = getLoadedEvmFeatureProfiles(chainId).routeFi;
  if (!core || !profile || !core.capabilities.routeFi) return createDisabledConfig(chainId);
  return {
    enabled: true,
    chainId,
    chainName: core.descriptor.name,
    nativeCurrency: core.nativeCurrency,
    contracts: profile.contracts,
    accountSimulation: profile.accountSimulation,
    defaultSlippageBps: profile.defaultSlippageBps,
    defaultDeadlineSeconds: profile.defaultDeadlineSeconds,
    venueMetadata: profile.venueMetadata,
    unknownVenueLabel: profile.unknownVenueLabel,
  };
}

function createDisabledConfig(chainId: number): RouteFiOnchainDisabledConfig {
  return {
    enabled: false,
    chainId,
    reason: DEFAULT_DISABLED_REASON,
  };
}

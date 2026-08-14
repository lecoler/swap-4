import { loadEvmChainFeatureProfiles } from '../../../../config/chain-feature-profiles';
import type { BscInternalAggregatorProfile } from './bsc-internal-aggregator-types';

export async function loadBscInternalAggregatorProfile(
  chainId: number,
): Promise<BscInternalAggregatorProfile | undefined> {
  if (chainId !== 56) return undefined;
  const profiles = await loadEvmChainFeatureProfiles(chainId, ['internalMarketAggregator']);
  const profile = profiles.internalMarketAggregator;
  return profile?.chainId === 56 ? profile as BscInternalAggregatorProfile : undefined;
}

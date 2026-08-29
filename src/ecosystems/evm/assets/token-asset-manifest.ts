import { getDefaultTokenAsset, type AssetInfo } from '../../../shared/assets/asset-manifest';
import { getLoadedEvmFeatureProfiles } from '../config/chain-feature-profiles';
import { getChainAsset } from './asset-manifest';

export function getTokenAsset(chainId: number, address: string, symbol?: string): AssetInfo {
  const normalizedAddress = address.toLowerCase();
  const profile = getLoadedEvmFeatureProfiles(chainId).tokens;
  const knownToken = profile?.commonTokens.find(
    (token) => token.address.toLowerCase() === normalizedAddress,
  );
  if (knownToken?.logoUrl) return { label: knownToken.symbol, src: knownToken.logoUrl };
  if (normalizedAddress === '0x0000000000000000000000000000000000000000') {
    return getChainAsset(chainId);
  }
  return profile?.tokenAssets?.[normalizedAddress] ?? getDefaultTokenAsset(symbol);
}

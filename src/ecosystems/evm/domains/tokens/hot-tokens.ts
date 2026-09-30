import { getLoadedEvmFeatureProfiles } from '../../config/chain-feature-profiles';
import type { Token } from '../trading/types';
import { getBscUnifiedHotTokens } from '../unified/chains/bsc/hot-tokens';

export function getHotTokens(chainId: number): Token[] {
  return [...(getLoadedEvmFeatureProfiles(chainId).tokens?.hotTokens ?? getBscUnifiedHotTokens(chainId))];
}

export function isHotToken(chainId: number, address: string): boolean {
  return getHotTokens(chainId).some((token) => token.address.toLowerCase() === address.toLowerCase());
}

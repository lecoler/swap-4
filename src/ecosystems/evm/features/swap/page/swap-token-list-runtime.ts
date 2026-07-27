import { loadCachedTokenList, refreshTokenList } from '../../../domains/tokens/load-token-list';
import type { Token } from '../../../domains/routefi/types';

export function loadSwapTokenList(chainId: number): Promise<Token[]> {
  return loadCachedTokenList(chainId);
}

export function refreshSwapTokenList(
  chainId: number,
  signal?: AbortSignal,
  forceManifest = false,
): Promise<Token[]> {
  return refreshTokenList(chainId, { signal, forceManifest });
}

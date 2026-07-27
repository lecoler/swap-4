import { loadCachedTokenList, refreshTokenList } from '../../../domains/tokens/load-token-list';
import type { Token } from '../../../domains/routefi/types';

export function loadSwapTokenList(chainId: number): Promise<Token[]> {
  return loadCachedTokenList(chainId);
}

export function refreshSwapTokenList(
  chainId: number,
  signal?: AbortSignal,
  refreshPayload = false,
): Promise<Token[]> {
  return refreshTokenList(chainId, { signal, refreshPayload });
}

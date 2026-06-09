import type { Token } from '../routefi/types';
import { getCustomTokens } from './custom-tokens';
import { getCommonTokens } from './common-tokens';
import { buildTokenRegistry } from './token-registry';
import { getCachedBackendTokens, setCachedBackendTokens } from './token-list-cache';

export function loadTokenList(
  chainId: number,
  loadBackendTokens: () => Promise<Token[]>,
): Promise<Token[]> {
  return loadBackendTokens()
    .then((backendTokens) => {
      setCachedBackendTokens(chainId, backendTokens);
      return backendTokens;
    })
    .catch(() => getCachedBackendTokens(chainId) ?? getCommonTokens(chainId))
    .then((backendTokens) => buildTokenRegistry(chainId, backendTokens, getCustomTokens(chainId)).tokens);
}

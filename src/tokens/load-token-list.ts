import type { Token } from '../routefi/types';
import { getCustomTokens } from './custom-tokens';
import { getCommonTokens } from './common-tokens';
import { buildTokenRegistry } from './token-registry';

export function loadTokenList(
  chainId: number,
  loadBackendTokens: () => Promise<Token[]>,
): Promise<Token[]> {
  return loadBackendTokens()
    .catch(() => getCommonTokens(chainId))
    .then((backendTokens) => buildTokenRegistry(chainId, backendTokens, getCustomTokens(chainId)).tokens);
}

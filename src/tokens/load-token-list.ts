import type { Token } from '../routefi/types';
import { getCustomTokens } from './custom-tokens';
import { getCommonTokens } from './common-tokens';
import { buildTokenRegistry } from './token-registry';
import { getCachedBackendTokens, setCachedBackendTokens } from './token-list-cache';

export function loadTokenList(
  chainId: number,
  loadBackendTokens?: () => Promise<Token[]>,
): Promise<Token[]> {
  const fallbackTokens = () =>
    buildTokenRegistry(chainId, getCachedBackendTokens(chainId) ?? getCommonTokens(chainId), getCustomTokens(chainId)).tokens;

  if (!loadBackendTokens) {
    // CA 迁移后普通兑换不再请求旧 Java token list；无 loader 时只合并本地和自定义 token。
    return Promise.resolve(fallbackTokens());
  }

  return loadBackendTokens()
    .then((backendTokens) => {
      setCachedBackendTokens(chainId, backendTokens);
      return backendTokens;
    })
    .catch(() => getCachedBackendTokens(chainId) ?? getCommonTokens(chainId))
    .then((backendTokens) => buildTokenRegistry(chainId, backendTokens, getCustomTokens(chainId)).tokens);
}

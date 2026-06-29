import type { Token } from '../routefi/types';
import { getCustomTokens } from './custom-tokens';
import { getCommonTokens } from './common-tokens';
import { buildTokenRegistry } from './token-registry';
import { getCachedBackendTokens, setCachedBackendTokens } from './token-list-cache';

export function loadTokenList(
  chainId: number,
  loadBackendTokens?: () => Promise<Token[]>,
): Promise<Token[]> {
  const localTokens = () => buildTokenRegistry(chainId, getCommonTokens(chainId), getCustomTokens(chainId)).tokens;

  if (!loadBackendTokens) {
    // 无 loader 时只合并本地常用 token 与用户自定义 token；普通兑换不依赖远程 token list。
    return Promise.resolve(localTokens());
  }

  return loadBackendTokens()
    .then((backendTokens) => {
      setCachedBackendTokens(chainId, backendTokens);
      return backendTokens;
    })
    .catch(() => getCachedBackendTokens(chainId) ?? getCommonTokens(chainId))
    .then((backendTokens) => buildTokenRegistry(chainId, backendTokens, getCustomTokens(chainId)).tokens);
}

import { useEffect, useState } from 'preact/hooks';
import type { Token } from '../../domains/routefi/types';
import { getCommonTokens } from '../../domains/tokens/common-tokens';
import { getCustomTokens, saveCustomToken } from '../../domains/tokens/custom-tokens';
import { loadTokenList } from '../../domains/tokens/load-token-list';
import { getCachedBackendTokens } from '../../domains/tokens/token-list-cache';
import { buildTokenRegistry } from '../../domains/tokens/token-registry';

type LoadBackendTokens = (chainId: number) => Promise<Token[]>;

function getInitialLiquidityTokens(chainId: number, useBackendCache: boolean): Token[] {
  // 只有调用方明确提供 backend loader 时才读取旧缓存；普通 CA 流程不再继承旧 Java token list。
  const baseTokens = useBackendCache ? getCachedBackendTokens(chainId) ?? getCommonTokens(chainId) : getCommonTokens(chainId);
  return buildTokenRegistry(chainId, baseTokens, getCustomTokens(chainId)).tokens;
}

export function useLiquidityTokenRegistry(chainId: number, loadBackendTokens?: LoadBackendTokens) {
  const [tokens, setTokens] = useState<Token[]>(() => getInitialLiquidityTokens(chainId, Boolean(loadBackendTokens)));

  useEffect(() => {
    let ignore = false;
    setTokens(getInitialLiquidityTokens(chainId, Boolean(loadBackendTokens)));
    loadTokenList(chainId, loadBackendTokens ? () => loadBackendTokens(chainId) : undefined).then((nextTokens) => {
      if (!ignore) setTokens(nextTokens);
    });
    return () => {
      ignore = true;
    };
  }, [chainId, loadBackendTokens]);

  const importToken = (token: Token) => {
    const nextCustomTokens = saveCustomToken(token);
    setTokens((currentTokens) => {
      const baseTokens = currentTokens.filter((item) => !item.imported);
      return buildTokenRegistry(chainId, baseTokens, nextCustomTokens).tokens;
    });
  };

  return { tokens, importToken };
}

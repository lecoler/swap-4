import { useEffect, useState } from 'preact/hooks';
import type { Token } from '../../domains/routefi/types';
import { getCommonTokens } from '../../domains/tokens/common-tokens';
import { getCustomTokens, saveCustomToken } from '../../domains/tokens/custom-tokens';
import { loadTokenList } from '../../domains/tokens/load-token-list';
import { buildTokenRegistry } from '../../domains/tokens/token-registry';

function getInitialLiquidityTokens(chainId: number): Token[] {
  return buildTokenRegistry(chainId, getCommonTokens(chainId), getCustomTokens(chainId)).tokens;
}

export function useLiquidityTokenRegistry(chainId: number) {
  const [tokens, setTokens] = useState<Token[]>(() => getInitialLiquidityTokens(chainId));

  useEffect(() => {
    let ignore = false;
    setTokens(getInitialLiquidityTokens(chainId));
    loadTokenList(chainId).then((nextTokens) => {
      if (!ignore) setTokens(nextTokens);
    });
    return () => {
      ignore = true;
    };
  }, [chainId]);

  const importToken = (token: Token) => {
    const result = saveCustomToken(token);
    if (!result.ok) return result;
    setTokens((currentTokens) => {
      const baseTokens = currentTokens.filter((item) => !item.imported);
      return buildTokenRegistry(chainId, baseTokens, result.tokens).tokens;
    });
    return result;
  };

  return { tokens, importToken };
}

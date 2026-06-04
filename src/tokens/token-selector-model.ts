import type { Token } from '../routefi/types';
import { getCommonTokens } from './common-tokens';

export function tokenKey(token: Token): string {
  return `${token.chainId}:${token.address.toLowerCase()}`;
}

export function filterTokens(tokens: Token[], query: string): Token[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return tokens;
  return tokens.filter((token) => {
    const address = token.address.toLowerCase();
    return (
      token.symbol.toLowerCase().includes(normalized) ||
      (token.name ?? '').toLowerCase().includes(normalized) ||
      address.includes(normalized)
    );
  });
}

export function getPopularTokens(tokens: Token[], chainId: number): Token[] {
  const commonTokens = getCommonTokens(chainId);
  const tokenByAddress = new Map(
    tokens
      .filter((token) => token.chainId === chainId && !token.imported)
      .map((token) => [token.address.toLowerCase(), token]),
  );
  // 常用代币按产品固定顺序展示；接口缺失时使用本地固定配置补齐。
  return commonTokens.map((token) => tokenByAddress.get(token.address.toLowerCase()) ?? token);
}

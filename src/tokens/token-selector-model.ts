import type { Token } from '../routefi/types';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

const popularTokenOrder: Record<number, string[]> = {
  56: [
    ZERO_ADDRESS,
    '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
    '0x55d398326f99059ff775485246999027b3197955',
    '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
  ],
};

export interface TokenSelectorRow {
  token: Token;
  selected: boolean;
  popular: boolean;
}

export function tokenKey(token: Token): string {
  return `${token.chainId}:${token.address.toLowerCase()}`;
}

export function isSameToken(left: Token | undefined, right: Token | undefined): boolean {
  return Boolean(left && right && left.chainId === right.chainId && left.address.toLowerCase() === right.address.toLowerCase());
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
  const order = popularTokenOrder[chainId] ?? [];
  const tokenByAddress = new Map(
    tokens
      .filter((token) => token.chainId === chainId && !token.imported)
      .map((token) => [token.address.toLowerCase(), token]),
  );
  // 热门代币按产品固定顺序展示，但只渲染后端当前链真实返回的 token。
  return order.map((address) => tokenByAddress.get(address)).filter((token): token is Token => Boolean(token));
}

export function buildTokenSelectorRows(tokens: Token[], selectedToken: Token | undefined, popularTokens: Token[]): TokenSelectorRow[] {
  const popularKeys = new Set(popularTokens.map(tokenKey));
  return tokens.map((token) => ({
    token,
    selected: isSameToken(token, selectedToken),
    popular: popularKeys.has(tokenKey(token)),
  }));
}

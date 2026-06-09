import type { Token } from '../routefi/types';

export type TokenPairSide = 'first' | 'second';

export interface TokenPairSelection {
  first?: Token;
  second?: Token;
}

export function isSameToken(a: Token | undefined, b: Token | undefined): boolean {
  return Boolean(a && b && a.address.toLowerCase() === b.address.toLowerCase());
}

export function applyTokenPairSelection(
  current: TokenPairSelection,
  side: TokenPairSide,
  selectedToken: Token,
): TokenPairSelection {
  if (side === 'first') {
    // 新选择的代币优先生效；若与另一侧重复，则把当前侧旧值换到另一侧。
    return isSameToken(selectedToken, current.second)
      ? { first: selectedToken, second: current.first }
      : { first: selectedToken, second: current.second };
  }

  return isSameToken(selectedToken, current.first)
    ? { first: current.second, second: selectedToken }
    : { first: current.first, second: selectedToken };
}

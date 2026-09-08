import { ZERO_ADDRESS } from '../../../config/chains';
import type { Token } from '../../../domains/trading/types';
import { isCommonToken } from '../../../domains/tokens/common-tokens';

function isEligiblePaymentToken(
  token: Token | undefined,
  chainId: number,
  targetAddress: string,
): token is Token {
  return Boolean(
    token
    && token.chainId === chainId
    && token.address.toLowerCase() !== targetAddress
    && isCommonToken(token),
  );
}

export function resolveEvmRankingPurchasePair(input: {
  chainId: number;
  address: string;
  tokens: readonly Token[];
  currentTokenIn: Token | undefined;
  currentTokenOut: Token | undefined;
}): { tokenIn: Token; tokenOut: Token } | undefined {
  const address = input.address.toLowerCase();
  const tokenOut = input.tokens.find((token) => token.chainId === input.chainId && token.address.toLowerCase() === address);
  if (!tokenOut || tokenOut.address.toLowerCase() === ZERO_ADDRESS) return undefined;

  const tokenIn = [input.currentTokenIn, input.currentTokenOut].find((token) => (
    isEligiblePaymentToken(token, input.chainId, address)
  )) ?? input.tokens.find((token) => (
    token.chainId === input.chainId && token.address.toLowerCase() === ZERO_ADDRESS
  ));

  return tokenIn ? { tokenIn, tokenOut } : undefined;
}

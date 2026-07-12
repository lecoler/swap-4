import { ZERO_ADDRESS } from '../../../config/chains';
import type { Token } from '../../../domains/routefi/types';
import { applySwapTokenPairSelection } from './swap-token-pair-policy';

export function resolveEvmRankingPurchasePair(input: {
  chainId: number;
  address: string;
  tokens: readonly Token[];
}): { tokenIn: Token; tokenOut: Token } | undefined {
  const address = input.address.toLowerCase();
  const tokenIn = input.tokens.find((token) => token.chainId === input.chainId && token.address.toLowerCase() === ZERO_ADDRESS);
  const tokenOut = input.tokens.find((token) => token.chainId === input.chainId && token.address.toLowerCase() === address);
  if (!tokenIn || !tokenOut || tokenOut.address.toLowerCase() === ZERO_ADDRESS) return undefined;
  const pair = applySwapTokenPairSelection({
    chainId: input.chainId,
    current: { first: tokenIn, second: tokenOut },
    side: 'second',
    selectedToken: tokenOut,
    availableTokens: input.tokens,
  });
  return pair.first && pair.second ? { tokenIn: pair.first, tokenOut: pair.second } : undefined;
}

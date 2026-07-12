import { SOL_NATIVE_TOKEN_ID } from './config';
import { applySolanaTokenPairSelection } from './token-selection';
import type { SolanaToken } from './types';

export function resolveSolanaRankingPurchasePair(input: {
  address: string;
  tokens: readonly SolanaToken[];
}): { payToken: SolanaToken; receiveToken: SolanaToken } | undefined {
  const payToken = input.tokens.find((token) => token.isNative || token.mint === SOL_NATIVE_TOKEN_ID);
  const receiveToken = input.tokens.find((token) => token.mint === input.address);
  if (!payToken || !receiveToken || receiveToken.isNative || receiveToken.mint === SOL_NATIVE_TOKEN_ID) return undefined;
  const pair = applySolanaTokenPairSelection({ payToken, receiveToken }, 'receive', receiveToken);
  return pair.payToken && pair.receiveToken ? { payToken: pair.payToken, receiveToken: pair.receiveToken } : undefined;
}

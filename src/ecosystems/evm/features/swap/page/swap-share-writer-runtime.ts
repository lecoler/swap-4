import { swapNetworkForEvmChain, syncSwapSharePairUrl, type SwapSharePair } from '../../../../../app/swap-share-url';
import { ZERO_ADDRESS } from '../../../config/chains';
import type { Token } from '../../../domains/trading/types';
import { resolveStoredTokenSelection } from '../core/token-selection';

export function syncEvmSwapShareUrl(input: {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  tokens: Token[];
  pendingHistoryPairRef: { current: SwapSharePair | null };
}): void {
  if (input.tokenIn.chainId !== input.chainId || input.tokenOut.chainId !== input.chainId) return;
  const pending = input.pendingHistoryPairRef.current;
  const fallback = pending && pending.kind !== 'pair'
    ? resolveStoredTokenSelection(input.chainId, input.tokens)
    : undefined;
  syncSwapSharePairUrl({
    network: swapNetworkForEvmChain(input.chainId),
    input: input.tokenIn.address.toLowerCase(),
    output: input.tokenOut.address.toLowerCase(),
    nativeId: ZERO_ADDRESS,
    ready: true,
    pendingHistoryPairRef: input.pendingHistoryPairRef,
    fallbackInput: fallback?.tokenIn?.address,
    fallbackOutput: fallback?.tokenOut?.address,
    ignoreCase: true,
  });
}

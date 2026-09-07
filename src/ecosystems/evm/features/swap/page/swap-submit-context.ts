import type { UseSwapSubmitInput } from './swap-submit-runtime';

export function swapSubmitContextKey(input: UseSwapSubmitInput): string {
  const activeAmount = input.editedSide === 'pay' ? input.payAmount : input.receiveAmount;
  const parts = [input.chainId, input.wallet?.account, input.tokenIn?.address,
    input.tokenOut?.address, input.editedSide, activeAmount];
  if (input.onchainRecipient) parts.push(input.onchainRecipient);
  return parts.join(':').toLowerCase();
}

export class SwapSubmitContextChanged extends Error {}

/** 在点击时固定用户主动输入；报价刷新和被动金额变化不取消同一交易意图。 */
export function guardSwapSubmitContext(getCurrent: () => UseSwapSubmitInput): () => UseSwapSubmitInput {
  const initial = getCurrent();
  const context = swapSubmitContextKey(initial);
  const sourceId = initial.quoteResult?.sourceId;
  return () => {
    const current = getCurrent();
    if (swapSubmitContextKey(current) !== context
      || (sourceId && current.quoteResult && sourceId !== current.quoteResult.sourceId)) {
      throw new SwapSubmitContextChanged();
    }
    return current;
  };
}

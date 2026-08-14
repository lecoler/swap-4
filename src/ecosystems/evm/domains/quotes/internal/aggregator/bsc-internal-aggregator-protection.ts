import { computeExactInputAmountOutMin } from '../../exact-input-min-receive';

export function reprojectBscInternalAggregatorProtection(input: {
  amountOut: bigint;
  effectiveSlippageBps: number;
  executableIdentity: string;
}): { amountOutMin: bigint; protectionIdentity: string } {
  const amountOutMin = computeExactInputAmountOutMin(input.amountOut, input.effectiveSlippageBps);
  return {
    amountOutMin,
    protectionIdentity: `${input.executableIdentity}|${input.effectiveSlippageBps}|${amountOutMin}`,
  };
}

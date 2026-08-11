const BPS_DENOMINATOR = 10_000n;

export function computeExactInputAmountOutMin(
  quotedAmountOut: bigint,
  slippageBps: number,
): bigint {
  if (quotedAmountOut <= 0n) {
    throw new Error('EXACT_INPUT_AMOUNT_OUT_INVALID');
  }
  if (!Number.isSafeInteger(slippageBps) || slippageBps < 0 || slippageBps >= Number(BPS_DENOMINATOR)) {
    throw new Error('EXACT_INPUT_SLIPPAGE_OUT_OF_RANGE');
  }
  const amountOutMin = (
    quotedAmountOut * (BPS_DENOMINATOR - BigInt(slippageBps))
  ) / BPS_DENOMINATOR;
  if (amountOutMin <= 0n) {
    throw new Error('EXACT_INPUT_AMOUNT_OUT_MIN_INVALID');
  }
  return amountOutMin;
}

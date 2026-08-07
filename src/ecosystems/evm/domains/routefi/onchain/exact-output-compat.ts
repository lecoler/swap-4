const BPS_DENOMINATOR = 10_000n;

export interface RouteFiExactOutputExecutionInput {
  quoteSide: 'exactIn' | 'exactOut';
  slippageBps: number;
  exactOutTaxBps?: number;
}

export function isRouteFiTaxCompensatedExactOutput(
  input: RouteFiExactOutputExecutionInput,
): input is RouteFiExactOutputExecutionInput & {
  quoteSide: 'exactOut';
  exactOutTaxBps: number;
} {
  return input.quoteSide === 'exactOut'
    && Number.isSafeInteger(input.exactOutTaxBps)
    && (input.exactOutTaxBps ?? 0) > 0
    && (input.exactOutTaxBps ?? 0) < Number(BPS_DENOMINATOR)
    && Number.isSafeInteger(input.slippageBps)
    && input.slippageBps >= 0
    && input.slippageBps < Number(BPS_DENOMINATOR);
}

export function grossUpRouteFiExactOutput(amountOut: bigint, taxBps: number): bigint {
  if (amountOut <= 0n) throw new Error('ROUTEFI_EXACT_OUTPUT_AMOUNT_INVALID');
  if (!Number.isSafeInteger(taxBps) || taxBps <= 0 || taxBps >= Number(BPS_DENOMINATOR)) {
    throw new Error('ROUTEFI_EXACT_OUTPUT_TAX_INVALID');
  }
  const denominator = BPS_DENOMINATOR - BigInt(taxBps);
  return (amountOut * BPS_DENOMINATOR + denominator - 1n) / denominator;
}

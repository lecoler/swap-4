import type { DynamicSlippageResolutionView } from '../domains/quotes/dynamic-slippage';
import type { AutoSlippageState } from '../features/swap/page/auto-slippage';

/**
 * 比较归一后的原始税率。展示值不包含市场缓冲，也不反推最终滑点。
 */
export function resolveAdditionalTokenTaxBps(input: {
  legacyAuto: AutoSlippageState;
  accountOutput: DynamicSlippageResolutionView;
}): number | undefined {
  const snapshot = input.accountOutput.status === 'ready'
    ? input.accountOutput.snapshot
    : input.accountOutput.status === 'pending' || input.accountOutput.status === 'unavailable'
      ? input.accountOutput.lastKnownGood
      : undefined;
  if (snapshot?.dynamicDeductionBps === undefined) return undefined;
  if (snapshot.taxBasis === 'additional') return snapshot.dynamicDeductionBps;
  return Math.max(0, snapshot.dynamicDeductionBps - (input.legacyAuto.evidence?.bps ?? 0));
}

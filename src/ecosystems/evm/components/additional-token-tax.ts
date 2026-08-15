import type { AccountAwareOutputResolution } from '../domains/routefi/onchain/account-aware-output';
import type { AutoSlippageState } from '../features/swap/page/auto-slippage';

/**
 * Removes the existing simulated/third-party tax slippage from the
 * account-aware automatic slippage and keeps only the token-side extra tax.
 * Both values normally contain the same market buffer, so it cancels out.
 */
export function resolveAdditionalTokenTaxBps(input: {
  legacyAuto: AutoSlippageState;
  accountOutput: AccountAwareOutputResolution;
}): number | undefined {
  const snapshot = input.accountOutput.status === 'ready'
    ? input.accountOutput.snapshot
    : input.accountOutput.status === 'pending' || input.accountOutput.status === 'unavailable'
      ? input.accountOutput.lastKnownGood
      : undefined;
  if (!snapshot) return undefined;
  const simulatedTaxSlippageBps = input.legacyAuto.available
    ? input.legacyAuto.slippageBps
    : snapshot.marketBufferBps;
  return Math.max(0, snapshot.accountAutoSlippageBps - simulatedTaxSlippageBps);
}

import type { OnchainSubmitDependencies, SubmittedTradeSnapshot } from './swap-onchain-submit-runtime';
import { runOnchainSubmitRuntime } from './swap-onchain-submit-runtime';
import type { RouteFiOnchainRawQuote } from '../../../domains/routefi/onchain/types';
import { buildRouteFiRouteCacheContext, claimRouteFiRoute } from '../../../domains/quotes/cache/routefi-route-cache';
import { toSourceQuoteSide } from './swap-quote-status-helpers';
import {
  findPendingRouteFiApproval,
  removePendingRouteFiSubmission,
  savePendingRouteFiSubmission,
} from '../../../domains/routefi/onchain/submit-tracking';

export type { SubmittedTradeSnapshot };

export async function runRouteFiSubmitRuntime(
  dependencies: OnchainSubmitDependencies,
): Promise<void> {
  if (dependencies.initialRefreshed.quoteResult.sourceId !== 'routefi') {
    throw new Error('ROUTEFI_SOURCE_CHANGED');
  }
  const { input, activeWallet, initialRefreshed } = dependencies;
  const raw = initialRefreshed.quoteResult.raw as Partial<RouteFiOnchainRawQuote> | undefined;
  const releaseRoute = raw?.quote?.route
    ? claimRouteFiRoute(
        buildRouteFiRouteCacheContext({
          chainId: input.chainId,
          account: activeWallet.account,
          inputToken: input.tokenIn!,
          outputToken: input.tokenOut!,
          payAmount: input.payAmount,
          receiveAmount: input.receiveAmount,
          quoteSide: toSourceQuoteSide(initialRefreshed.request.quoteSide),
          slippageBps: initialRefreshed.request.slippageBps,
          feeMode: initialRefreshed.request.feeMode,
          feeConfigVersion: initialRefreshed.request.feeConfigVersion,
          exactOutTaxBps: initialRefreshed.request.exactOutTaxBps,
        }),
        raw.quote.route,
      )
    : undefined;
  return runOnchainSubmitRuntime({
    ...dependencies,
    releaseRoute,
    tracking: {
      namespace: 'routefi',
      findPendingApproval: findPendingRouteFiApproval,
      save: savePendingRouteFiSubmission,
      remove: removePendingRouteFiSubmission,
    },
  });
}

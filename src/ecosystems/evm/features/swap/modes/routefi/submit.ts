import { buildRouteFiRouteCacheContext, claimRouteFiRoute } from '../../../../domains/quotes/cache/routefi-route-cache';
import { isRouteFiOnchainRawQuote } from '../../../../domains/routefi/onchain/quote-shape';
import { findPendingRouteFiApproval, removePendingRouteFiSubmission, savePendingRouteFiSubmission } from '../../../../domains/routefi/onchain/submit-tracking';
import type { TradeExecutionContext } from '../execution';

export async function runRouteFiSubmitRuntime(context: TradeExecutionContext): Promise<void> {
  if (context.quote.sourceId !== 'routefi') throw new Error('ROUTEFI_SOURCE_CHANGED');
  const raw = isRouteFiOnchainRawQuote(context.quote.raw) ? context.quote.raw : undefined;
  const releaseRoute = raw?.quote?.route ? claimRouteFiRoute(buildRouteFiRouteCacheContext({
    chainId: context.chainId,
    account: context.wallet.account,
    inputToken: context.inputToken,
    outputToken: context.outputToken,
    payAmount: context.payAmount,
    receiveAmount: context.receiveAmount,
    quoteSide: context.request.quoteSide === 'EXACT_INPUT' ? 'exactIn' : 'exactOut',
    slippageBps: context.request.slippageBps,
    feeMode: context.request.feeMode,
    feeConfigVersion: context.request.feeConfigVersion,
    exactOutTaxBps: context.request.exactOutTaxBps,
  }), raw.quote.route) : undefined;
  return context.execute({
    releaseRoute,
    tracking: {
      namespace: 'routefi',
      findPendingApproval: findPendingRouteFiApproval,
      save: savePendingRouteFiSubmission,
      remove: removePendingRouteFiSubmission,
    },
  });
}

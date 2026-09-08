import {
  buildRouteFiBestRefreshAmountKey,
  buildRouteFiRouteCacheContext,
  consumeRouteFiBestRefreshQuote,
  deleteRouteFiRouteCacheEntry,
  getRouteFiRouteCacheEntry,
  noteRouteFiBestRefreshFailure,
  requestRouteFiBestRefresh,
  requestRouteFiBestRefreshBand,
  runRouteFiQuoteSingleFlight,
} from '../../../domains/quotes/cache/routefi-route-cache';
import { buildRouteFiQuoteResultFromRaw } from '../../../domains/quotes/routefi-onchain-quote-source';
import { createRouteFiQuoteRpcClient } from '../../../domains/routefi/onchain/quote-rpc-client';
import type { RouteFiOnchainQuoteResult } from '../../../domains/routefi/onchain/types';
import { executeAggregateReadPlan } from '../../../domains/rpc/aggregate-read-plan';
import { buildRouteFiAmountRefreshPlan } from '../modes/routefi/routefi-amount-refresh';
import { canRefreshSwapQuote, shouldShowSwapQuoteRefreshLoading } from './swap-refresh-policy';
import type { QuoteRefreshCallbacks, SwapRefreshEffectInput } from './swap-refresh-types';
export async function refreshRouteFiQuote(input: SwapRefreshEffectInput, callbacks: QuoteRefreshCallbacks): Promise<void> {
  const { applyQuoteRefreshResult, resetUnavailableQuote, isCurrentQuoteContext } = callbacks;
  const quoteCanRefresh = () => canRefreshSwapQuote(input);
  if (!input.pollingQuoteContext || !input.currentQuoteKey || !quoteCanRefresh())
    return;
  const requestKey = input.currentQuoteKey;
  const showLoading = shouldShowSwapQuoteRefreshLoading(input, requestKey);
  if (showLoading)
    input.quoteActions.refreshing(true);
  try {
    const amountRefreshInput = {
      chainId: input.chainId,
      tokenIn: input.pollingQuoteContext.inputToken,
      tokenOut: input.pollingQuoteContext.outputToken,
      payAmount: input.pollingQuoteContext.payAmount,
      receiveAmount: input.pollingQuoteContext.receiveAmount,
      quoteSide: input.pollingQuoteContext.quoteSide,
      slippageBps: input.pollingQuoteContext.slippageBps,
      feeMode: input.pollingQuoteContext.feeMode,
      feeConfigVersion: input.pollingQuoteContext.feeConfigVersion,
      exactOutTaxBps: input.pollingQuoteContext.exactOutTaxBps,
      account: input.pollingQuoteContext.account,
    };
    const cacheContext = buildRouteFiRouteCacheContext(input.pollingQuoteContext);
    let cachedRoute = await getRouteFiRouteCacheEntry(cacheContext);
    const completedBestQuote = consumeRouteFiBestRefreshQuote(cacheContext, buildRouteFiBestRefreshAmountKey(input.pollingQuoteContext));
    const readQuote = async (route?: RouteFiOnchainQuoteResult['route']) => {
      return runRouteFiQuoteSingleFlight({
        context: cacheContext,
        requestKey,
        routeHash: route?.routeHash,
      }, async () => {
        const quoteRead = await executeAggregateReadPlan({
          chainId: input.chainId,
          source: route ? 'routefi:amount-refresh:route' : 'routefi:amount-refresh:best',
          client: createRouteFiQuoteRpcClient(input.chainId),
          plan: buildRouteFiAmountRefreshPlan({ ...amountRefreshInput, route }),
        });
        return quoteRead.values['routefi.quote'] as RouteFiOnchainQuoteResult | undefined;
      });
    };
    const discoverBest = () => requestRouteFiBestRefresh({
      context: cacheContext,
      amountKey: buildRouteFiBestRefreshAmountKey(input.pollingQuoteContext!),
      priority: 'user',
      task: () => readQuote(),
    });
    let rawQuote: RouteFiOnchainQuoteResult | undefined = completedBestQuote;
    if (!rawQuote && cachedRoute)
      rawQuote = await readQuote(cachedRoute.route);
    else if (!rawQuote) {
      const discovery = await discoverBest();
      if (discovery.status === 'superseded')
        return;
      rawQuote = discovery.quote;
    }
    if (cachedRoute
      && rawQuote
      && (!rawQuote.ok || !rawQuote.route.legs.length || rawQuote.route.routeHash !== cachedRoute.route.routeHash)) {
      await deleteRouteFiRouteCacheEntry(cacheContext);
      cachedRoute = undefined;
      const discovery = await discoverBest();
      if (discovery.status === 'superseded')
        return;
      rawQuote = discovery.quote;
    }
    if (!rawQuote)
      return;
    if (cachedRoute && requestRouteFiBestRefreshBand(cachedRoute, rawQuote) !== undefined) {
      void discoverBest()
        .then((outcome) => {
        if (outcome.status === 'completed' && !outcome.quote?.ok)
          throw new Error('ROUTEFI_BEST_REFRESH_FAILED');
      })
        .catch(() => noteRouteFiBestRefreshFailure(cachedRoute!));
    }
    const result = buildRouteFiQuoteResultFromRaw({
      context: input.pollingQuoteContext,
      requestKey,
      quote: rawQuote,
    });
    applyQuoteRefreshResult(result, requestKey);
  } catch (quoteError) {
    await resetUnavailableQuote(quoteError, requestKey);
  } finally {
    if (showLoading && isCurrentQuoteContext(requestKey))
      input.quoteActions.refreshing(false);
  }
}

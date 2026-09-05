import type { QuoteRequestContext } from '../../../domains/quotes/quote-source';
import { buildRouteFiQuoteReadItem } from '../../../domains/quotes/routefi-onchain-quote-source';
import { executeAggregateReadPlan } from '../../../domains/rpc/aggregate-read-plan';
import { createRouteFiQuoteRpcClient } from '../../../domains/routefi/onchain/quote-rpc-client';
import type { RouteFiOnchainQuoteResult } from '../../../domains/routefi/onchain/types';
import {
  buildRouteFiBestRefreshAmountKey,
  buildRouteFiRouteCacheContext,
  consumeRouteFiRouteChange,
  requestRouteFiBestRefresh,
  runRouteFiQuoteSingleFlight,
} from '../../../domains/quotes/cache/routefi-route-cache';

export async function refreshRouteFiBestRoute(input: {
  context: QuoteRequestContext;
  requestKey: string;
}): Promise<boolean> {
  const cacheContext = buildRouteFiRouteCacheContext(input.context);
  const outcome = await requestRouteFiBestRefresh({
    context: cacheContext,
    amountKey: buildRouteFiBestRefreshAmountKey(input.context),
    priority: 'user',
    task: () => runRouteFiQuoteSingleFlight({
      context: cacheContext,
      requestKey: input.requestKey,
    }, async () => {
      const result = await executeAggregateReadPlan({
        chainId: input.context.chainId,
        source: 'routefi:route-discovery:best',
        client: createRouteFiQuoteRpcClient(input.context.chainId),
        plan: {
          items: [buildRouteFiQuoteReadItem({
            context: input.context,
            id: 'routefi.routeDiscovery',
            allowFailure: false,
          })],
        },
      });
      return result.values['routefi.routeDiscovery'] as RouteFiOnchainQuoteResult | undefined;
    }),
  });
  return consumeRouteFiRouteChange(cacheContext)
    || (outcome.status === 'completed' && Boolean(outcome.quote?.ok));
}

import type { MarketDetailsProvider } from '../../../../domains/trading/market-details';
import { getMarketConfig } from '../../../../domains/swap-aggregator/market-config';
import { AGGREGATOR_SOURCE_ID } from '../../../../domains/swap-aggregator/types';
import { stableHash } from '../../../../domains/swap-aggregator/client';

export const aggregatorMarketDetails:MarketDetailsProvider = {
  bind(context) {
    const config = getMarketConfig(context.chainId);if (!config) return undefined;
    const revision = stableHash([config.deployment, config.sources, 'pool-fees-v1']);
    return { id: `aggregator:${revision}`, chainId: context.chainId, sourceId: AGGREGATOR_SOURCE_ID, revision, tokenAddresses: [context.tokenIn.address, context.tokenOut.address],
      async load(current, signal) {
        const { loadAggregatorMarketDetails } = await import('./market-details-loader');
        return loadAggregatorMarketDetails(current, revision, signal);
      } };
  },
};

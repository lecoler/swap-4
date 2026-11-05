import { AGGREGATOR_ENABLED_CHAINS } from './chain-support';
import { getStaticAggregatorDeployment } from './config';
import { adapterRoles, type QuoteConfig } from './adapter-config';

/** Baseline roles and pinned executors; addresses can be replaced only in these roles. */
export function pinnedQuoteConfig(): QuoteConfig {
  return { version: 1, chains: Object.fromEntries(AGGREGATOR_ENABLED_CHAINS.map((chainId) => {
    const deployment = getStaticAggregatorDeployment(chainId)!;
    return [chainId, { executor: deployment.contracts.SwapExecutor, adapters: adapterRoles(deployment) }];
  })) };
}

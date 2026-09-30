import { AggregatorQuoteSource } from '../../../../domains/swap-aggregator/quote-source';
import { AggregatorClient, stableHash } from '../../../../domains/swap-aggregator/client';
import { ROBINHOOD_V2_FEE_PIPS } from '../../../../domains/swap-aggregator/config/robinhood/sources';
import { createDirectoryDiscovery, type DirectoryDiscoveryConfig } from './directory-discovery';
import { V4PoolDirectory, type PoolDirectoryConfig } from './pool-directory';
import { selectAmountAwareCandidates } from './candidate-selection';
import { createAmountRouteSelector } from './amount-route-selection';
import { ROBINHOOD_DIRECTORY_POLICY, ROBINHOOD_POOL_DIRECTORY } from './config/robinhood';

export interface AggregatorDirectoryChain {
  directory: PoolDirectoryConfig;
  policy: Omit<DirectoryDiscoveryConfig, 'directory'>;
}
const CHAINS: readonly AggregatorDirectoryChain[] = [{ directory: ROBINHOOD_POOL_DIRECTORY, policy: ROBINHOOD_DIRECTORY_POLICY }];

export function createAggregatorModeQuoteSource(chains: readonly AggregatorDirectoryChain[] = CHAINS) {
  const discoveries = new Map(chains.map(({ directory, policy }) => [directory.chainId,
    createDirectoryDiscovery({ directory: new V4PoolDirectory(directory), ...policy })]));
  return new AggregatorQuoteSource({
    selectCandidates: selectAmountAwareCandidates,
    client: (deployment) => new AggregatorClient(deployment, undefined, createAmountRouteSelector(ROBINHOOD_V2_FEE_PIPS)),
    discoveryRevision: () => `directory-schema4-v4-prefilter-v4:${stableHash(chains.map(({ directory, policy }) =>
      [directory, policy.templateRevision, policy.commonTokens(), policy.hotTokens()]))}`,
    discover(request, client, options) {
      const discover = discoveries.get(client.deployment.chainId);
      if (!discover) throw new Error('AGGREGATOR_DIRECTORY_CHAIN_UNSUPPORTED');
      return discover(request, client, options);
    },
    expandCandidates(request, client, candidates, options) {
      return discoveries.get(client.deployment.chainId)?.expand(request, client, candidates, options)
        ?? Promise.resolve(undefined);
    },
  });
}

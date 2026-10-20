// Historical Worker comparisons belong to validation tools, not production setup.
import { createAggregatorModeQuoteSource, type AggregatorSourceChain } from '../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/quote-source';
import { createSourceCandidates } from '../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/source-candidates';
import { createPoolSourceService } from '../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/service';
import { getPoolSourceProfile } from '../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/profiles';
import type { PoolSourceService, SourceProfile } from '../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import type { DirectoryDiscoveryConfig } from '../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/directory-discovery';
import { ROBINHOOD_DISCOVERY_POLICY } from '../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/robinhood';
import { stableHash } from '../../../src/ecosystems/evm/domains/swap-aggregator/client';
import type { AggregatorClient } from '../../../src/ecosystems/evm/domains/swap-aggregator/client';
import type { AggregatorCandidateOptions } from '../../../src/ecosystems/evm/domains/swap-aggregator/quote-source';
import type { DiscoveryRequest, KnownPoolRoutes, FastQuoteStage } from '../../../src/ecosystems/evm/domains/swap-aggregator/types';

type ComparisonChain = AggregatorSourceChain & {
  policy: Omit<DirectoryDiscoveryConfig, 'directory'>;
  sourceProfile: () => SourceProfile;
  fastRoutes?: (request: DiscoveryRequest, client: AggregatorClient, options: AggregatorCandidateOptions) => Promise<KnownPoolRoutes | FastQuoteStage | undefined>;
};

export function createWorkerComparisonQuoteSource(chains: readonly ComparisonChain[] = [
  { chainId: 4663, policy: ROBINHOOD_DISCOVERY_POLICY, sourceProfile: () => getPoolSourceProfile(4663)! },
], service: PoolSourceService = createPoolSourceService()) {
  return createAggregatorModeQuoteSource(chains.map((chain) => {
    const discover = createSourceCandidates(service, chain.sourceProfile, chain.policy);
    return { ...chain, revision: stableHash([chain.sourceProfile().revision, chain.policy.templateRevision, !!chain.fastRoutes]),
      candidateStages: (request, client, options) => discover(request, client, {
        ...options, fastRoutes: chain.fastRoutes && !options.fullOnly && options.needsRecovery?.() !== false
          ? chain.fastRoutes(request, client, options) : undefined,
      }) };
  }));
}

import type { AggregatorDeployment } from './types';
import { ROBINHOOD_AGGREGATOR_PROFILE } from './config/robinhood/profile';
import { ROBINHOOD_AGGREGATOR_DEPLOYMENT } from './deployments/robinhood';
import { AGGREGATOR_ABI_REVISION_PREFIX } from './abi/version';

export function getAggregatorDeployment(chainId: number): AggregatorDeployment | undefined {
  if (!ROBINHOOD_AGGREGATOR_PROFILE.enabled) return undefined;
  const deployment = getKnownAggregatorDeployment(chainId);
  return deployment?.revision.startsWith(AGGREGATOR_ABI_REVISION_PREFIX) ? deployment : undefined;
}
export function getKnownAggregatorDeployment(chainId: number): AggregatorDeployment | undefined {
  if (chainId !== ROBINHOOD_AGGREGATOR_PROFILE.chainId) return undefined;
  return ROBINHOOD_AGGREGATOR_DEPLOYMENT as AggregatorDeployment | undefined | null ?? undefined;
}
export { isAggregatorChain } from './chain-support';

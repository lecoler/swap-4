import type { AggregatorDeployment } from './types';
import { ROBINHOOD_AGGREGATOR_PROFILE } from './config/robinhood/profile';
import { getAggregatorCoreDeployment } from './deployments';
import { AGGREGATOR_ABI_REVISION_PREFIX } from './abi/version';
import { ROBINHOOD_MARKET_DEPLOYMENT } from './deployments/robinhood-markets';

export function getAggregatorDeployment(chainId: number): AggregatorDeployment | undefined {
  if (!ROBINHOOD_AGGREGATOR_PROFILE.enabled) return undefined;
  const deployment = getKnownAggregatorDeployment(chainId);
  return deployment?.revision.startsWith(AGGREGATOR_ABI_REVISION_PREFIX) ? deployment : undefined;
}
export function getKnownAggregatorDeployment(chainId: number): AggregatorDeployment | undefined {
  if (chainId !== ROBINHOOD_AGGREGATOR_PROFILE.chainId) return undefined;
  const base = getAggregatorCoreDeployment(chainId);
  const market = ROBINHOOD_MARKET_DEPLOYMENT;
  if (!base) return undefined;
  if (!market || market.executor.toLowerCase() !== base.contracts.SwapExecutor.toLowerCase()) return base;
  return { ...base, contracts: { ...base.contracts, PonsV2CurveAdapter: market.contracts.PonsV2CurveAdapter, FlapCurveAdapter: market.contracts.FlapCurveAdapter } };
}
export { isAggregatorChain } from './chain-support';

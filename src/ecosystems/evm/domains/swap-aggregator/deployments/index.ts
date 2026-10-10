import type { AggregatorDeployment } from '../types';
import { ROBINHOOD_AGGREGATOR_DEPLOYMENT } from './robinhood';

// Address-only lookup, also used by approval management without loading protocol profiles or ABIs.
export function getAggregatorCoreDeployment(chainId: number): AggregatorDeployment | undefined {
  const deployment = ROBINHOOD_AGGREGATOR_DEPLOYMENT as AggregatorDeployment | null | undefined;
  return deployment?.chainId === chainId ? deployment : undefined;
}

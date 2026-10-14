import { XLAYER_AGGREGATOR_DEPLOYMENT } from './xlayer';
import { PGP_AGGREGATOR_DEPLOYMENT } from './pgp';
import { ARBITRUM_AGGREGATOR_DEPLOYMENT } from './arbitrum';
import type { AggregatorDeployment } from '../types';
import { ROBINHOOD_AGGREGATOR_DEPLOYMENT } from './robinhood';
import { ETHEREUM_AGGREGATOR_DEPLOYMENT } from './ethereum';
import { BASE_AGGREGATOR_DEPLOYMENT } from './base';
import { BSC_AGGREGATOR_DEPLOYMENT } from './bsc';

// Address-only lookup, also used by approval management without loading protocol profiles or ABIs.
export function getAggregatorCoreDeployment(chainId: number): AggregatorDeployment | undefined {
  switch (chainId) {
    case 860621: return PGP_AGGREGATOR_DEPLOYMENT;
    case 196: return XLAYER_AGGREGATOR_DEPLOYMENT;
    case 42161: return ARBITRUM_AGGREGATOR_DEPLOYMENT;
    case 4663: return ROBINHOOD_AGGREGATOR_DEPLOYMENT;
    case 1: return ETHEREUM_AGGREGATOR_DEPLOYMENT;
    case 8453: return BASE_AGGREGATOR_DEPLOYMENT;
    case 56: return BSC_AGGREGATOR_DEPLOYMENT;
    default: return undefined;
  }
}

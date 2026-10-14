import { XLAYER_TAX_SIMULATOR_DEPLOYMENT } from './deployments/xlayer';
import { PGP_TAX_SIMULATOR_DEPLOYMENT } from './deployments/pgp';
import { ARBITRUM_TAX_SIMULATOR_DEPLOYMENT } from './deployments/arbitrum';
import type { Address } from 'viem';
import type { AggregatorDeployment } from './types';
import { ROBINHOOD_TAX_SIMULATOR_DEPLOYMENT } from './deployments/robinhood-tax-simulator';
import { ETHEREUM_TAX_SIMULATOR_DEPLOYMENT } from './deployments/ethereum';
import { BASE_TAX_SIMULATOR_DEPLOYMENT } from './deployments/base';
import { BSC_TAX_SIMULATOR_DEPLOYMENT } from './deployments/bsc';

export interface TaxSimulatorDeployment {
  chainId: number;
  revision: string;
  address: Address;
  executor: Address;
  quoter: Address;
  nativeSampleAmount: string;
}
export function getTaxSimulatorDeployment(deployment: AggregatorDeployment): TaxSimulatorDeployment | undefined {
  const config = [PGP_TAX_SIMULATOR_DEPLOYMENT, XLAYER_TAX_SIMULATOR_DEPLOYMENT, ARBITRUM_TAX_SIMULATOR_DEPLOYMENT, ROBINHOOD_TAX_SIMULATOR_DEPLOYMENT, ETHEREUM_TAX_SIMULATOR_DEPLOYMENT, BASE_TAX_SIMULATOR_DEPLOYMENT, BSC_TAX_SIMULATOR_DEPLOYMENT].find((d) => d?.chainId === deployment.chainId);
  return config?.chainId === deployment.chainId
    && config.executor.toLowerCase() === deployment.contracts.SwapExecutor.toLowerCase()
    && config.quoter.toLowerCase() === deployment.contracts.FixedRouteQuoter.toLowerCase() ? config : undefined;
}

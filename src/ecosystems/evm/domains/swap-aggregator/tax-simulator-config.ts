import type { Address } from 'viem';
import type { AggregatorDeployment } from './types';
import { ROBINHOOD_TAX_SIMULATOR_DEPLOYMENT } from './deployments/robinhood-tax-simulator';

export interface TaxSimulatorDeployment {
  chainId: number;
  revision: string;
  address: Address;
  executor: Address;
  quoter: Address;
  nativeSampleAmount: string;
}
export function getTaxSimulatorDeployment(deployment: AggregatorDeployment): TaxSimulatorDeployment | undefined {
  const config = ROBINHOOD_TAX_SIMULATOR_DEPLOYMENT;
  return config?.chainId === deployment.chainId
    && config.executor.toLowerCase() === deployment.contracts.SwapExecutor.toLowerCase()
    && config.quoter.toLowerCase() === deployment.contracts.FixedRouteQuoter.toLowerCase() ? config : undefined;
}

import type { AggregatorDeployment } from '../types';
// Populated only by the deployment tool after receipt/runtime/binding verification.
export const BSC_ROUTER_MARKETS: { executor: string; revision: string; sources: NonNullable<AggregatorDeployment['routerMarkets']> } | undefined = undefined;

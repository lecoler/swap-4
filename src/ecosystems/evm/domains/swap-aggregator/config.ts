import type { AggregatorDeployment } from './types';
import { isAggregatorChain } from './chain-support';
import { getAggregatorCoreDeployment } from './deployments';
import { AGGREGATOR_ABI_REVISION_PREFIX } from './abi/version';
import { getMarketConfig } from './market-config';
import { BSC_ROUTER_MARKETS } from './deployments/bsc-router-markets';

export function getAggregatorDeployment(chainId: number): AggregatorDeployment | undefined {
  if (!isAggregatorChain(chainId)) return undefined;
  const deployment = getKnownAggregatorDeployment(chainId);
  return deployment && (deployment.abiRevision === AGGREGATOR_ABI_REVISION_PREFIX
    || deployment.revision.includes(AGGREGATOR_ABI_REVISION_PREFIX)) ? deployment : undefined;
}
export function getKnownAggregatorDeployment(chainId: number): AggregatorDeployment | undefined {
  const core = getAggregatorCoreDeployment(chainId);
  const extension = chainId === 56 ? BSC_ROUTER_MARKETS : undefined;
  const base = core && extension?.executor.toLowerCase() === core.contracts.SwapExecutor.toLowerCase()
    ? { ...core, revision: `${core.revision}:${extension.revision}`, routerMarkets: [...core.routerMarkets ?? [], ...extension.sources] } : core;
  const market = getMarketConfig(chainId)?.deployment;
  if (!base) return undefined;
  if (!market || market.executor.toLowerCase() !== base.contracts.SwapExecutor.toLowerCase()) return base;
  return { ...base, contracts: { ...base.contracts, PonsV2CurveAdapter: market.contracts.PonsV2CurveAdapter, FlapCurveAdapter: market.contracts.FlapCurveAdapter,
    FourMemeCurveAdapter: market.contracts.FourMemeCurveAdapter, OpenFourCurveAdapter: market.contracts.OpenFourCurveAdapter, CheeseCurveAdapter: market.contracts.CheeseCurveAdapter } };
}
export { isAggregatorChain } from './chain-support';

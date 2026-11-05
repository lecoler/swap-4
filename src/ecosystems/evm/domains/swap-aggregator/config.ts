import type { AggregatorDeployment } from './types';
import { isAggregatorChain } from './chain-support';
import { getAggregatorCoreDeployment } from './deployments';
import { AGGREGATOR_ABI_REVISION_PREFIX } from './abi/version';
import { getStaticMarketConfig } from './market-config';
import { applyAdapterConfig } from './adapter-config';
import { BSC_ROUTER_MARKETS } from './deployments/bsc-router-markets';
import metricAdapters from './deployments/metric-adapters.json';

export function getAggregatorDeployment(chainId: number): AggregatorDeployment | undefined {
  if (!isAggregatorChain(chainId)) return undefined;
  const deployment = getKnownAggregatorDeployment(chainId);
  return deployment && (deployment.abiRevision === AGGREGATOR_ABI_REVISION_PREFIX
    || deployment.revision.includes(AGGREGATOR_ABI_REVISION_PREFIX)) ? deployment : undefined;
}
export function getKnownAggregatorDeployment(chainId: number): AggregatorDeployment | undefined {
  const base = getStaticAggregatorDeployment(chainId);
  return base && applyAdapterConfig(base);
}
export function getStaticAggregatorDeployment(chainId: number): AggregatorDeployment | undefined {
  const original = getAggregatorCoreDeployment(chainId);
  const metric = (metricAdapters as Partial<Record<number, { executor: string;factory: `0x${string}`;adapter: `0x${string}`;revision: string }>>)[chainId];
  const core = original && metric?.executor.toLowerCase() === original.contracts.SwapExecutor.toLowerCase()
    ? { ...original, metric: { factory: metric.factory, adapter: metric.adapter }, revision: `${original.revision}:${metric.revision}` } : original;
  const extension = chainId === 56 ? BSC_ROUTER_MARKETS : undefined;
  const base = core && extension?.executor.toLowerCase() === core.contracts.SwapExecutor.toLowerCase()
    ? { ...core, revision: `${core.revision}:${extension.revision}`, routerMarkets: [...core.routerMarkets ?? [], ...extension.sources] } : core;
  const market = getStaticMarketConfig(chainId)?.deployment;
  if (!base) return undefined;
  if (!market || market.executor.toLowerCase() !== base.contracts.SwapExecutor.toLowerCase()) return base;
  return { ...base, contracts: { ...base.contracts, PonsV2CurveAdapter: market.contracts.PonsV2CurveAdapter, FlapCurveAdapter: market.contracts.FlapCurveAdapter,
    FourMemeCurveAdapter: market.contracts.FourMemeCurveAdapter, OpenFourCurveAdapter: market.contracts.OpenFourCurveAdapter, CheeseCurveAdapter: market.contracts.CheeseCurveAdapter,
    GeniusCurveAdapter: market.contracts.GeniusCurveAdapter } };
}
export { isAggregatorChain } from './chain-support';

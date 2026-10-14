import { decodeFunctionResult, encodeAbiParameters, encodeFunctionData, parseAbi, parseAbiParameters, type Address } from 'viem';
import { createPublicReadClient } from '../../../../domains/rpc/public-read-client';
import type { AggregatorDeployment, Boundary } from '../../../../domains/swap-aggregator/types';
import { EMPTY_BOUNDARY } from '../../../../domains/swap-aggregator/candidate-request';
import { getAggregatorProfile } from '../../../../domains/swap-aggregator/config/profiles';
import { computeV2PoolAddress } from '../../../../domains/swap-aggregator/pool-address';
import { getQuoteCacheSoftTtlMs } from '../../../../config/quote-lifetime';
import { checkAborted } from './pool-sources/compat';

export const ROUTER_MARKET_ABI = parseAbi(['function marketInfo() view returns((address asset,address representation,address token,address pool,address underlyingRouter))']);
export const ROUTER_MARKET_HOP = parseAbiParameters('address router,address pool,address representation');
const cache = new Map<string, { at: number; task: Promise<RouterMarket> }>();
type Source = NonNullable<AggregatorDeployment['routerMarkets']>[number];
export interface RouterMarket { source: Source; asset: Address; representation: Address; token: Address; pool: Address; underlyingRouter: Address }
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export async function readRouterMarket(deployment: AggregatorDeployment, source: Source): Promise<RouterMarket> {
  const key = `${deployment.chainId}:${deployment.revision}:${source.adapter.toLowerCase()}`;
  const previous = cache.get(key), now = Date.now();
  if (previous && now >= previous.at && now - previous.at < getQuoteCacheSoftTtlMs(deployment.chainId)) return previous.task;
  const task = (async () => {
    const result = await createPublicReadClient(deployment.chainId).call({ to: source.adapter,
      data: encodeFunctionData({ abi: ROUTER_MARKET_ABI, functionName: 'marketInfo' }), gas: 2_000_000n, batch: false });
    const market = decodeFunctionResult({ abi: ROUTER_MARKET_ABI, functionName: 'marketInfo', data: result.data! });
    const profile = getAggregatorProfile(deployment.chainId), hash = profile.initCodeHashes[source.factory.toLowerCase()];
    if (!hash || !profile.sources.v2Sources.some((s) => same(s.factory, source.factory)) || !same(market.pool,
      computeV2PoolAddress(source.factory, market.representation, market.token, hash))) throw new Error('ROUTER_MARKET_IDENTITY_MISMATCH');
    return { ...market, source };
  })();
  cache.set(key, { at: now, task });
  void task.catch(() => { if (cache.get(key)?.task === task) cache.delete(key); });
  while (cache.size > 48) cache.delete(cache.keys().next().value!);
  return task;
}
export async function prepareRouterMarkets(deployment: AggregatorDeployment, input: Address, output: Address, signal?: AbortSignal) {
  const results = await Promise.allSettled((deployment.routerMarkets ?? []).map((source) => readRouterMarket(deployment, source)));
  checkAborted(signal);
  const markets = results.flatMap((r) => r.status === 'fulfilled' ? [r.value] : []);
  const firstMarket = markets.find((m) => m.source.sell && same(input, m.token));
  const lastMarket = markets.find((m) => m.source.buy && same(output, m.token));
  const boundary = (m: RouterMarket, first: boolean): Boundary => ({ ...EMPTY_BOUNDARY, enabled: true, internalMarket: true,
    tokenIn: first ? m.token : m.asset, tokenOut: first ? m.asset : m.token, adapter: m.source.adapter,
    data: encodeAbiParameters(ROUTER_MARKET_HOP, [m.source.router, m.pool, m.representation]) });
  return { first: firstMarket ? boundary(firstMarket, true) : undefined, last: lastMarket ? boundary(lastMarket, false) : undefined,
    markets: [firstMarket, lastMarket].filter((m): m is RouterMarket => !!m) };
}

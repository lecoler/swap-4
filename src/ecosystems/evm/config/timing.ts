/** Pure shared policy: usable by the browser and the candidate service. */
export const EVM_BLOCK_TIMES: Readonly<Record<number, number>> = { 56:450,8453:2000,1:12000,42161:250,860621:3000,196:1000,4663:100 };
export const ROUTE_REDISCOVERY_MS=30000;
export const AGGREGATOR_PRICE_MAX_AGE_MS=15000;
export const MIN_CHAIN_REFRESH_INTERVAL_MS=1000;
export const CANDIDATE_CACHE_MS=5000;
export const deriveChainRefreshIntervalMs=(blockMs:number)=>Math.max(MIN_CHAIN_REFRESH_INTERVAL_MS,Math.floor(blockMs/0.3));
export function candidateTiming(chainId:number) {
  const block=EVM_BLOCK_TIMES[chainId];if(block===undefined)throw Error('UNSUPPORTED_CHAIN');
  // A request's execution budget is independent of cached data freshness.
  return { roundMs:ROUTE_REDISCOVERY_MS, cacheMs:CANDIDATE_CACHE_MS, depthMs:CANDIDATE_CACHE_MS, prepareReserveMs:5000 };
}

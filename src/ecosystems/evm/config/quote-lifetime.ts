import { getChain, getChainRefreshIntervalMs } from './chains';
import { ROUTE_REDISCOVERY_MS } from './timing';

/** EVM Swap 刷新统一入口；到期触发后台工作，是否可复用旧值由各领域判断。 */
export const SWAP_REFRESH_POLICY = {
  dynamicTax: { minimumMs: 15_000, maximumMs: 30_000, blockTimeMultiplier: 2 },
  simulationRetryMs: 15_000,
  routeRediscoveryMs: ROUTE_REDISCOVERY_MS,
  allowanceMinimumMs: 15_000,
  gasPriceMs: 15_000,
  handlerTaxRetryMultiplier: 2,
  handlerTaxRefreshCooldownMs: 30_000,
} as const;

export function getSwapRefreshIntervalMs(
  chainId: number,
  task: 'quote' | 'price' | 'gasPrice' | 'dynamicTax' | 'allowance' | 'handlerTaxRetry' | 'internalDetails',
): number {
  if (task === 'gasPrice') return SWAP_REFRESH_POLICY.gasPriceMs;
  if (task === 'dynamicTax') {
    const policy = SWAP_REFRESH_POLICY.dynamicTax;
    return Math.min(policy.maximumMs, Math.max(policy.minimumMs,
      getChain(chainId).expectedBlockTimeMs * policy.blockTimeMultiplier));
  }
  const interval = getChainRefreshIntervalMs(chainId);
  if (task === 'allowance') return Math.max(interval, SWAP_REFRESH_POLICY.allowanceMinimumMs);
  if (task === 'handlerTaxRetry') return interval * SWAP_REFRESH_POLICY.handlerTaxRetryMultiplier;
  return interval;
}

export const QUOTE_CACHE_SOFT_REFRESH_MULTIPLIER = 2;
export const QUOTE_CACHE_HARD_EXPIRY_MULTIPLIER = 8;

export function getQuoteCacheSoftTtlMs(chainId: number): number {
  return getSwapRefreshIntervalMs(chainId, 'quote') * QUOTE_CACHE_SOFT_REFRESH_MULTIPLIER;
}

export function getQuoteCacheTtlMs(chainId: number): number {
  return getSwapRefreshIntervalMs(chainId, 'quote') * QUOTE_CACHE_HARD_EXPIRY_MULTIPLIER;
}

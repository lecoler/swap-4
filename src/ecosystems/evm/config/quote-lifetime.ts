import { getChainRefreshIntervalMs } from './chains';

export const QUOTE_CACHE_SOFT_REFRESH_MULTIPLIER = 2;
export const QUOTE_CACHE_HARD_EXPIRY_MULTIPLIER = 8;

export function getQuoteCacheSoftTtlMs(chainId: number): number {
  return getChainRefreshIntervalMs(chainId) * QUOTE_CACHE_SOFT_REFRESH_MULTIPLIER;
}

export function getQuoteCacheTtlMs(chainId: number): number {
  return getChainRefreshIntervalMs(chainId) * QUOTE_CACHE_HARD_EXPIRY_MULTIPLIER;
}

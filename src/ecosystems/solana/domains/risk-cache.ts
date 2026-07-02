import { fetchSolanaTokenRiskComparison, type SolanaRiskComparison } from './risk';

export const SOLANA_RISK_CACHE_TTL_MS = 60_000;

const cache = new Map<string, { expiresAt: number; value: SolanaRiskComparison }>();
const inflight = new Map<string, Promise<SolanaRiskComparison>>();

function cacheKey(mint: string): string {
  return mint;
}

export function getCachedSolanaRiskComparison(mint: string, now = Date.now()): SolanaRiskComparison | undefined {
  const entry = cache.get(cacheKey(mint));
  if (!entry || entry.expiresAt <= now) {
    if (entry) cache.delete(cacheKey(mint));
    return undefined;
  }
  return entry.value;
}

export function setCachedSolanaRiskComparison(
  mint: string,
  value: SolanaRiskComparison,
  now = Date.now(),
): SolanaRiskComparison {
  cache.set(cacheKey(mint), { value, expiresAt: now + SOLANA_RISK_CACHE_TTL_MS });
  return value;
}

export function clearSolanaRiskCache(): void {
  cache.clear();
  inflight.clear();
}

export function fetchSolanaTokenRiskComparisonCached(
  mint: string,
  fetcher: typeof fetch = fetch,
  now = Date.now(),
): Promise<SolanaRiskComparison> {
  const cached = getCachedSolanaRiskComparison(mint, now);
  if (cached) return Promise.resolve(cached);
  const key = cacheKey(mint);
  const pending = inflight.get(key);
  if (pending) return pending;
  const request = fetchSolanaTokenRiskComparison(mint, fetcher)
    .then((comparison) => setCachedSolanaRiskComparison(mint, comparison, Date.now()))
    .finally(() => inflight.delete(key));
  inflight.set(key, request);
  return request;
}

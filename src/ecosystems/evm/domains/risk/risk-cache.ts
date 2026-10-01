import type { GoPlusSecurityPayload } from './goplus';
import { freshGoPlusData, goPlusDataStore } from '../token-security/goplus-cache';

export const RISK_CACHE_TTL_MS = 5 * 60_000;

const riskInFlight = new Map<string, Promise<GoPlusSecurityPayload | null>>();

export function buildRiskCacheKey(chainId: number, address: string): string {
  return `${chainId}|${address.toLowerCase()}`;
}

export function getCachedRisk(key: string, now = Date.now()): GoPlusSecurityPayload | null | undefined {
  return freshGoPlusData(goPlusDataStore, key, RISK_CACHE_TTL_MS, now)?.payload as GoPlusSecurityPayload | null | undefined;
}

export function setCachedRisk(key: string, payload: GoPlusSecurityPayload | null, now = Date.now()): void {
  // Reusing a source response must not refresh its original acquisition time.
  if (getCachedRisk(key, now) === payload) return;
  goPlusDataStore.set(key, { payload: payload as Record<string, unknown> | null, fetchedAt: now });
}

export function loadCachedRisk(
  key: string,
  load: () => Promise<GoPlusSecurityPayload | null>,
): Promise<GoPlusSecurityPayload | null> {
  const cached = getCachedRisk(key);
  if (cached !== undefined) return Promise.resolve(cached);

  const pending = riskInFlight.get(key);
  if (pending) return pending;

  const request = load()
    .then((payload) => {
      setCachedRisk(key, payload);
      return payload;
    })
    .finally(() => {
      if (riskInFlight.get(key) === request) riskInFlight.delete(key);
    });
  riskInFlight.set(key, request);
  return request;
}

export function clearRiskCache(): void {
  goPlusDataStore.clear();
  riskInFlight.clear();
}

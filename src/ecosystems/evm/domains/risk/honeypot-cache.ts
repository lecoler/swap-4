import type { HoneypotIsHoneypotPayload } from './honeypot';

export const HONEYPOT_RISK_CACHE_TTL_MS = 5 * 60_000;

interface HoneypotRiskCacheEntry {
  payload: HoneypotIsHoneypotPayload | null;
  createdAt: number;
}

const honeypotRiskCache = new Map<string, HoneypotRiskCacheEntry>();
const honeypotRiskInFlight = new Map<string, Promise<HoneypotIsHoneypotPayload | null>>();

export function buildHoneypotRiskCacheKey(chainId: number, address: string): string {
  return `${chainId}|${address.toLowerCase()}`;
}

export function getCachedHoneypotRisk(key: string, now = Date.now()): HoneypotIsHoneypotPayload | null | undefined {
  const entry = honeypotRiskCache.get(key);
  if (!entry) return undefined;
  if (now - entry.createdAt > HONEYPOT_RISK_CACHE_TTL_MS) {
    honeypotRiskCache.delete(key);
    return undefined;
  }
  return entry.payload;
}

export function setCachedHoneypotRisk(
  key: string,
  payload: HoneypotIsHoneypotPayload | null,
  now = Date.now(),
): void {
  honeypotRiskCache.set(key, { payload, createdAt: now });
}

export function loadCachedHoneypotRisk(
  key: string,
  load: () => Promise<HoneypotIsHoneypotPayload | null>,
): Promise<HoneypotIsHoneypotPayload | null> {
  const cached = getCachedHoneypotRisk(key);
  if (cached !== undefined) return Promise.resolve(cached);

  const pending = honeypotRiskInFlight.get(key);
  if (pending) return pending;

  let request: Promise<HoneypotIsHoneypotPayload | null>;
  request = load()
    .then((payload) => {
      setCachedHoneypotRisk(key, payload);
      return payload;
    })
    .finally(() => {
      if (honeypotRiskInFlight.get(key) === request) honeypotRiskInFlight.delete(key);
    });
  honeypotRiskInFlight.set(key, request);
  return request;
}

export function clearHoneypotRiskCache(): void {
  honeypotRiskCache.clear();
  honeypotRiskInFlight.clear();
}

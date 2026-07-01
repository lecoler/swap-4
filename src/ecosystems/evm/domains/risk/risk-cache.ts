import type { GoPlusSecurityPayload } from './goplus';

export const RISK_CACHE_TTL_MS = 5 * 60_000;

interface RiskCacheEntry {
  payload: GoPlusSecurityPayload | null;
  createdAt: number;
}

const riskCache = new Map<string, RiskCacheEntry>();
const riskInFlight = new Map<string, Promise<GoPlusSecurityPayload | null>>();

export function buildRiskCacheKey(chainId: number, address: string): string {
  return `${chainId}|${address.toLowerCase()}`;
}

export function getCachedRisk(key: string, now = Date.now()): GoPlusSecurityPayload | null | undefined {
  const entry = riskCache.get(key);
  if (!entry) return undefined;
  if (now - entry.createdAt > RISK_CACHE_TTL_MS) {
    riskCache.delete(key);
    return undefined;
  }
  return entry.payload;
}

export function setCachedRisk(key: string, payload: GoPlusSecurityPayload | null, now = Date.now()): void {
  // 风险数据来自第三方，仅作为提示缓存；交易是否可执行仍以 RouteFi 报价和用户确认为准。
  riskCache.set(key, { payload, createdAt: now });
}

export function loadCachedRisk(
  key: string,
  load: () => Promise<GoPlusSecurityPayload | null>,
): Promise<GoPlusSecurityPayload | null> {
  const cached = getCachedRisk(key);
  if (cached !== undefined) return Promise.resolve(cached);

  const pending = riskInFlight.get(key);
  if (pending) return pending;

  let request: Promise<GoPlusSecurityPayload | null>;
  request = load()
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
  riskCache.clear();
  riskInFlight.clear();
}

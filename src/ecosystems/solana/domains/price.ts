import { normalizeSolanaMintForApi } from './address';
import { SOLANA_PRICE_URL } from './config';

export interface SolanaPriceInfo {
  usdPrice: number;
  blockId?: number;
  decimals?: number;
  priceChange24h?: number;
  liquidity?: number;
  createdAt?: string;
}

export type SolanaPriceMap = Record<string, SolanaPriceInfo>;

export const SOLANA_PRICE_CACHE_TTL_MS = 15_000;

interface SolanaPriceCacheEntry {
  expiresAt: number;
  value: SolanaPriceMap;
}

const solanaPriceCache = new Map<string, SolanaPriceCacheEntry>();
const solanaPriceInFlight = new Map<string, Promise<SolanaPriceMap>>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function readFiniteNumber(value: unknown): number | undefined {
  const numeric = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof numeric === 'number' && Number.isFinite(numeric) ? numeric : undefined;
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function readPricePayload(body: unknown, mint: string): unknown {
  if (!isRecord(body)) return undefined;
  if (mint in body) return body[mint];
  return isRecord(body.data) ? body.data[mint] : undefined;
}

function readUsdPrice(payload: unknown): number | undefined {
  if (!isRecord(payload)) return readFiniteNumber(payload);
  const tokenPrice = isRecord(payload.tokenPrice) ? readFiniteNumber(payload.tokenPrice.price) : undefined;
  return readFiniteNumber(payload.usdPrice)
    ?? readFiniteNumber(payload.price)
    ?? tokenPrice;
}

function normalizePriceInfo(payload: unknown): SolanaPriceInfo | undefined {
  const usdPrice = readUsdPrice(payload);
  if (usdPrice === undefined || usdPrice <= 0) return undefined;
  if (!isRecord(payload)) return { usdPrice };

  return {
    usdPrice,
    blockId: readFiniteNumber(payload.blockId),
    decimals: readFiniteNumber(payload.decimals),
    priceChange24h: readFiniteNumber(payload.priceChange24h),
    liquidity: readFiniteNumber(payload.liquidity),
    createdAt: readString(payload.createdAt),
  };
}

export function normalizeSolanaPriceMint(mint: string): string {
  return normalizeSolanaMintForApi(mint);
}

export function getSolanaPriceMints(mints: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const mint of mints) {
    const normalized = normalizeSolanaPriceMint(mint);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

export function buildSolanaPriceCacheKey(mints: readonly string[]): string {
  return [...getSolanaPriceMints(mints)].sort().join('|');
}

export function buildSolanaPriceUrl(mints: readonly string[]): string {
  const normalizedMints = getSolanaPriceMints(mints);
  const url = new URL(SOLANA_PRICE_URL);
  url.searchParams.set('ids', normalizedMints.join(','));
  return url.toString();
}

export async function fetchSolanaPrices(
  mints: readonly string[],
  fetcher: typeof fetch = fetch,
): Promise<SolanaPriceMap> {
  const normalizedMints = getSolanaPriceMints(mints);
  if (!normalizedMints.length) return {};

  const response = await fetcher(buildSolanaPriceUrl(normalizedMints));
  const body = await response.json().catch(() => undefined) as unknown;
  if (!response.ok) {
    throw new Error(`Solana price failed: ${response.status}`);
  }

  const prices: SolanaPriceMap = {};
  for (const mint of normalizedMints) {
    const priceInfo = normalizePriceInfo(readPricePayload(body, mint));
    if (priceInfo) prices[mint] = priceInfo;
  }
  return prices;
}

export function getCachedSolanaPrices(mints: readonly string[], now = Date.now()): SolanaPriceMap | undefined {
  const cacheKey = buildSolanaPriceCacheKey(mints);
  if (!cacheKey) return undefined;
  const cached = solanaPriceCache.get(cacheKey);
  return cached && cached.expiresAt > now ? cached.value : undefined;
}

export function setCachedSolanaPrices(
  mints: readonly string[],
  prices: SolanaPriceMap,
  now = Date.now(),
): void {
  const cacheKey = buildSolanaPriceCacheKey(mints);
  if (!cacheKey) return;
  solanaPriceCache.set(cacheKey, {
    expiresAt: now + SOLANA_PRICE_CACHE_TTL_MS,
    value: prices,
  });
}

export function clearSolanaPriceCache(): void {
  solanaPriceCache.clear();
  solanaPriceInFlight.clear();
}

export function fetchSolanaPricesCached(
  mints: readonly string[],
  fetcher: typeof fetch = fetch,
  now = Date.now(),
): Promise<SolanaPriceMap> {
  const cacheKey = buildSolanaPriceCacheKey(mints);
  if (!cacheKey) return Promise.resolve({});

  const cached = getCachedSolanaPrices(mints, now);
  if (cached) return Promise.resolve(cached);

  const existing = solanaPriceInFlight.get(cacheKey);
  if (existing) return existing;

  const request = fetchSolanaPrices(mints, fetcher)
    .then((prices) => {
      setCachedSolanaPrices(mints, prices, now);
      return prices;
    })
    .finally(() => {
      solanaPriceInFlight.delete(cacheKey);
    });
  solanaPriceInFlight.set(cacheKey, request);
  return request;
}

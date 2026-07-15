import type { Address } from '../routefi/types';
import type { HandlerTaxResult } from './handler-tax-rules';

export const HANDLER_TAX_CACHE_SCHEMA_VERSION = 1;
export const HANDLER_TAX_RESULT_CACHE_MAX_ENTRIES_PER_CHAIN = 64;

export type HandlerTaxSimulationMode = 'paired-route' | 'independent-route';
export type HandlerTaxCacheFreshness = 'fresh' | 'stale';

export interface HandlerTaxResultCacheKeyInput {
  chainId: number;
  targetToken: Address;
  effectiveAccount: Address;
  simulationMode: HandlerTaxSimulationMode;
  routeContextHash: string;
  buyRouteHash?: string;
  sellRouteHash?: string;
  handlerAddress: Address;
  configVersion: string;
  sampleAmount: bigint;
  transferBps: bigint;
  transferProbe: Address;
  flags: number;
}

interface HandlerTaxResultCacheEntry {
  result: HandlerTaxResult;
  freshUntil: number;
  expiresAt: number;
}

export interface HandlerTaxResultCacheHit {
  freshness: HandlerTaxCacheFreshness;
  result: HandlerTaxResult;
}

const cacheByChain = new Map<number, Map<string, HandlerTaxResultCacheEntry>>();

function normalized(value: string): string {
  return value.toLowerCase();
}

export function buildHandlerTaxResultCacheKey(input: HandlerTaxResultCacheKeyInput): string {
  return [
    HANDLER_TAX_CACHE_SCHEMA_VERSION,
    input.chainId,
    normalized(input.targetToken),
    normalized(input.effectiveAccount),
    input.simulationMode,
    normalized(input.routeContextHash),
    normalized(input.buyRouteHash ?? ''),
    normalized(input.sellRouteHash ?? ''),
    normalized(input.handlerAddress),
    input.configVersion,
    input.sampleAmount,
    input.transferBps,
    normalized(input.transferProbe),
    input.flags,
  ].join(':');
}

function ttlFor(result: HandlerTaxResult, mode: HandlerTaxSimulationMode): { freshMs: number; hardMs: number } {
  if (result.status !== 'success') return { freshMs: 15_000, hardMs: 15_000 };
  return mode === 'paired-route'
    ? { freshMs: 60_000, hardMs: 5 * 60_000 }
    : { freshMs: 30_000, hardMs: 2 * 60_000 };
}

export function readHandlerTaxResultCache(
  chainId: number,
  key: string,
  currentTime = Date.now(),
): HandlerTaxResultCacheHit | undefined {
  const chainCache = cacheByChain.get(chainId);
  const entry = chainCache?.get(key);
  if (!entry) return undefined;
  if (currentTime >= entry.expiresAt) {
    chainCache?.delete(key);
    if (chainCache?.size === 0) cacheByChain.delete(chainId);
    return undefined;
  }
  chainCache?.delete(key);
  chainCache?.set(key, entry);
  return {
    freshness: currentTime < entry.freshUntil ? 'fresh' : 'stale',
    result: entry.result,
  };
}

export function writeHandlerTaxResultCache(input: {
  chainId: number;
  key: string;
  mode: HandlerTaxSimulationMode;
  result: HandlerTaxResult;
  currentTime?: number;
}): void {
  const currentTime = input.currentTime ?? Date.now();
  const ttl = ttlFor(input.result, input.mode);
  const chainCache = cacheByChain.get(input.chainId) ?? new Map<string, HandlerTaxResultCacheEntry>();
  chainCache.delete(input.key);
  chainCache.set(input.key, {
    result: input.result,
    freshUntil: currentTime + ttl.freshMs,
    expiresAt: currentTime + ttl.hardMs,
  });
  cacheByChain.set(input.chainId, chainCache);
  while (chainCache.size > HANDLER_TAX_RESULT_CACHE_MAX_ENTRIES_PER_CHAIN) {
    const oldestKey = chainCache.keys().next().value as string | undefined;
    if (!oldestKey) break;
    chainCache.delete(oldestKey);
  }
}

export function clearHandlerTaxResultCache(chainId?: number): void {
  if (chainId === undefined) cacheByChain.clear();
  else cacheByChain.delete(chainId);
}


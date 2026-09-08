import type { Address } from '../trading/types';
import { SWAP_REFRESH_POLICY } from '../../config/quote-lifetime';
import {
  hasMeasuredHandlerTaxEvidence,
  type HandlerTaxResult,
} from './handler-tax-rules';

export const HANDLER_TAX_CACHE_SCHEMA_VERSION = 5;
export const HANDLER_TAX_RESULT_CACHE_MAX_ENTRIES_PER_CHAIN = 64;
export const HANDLER_TAX_RESULT_CACHE_MAX_ENTRIES = 128;
export const HANDLER_TAX_TRUSTED_MS = 60 * 60_000;
export const HANDLER_TAX_BOOTSTRAP_MS = 6 * 60 * 60_000;
export const HANDLER_TAX_DISPLAY_MS = 30 * 24 * 60 * 60_000;
export const HANDLER_TAX_NEGATIVE_MS = 15_000;

export type HandlerTaxSimulationMode = 'paired-route' | 'independent-route';
export type HandlerTaxCacheFreshness = 'fresh' | 'stale';
export type HandlerTaxReadiness = 'trusted-exact' | 'bootstrap' | 'display-only';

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
  keyInput: HandlerTaxResultCacheKeyInput;
  result: HandlerTaxResult;
  measuredAt: number;
  trustedUntil: number;
  bootstrapUntil: number;
  displayUntil: number;
  lastUsedAt: number;
}

export interface HandlerTaxResultCacheHit {
  freshness: HandlerTaxCacheFreshness;
  readiness?: HandlerTaxReadiness;
  result: HandlerTaxResult;
  measuredAt: number;
  shouldRefresh: boolean;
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

export function buildHandlerTaxHintKey(input: HandlerTaxResultCacheKeyInput): string {
  return [
    HANDLER_TAX_CACHE_SCHEMA_VERSION,
    input.chainId,
    normalized(input.targetToken),
    normalized(input.effectiveAccount),
    normalized(input.handlerAddress),
    input.configVersion,
  ].join(':');
}

function classify(entry: HandlerTaxResultCacheEntry, currentTime: number): HandlerTaxReadiness | undefined {
  if (!Number.isFinite(entry.measuredAt) || entry.measuredAt < 0 || entry.measuredAt > currentTime + 60_000) return undefined;
  if (!(entry.measuredAt <= entry.trustedUntil && entry.trustedUntil <= entry.bootstrapUntil && entry.bootstrapUntil <= entry.displayUntil)) {
    return undefined;
  }
  if (currentTime < entry.trustedUntil) return 'trusted-exact';
  if (currentTime < entry.bootstrapUntil) return 'bootstrap';
  if (currentTime < entry.displayUntil) return 'display-only';
  return undefined;
}

function enforceLimits(): void {
  for (const [chainId, chainCache] of cacheByChain) {
    while (chainCache.size > HANDLER_TAX_RESULT_CACHE_MAX_ENTRIES_PER_CHAIN) {
      const oldestKey = chainCache.keys().next().value as string | undefined;
      if (!oldestKey) break;
      chainCache.delete(oldestKey);
    }
    if (!chainCache.size) cacheByChain.delete(chainId);
  }
  let total = Array.from(cacheByChain.values()).reduce((sum, chainCache) => sum + chainCache.size, 0);
  while (total > HANDLER_TAX_RESULT_CACHE_MAX_ENTRIES) {
    let oldest: { chainId: number; key: string; lastUsedAt: number } | undefined;
    for (const [chainId, chainCache] of cacheByChain) {
      for (const [key, entry] of chainCache) {
        if (!oldest || entry.lastUsedAt < oldest.lastUsedAt) oldest = { chainId, key, lastUsedAt: entry.lastUsedAt };
      }
    }
    if (!oldest) break;
    const chainCache = cacheByChain.get(oldest.chainId);
    chainCache?.delete(oldest.key);
    if (!chainCache?.size) cacheByChain.delete(oldest.chainId);
    total -= 1;
  }
}

export function readHandlerTaxResultCache(
  chainId: number,
  key: string,
  currentTime = Date.now(),
): HandlerTaxResultCacheHit | undefined {
  const chainCache = cacheByChain.get(chainId);
  const entry = chainCache?.get(key);
  if (!entry) return undefined;
  if (!hasMeasuredHandlerTaxEvidence(entry.result)) {
    if (currentTime >= entry.displayUntil) {
      chainCache?.delete(key);
      return undefined;
    }
    return {
      freshness: 'fresh',
      readiness: undefined,
      result: entry.result,
      measuredAt: entry.measuredAt,
      shouldRefresh: false,
    };
  }
  const readiness = classify(entry, currentTime);
  if (!readiness) {
    chainCache?.delete(key);
    if (chainCache?.size === 0) cacheByChain.delete(chainId);
    return undefined;
  }
  chainCache?.delete(key);
  entry.lastUsedAt = currentTime;
  chainCache?.set(key, entry);
  return {
    freshness: readiness === 'trusted-exact' ? 'fresh' : 'stale',
    readiness,
    result: entry.result,
    measuredAt: entry.measuredAt,
    shouldRefresh: currentTime - entry.measuredAt >= SWAP_REFRESH_POLICY.handlerTaxRefreshCooldownMs,
  };
}

export async function hydrateHandlerTaxResultCache(
  keyInput: HandlerTaxResultCacheKeyInput,
  currentTime = Date.now(),
): Promise<HandlerTaxResultCacheHit | undefined> {
  const key = buildHandlerTaxResultCacheKey(keyInput);
  const memoryHit = readHandlerTaxResultCache(keyInput.chainId, key, currentTime);
  if (memoryHit) return memoryHit;
  try {
    const runtime = await import('./handler-tax-persistent-cache');
    const persisted = await runtime.readPersistedHandlerTaxEvidence(key);
    if (
      !persisted
      || persisted.schemaVersion !== HANDLER_TAX_CACHE_SCHEMA_VERSION
      || !hasMeasuredHandlerTaxEvidence(persisted.result)
    ) {
      return undefined;
    }
    writeMemoryEntry({
      keyInput,
      key,
      result: persisted.result,
      measuredAt: persisted.measuredAt,
      trustedUntil: persisted.trustedUntil,
      bootstrapUntil: persisted.bootstrapUntil,
      displayUntil: persisted.displayUntil,
      lastUsedAt: persisted.lastUsedAt,
    });
    return readHandlerTaxResultCache(keyInput.chainId, key, currentTime);
  } catch {
    return undefined;
  }
}

function writeMemoryEntry(input: HandlerTaxResultCacheEntry & { key: string }): void {
  const chainCache = cacheByChain.get(input.keyInput.chainId) ?? new Map<string, HandlerTaxResultCacheEntry>();
  chainCache.delete(input.key);
  chainCache.set(input.key, {
    keyInput: input.keyInput,
    result: input.result,
    measuredAt: input.measuredAt,
    trustedUntil: input.trustedUntil,
    bootstrapUntil: input.bootstrapUntil,
    displayUntil: input.displayUntil,
    lastUsedAt: input.lastUsedAt,
  });
  cacheByChain.set(input.keyInput.chainId, chainCache);
  enforceLimits();
}

export function writeHandlerTaxResultCache(input: {
  keyInput: HandlerTaxResultCacheKeyInput;
  key?: string;
  result: HandlerTaxResult;
  currentTime?: number;
}): void {
  const currentTime = input.currentTime ?? Date.now();
  const key = input.key ?? buildHandlerTaxResultCacheKey(input.keyInput);
  const hasMeasuredEvidence = hasMeasuredHandlerTaxEvidence(input.result);
  const trustedUntil = currentTime + (hasMeasuredEvidence ? HANDLER_TAX_TRUSTED_MS : HANDLER_TAX_NEGATIVE_MS);
  const bootstrapUntil = currentTime + (hasMeasuredEvidence ? HANDLER_TAX_BOOTSTRAP_MS : HANDLER_TAX_NEGATIVE_MS);
  const displayUntil = currentTime + (hasMeasuredEvidence ? HANDLER_TAX_DISPLAY_MS : HANDLER_TAX_NEGATIVE_MS);
  writeMemoryEntry({
    keyInput: input.keyInput,
    key,
    result: input.result,
    measuredAt: currentTime,
    trustedUntil,
    bootstrapUntil,
    displayUntil,
    lastUsedAt: currentTime,
  });
  if (!hasMeasuredEvidence) return;
  void import('./handler-tax-persistent-cache').then((runtime) => {
    const hintKey = buildHandlerTaxHintKey(input.keyInput);
    runtime.queuePersistedHandlerTaxWrite(
      {
        key,
        hintKey,
        chainId: input.keyInput.chainId,
        result: input.result,
        measuredAt: currentTime,
        trustedUntil,
        bootstrapUntil,
        displayUntil,
        lastUsedAt: currentTime,
        schemaVersion: HANDLER_TAX_CACHE_SCHEMA_VERSION,
      },
      {
        key: hintKey,
        chainId: input.keyInput.chainId,
        latestEvidenceKey: key,
        result: input.result,
        measuredAt: currentTime,
        bootstrapUntil,
        displayUntil,
        lastUsedAt: currentTime,
        schemaVersion: HANDLER_TAX_CACHE_SCHEMA_VERSION,
      },
    );
  }).catch(() => undefined);
}

export function clearHandlerTaxResultCache(chainId?: number): void {
  if (chainId === undefined) cacheByChain.clear();
  else cacheByChain.delete(chainId);
}

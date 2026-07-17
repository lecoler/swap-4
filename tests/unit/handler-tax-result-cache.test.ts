import { beforeEach, describe, expect, it } from 'vitest';
import {
  HANDLER_TAX_CACHE_SCHEMA_VERSION,
  HANDLER_TAX_RESULT_CACHE_MAX_ENTRIES_PER_CHAIN,
  buildHandlerTaxResultCacheKey,
  clearHandlerTaxResultCache,
  readHandlerTaxResultCache,
  writeHandlerTaxResultCache,
  type HandlerTaxResultCacheKeyInput,
} from '../../src/ecosystems/evm/domains/handler/handler-tax-result-cache';
import type { HandlerTaxResult } from '../../src/ecosystems/evm/domains/handler/handler-tax-rules';

const baseKey: HandlerTaxResultCacheKeyInput = {
  chainId: 56,
  targetToken: '0x1111111111111111111111111111111111111111',
  effectiveAccount: '0x2222222222222222222222222222222222222222',
  simulationMode: 'paired-route',
  routeContextHash: `0x${'3'.repeat(64)}`,
  buyRouteHash: `0x${'3'.repeat(64)}`,
  sellRouteHash: `0x${'4'.repeat(64)}`,
  handlerAddress: '0x5555555555555555555555555555555555555555',
  configVersion: 'quote-engine:100',
  sampleAmount: 1_000n,
  transferBps: 1_000n,
  transferProbe: '0x6666666666666666666666666666666666666666',
  flags: 7,
};
const result: HandlerTaxResult = {
  status: 'success',
  buyTaxBps: 100,
  sellTaxBps: 200,
  transferTaxBps: 0,
  failedStage: 0,
  statusBits: 7,
};

describe('Handler tax result cache', () => {
  beforeEach(() => clearHandlerTaxResultCache());

  it('uses the parameterized Handler cache schema', () => {
    expect(HANDLER_TAX_CACHE_SCHEMA_VERSION).toBe(2);
  });

  it('isolates routes and effective accounts in the cache key', () => {
    const key = buildHandlerTaxResultCacheKey(baseKey);
    expect(buildHandlerTaxResultCacheKey({ ...baseKey, sellRouteHash: `0x${'7'.repeat(64)}` })).not.toBe(key);
    expect(buildHandlerTaxResultCacheKey({
      ...baseKey,
      effectiveAccount: '0x8888888888888888888888888888888888888888',
    })).not.toBe(key);
  });

  it('applies paired fresh, stale and hard-expiry windows', () => {
    const key = buildHandlerTaxResultCacheKey(baseKey);
    writeHandlerTaxResultCache({ chainId: 56, key, mode: 'paired-route', result, currentTime: 1_000 });
    expect(readHandlerTaxResultCache(56, key, 60_999)?.freshness).toBe('fresh');
    expect(readHandlerTaxResultCache(56, key, 61_000)?.freshness).toBe('stale');
    expect(readHandlerTaxResultCache(56, key, 301_000)).toBeUndefined();
  });

  it('uses shorter independent-route and negative-cache windows', () => {
    const independentKey = buildHandlerTaxResultCacheKey({
      ...baseKey,
      simulationMode: 'independent-route',
      buyRouteHash: undefined,
      sellRouteHash: undefined,
    });
    writeHandlerTaxResultCache({ chainId: 56, key: independentKey, mode: 'independent-route', result, currentTime: 0 });
    expect(readHandlerTaxResultCache(56, independentKey, 30_000)?.freshness).toBe('stale');
    expect(readHandlerTaxResultCache(56, independentKey, 120_000)).toBeUndefined();

    const failed = { ...result, status: 'failed' as const };
    writeHandlerTaxResultCache({ chainId: 56, key: independentKey, mode: 'independent-route', result: failed, currentTime: 0 });
    expect(readHandlerTaxResultCache(56, independentKey, 14_999)?.freshness).toBe('fresh');
    expect(readHandlerTaxResultCache(56, independentKey, 15_000)).toBeUndefined();
  });

  it('keeps at most 64 least-recently-used entries per chain', () => {
    const keys = Array.from({ length: HANDLER_TAX_RESULT_CACHE_MAX_ENTRIES_PER_CHAIN + 1 }, (_, index) => {
      const key = buildHandlerTaxResultCacheKey({ ...baseKey, routeContextHash: `route-${index}` });
      writeHandlerTaxResultCache({ chainId: 56, key, mode: 'paired-route', result, currentTime: 0 });
      return key;
    });
    expect(readHandlerTaxResultCache(56, keys[0], 1)).toBeUndefined();
    expect(readHandlerTaxResultCache(56, keys[keys.length - 1], 1)?.result.buyTaxBps).toBe(100);
  });
});

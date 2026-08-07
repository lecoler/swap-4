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
    expect(HANDLER_TAX_CACHE_SCHEMA_VERSION).toBe(5);
  });

  it('isolates routes and effective accounts in the cache key', () => {
    const key = buildHandlerTaxResultCacheKey(baseKey);
    expect(buildHandlerTaxResultCacheKey({ ...baseKey, sellRouteHash: `0x${'7'.repeat(64)}` })).not.toBe(key);
    expect(buildHandlerTaxResultCacheKey({
      ...baseKey,
      effectiveAccount: '0x8888888888888888888888888888888888888888',
    })).not.toBe(key);
  });

  it('classifies trusted, bootstrap, display-only and expiry windows', () => {
    const key = buildHandlerTaxResultCacheKey(baseKey);
    writeHandlerTaxResultCache({ keyInput: baseKey, key, result, currentTime: 1_000 });
    expect(readHandlerTaxResultCache(56, key, 3_600_999)?.readiness).toBe('trusted-exact');
    expect(readHandlerTaxResultCache(56, key, 3_601_000)?.readiness).toBe('bootstrap');
    expect(readHandlerTaxResultCache(56, key, 6 * 60 * 60_000 + 1_000)?.readiness).toBe('display-only');
    expect(readHandlerTaxResultCache(56, key, 30 * 24 * 60 * 60_000 + 1_000)).toBeUndefined();
  });

  it('requests background refresh only after the 30-second cooldown', () => {
    const key = buildHandlerTaxResultCacheKey(baseKey);
    writeHandlerTaxResultCache({ keyInput: baseKey, key, result, currentTime: 1_000 });
    expect(readHandlerTaxResultCache(56, key, 30_999)?.shouldRefresh).toBe(false);
    expect(readHandlerTaxResultCache(56, key, 31_000)?.shouldRefresh).toBe(true);
  });

  it('keeps partial directional measurements in the evidence cache windows', () => {
    const independentInput = {
      ...baseKey,
      simulationMode: 'independent-route' as const,
      buyRouteHash: undefined,
      sellRouteHash: undefined,
    };
    const independentKey = buildHandlerTaxResultCacheKey(independentInput);
    const partial = {
      ...result,
      status: 'failed' as const,
      sellTaxBps: null,
      failedStage: 2,
      statusBits: 5,
    };

    writeHandlerTaxResultCache({ keyInput: independentInput, key: independentKey, result: partial, currentTime: 1_000 });

    expect(readHandlerTaxResultCache(56, independentKey, 3_600_999)).toMatchObject({
      readiness: 'trusted-exact',
      result: partial,
    });
    expect(readHandlerTaxResultCache(56, independentKey, 3_601_000)?.readiness).toBe('bootstrap');
  });

  it('keeps failures without any measured stage in the short negative-cache window', () => {
    const independentInput = {
      ...baseKey,
      simulationMode: 'independent-route' as const,
      buyRouteHash: undefined,
      sellRouteHash: undefined,
    };
    const independentKey = buildHandlerTaxResultCacheKey(independentInput);

    const failed: HandlerTaxResult = {
      status: 'failed',
      buyTaxBps: null,
      sellTaxBps: null,
      transferTaxBps: null,
      failedStage: 1,
      statusBits: 0,
    };
    writeHandlerTaxResultCache({ keyInput: independentInput, key: independentKey, result: failed, currentTime: 0 });
    expect(readHandlerTaxResultCache(56, independentKey, 14_999)?.freshness).toBe('fresh');
    expect(readHandlerTaxResultCache(56, independentKey, 15_000)).toBeUndefined();
  });

  it('keeps at most 64 least-recently-used entries per chain', () => {
    const keys = Array.from({ length: HANDLER_TAX_RESULT_CACHE_MAX_ENTRIES_PER_CHAIN + 1 }, (_, index) => {
      const key = buildHandlerTaxResultCacheKey({ ...baseKey, routeContextHash: `route-${index}` });
      writeHandlerTaxResultCache({ keyInput: { ...baseKey, routeContextHash: `route-${index}` }, key, result, currentTime: 0 });
      return key;
    });
    expect(readHandlerTaxResultCache(56, keys[0], 1)).toBeUndefined();
    expect(readHandlerTaxResultCache(56, keys[keys.length - 1], 1)?.result.buyTaxBps).toBe(100);
  });
});

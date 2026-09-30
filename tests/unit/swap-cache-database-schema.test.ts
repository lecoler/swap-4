import { describe, expect, it } from 'vitest';
import {
  SWAP_CACHE_DATABASE_VERSION,
  SWAP_CACHE_DB_NAME,
  SWAP_CACHE_ROUTEFI_STORE,
  SWAP_CACHE_UNIFIED_RATES_STORE,
  SWAP_CACHE_UNIFIED_ROUTES_STORE,
  SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE,
  SWAP_CACHE_V2_CHILD_STORE,
  SWAP_CACHE_AGGREGATOR_ROUTES_STORE,
} from '../../src/ecosystems/evm/domains/quotes/cache/swap-cache-database';

describe('Swap Route cache 数据库 schema', () => {
  it('向前升级到 v4，保留既有 store 并隔离新聚合路线缓存', () => {
    expect(SWAP_CACHE_DB_NAME).toBe('w.swapCache.v2');
    expect(SWAP_CACHE_DATABASE_VERSION).toBe(4);
    expect([
      SWAP_CACHE_ROUTEFI_STORE,
      SWAP_CACHE_V2_CHILD_STORE,
      SWAP_CACHE_UNIFIED_ROUTES_STORE,
      SWAP_CACHE_UNIFIED_RATES_STORE,
      SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE,
      SWAP_CACHE_AGGREGATOR_ROUTES_STORE,
    ]).toEqual([
      'routefi',
      'v2-child',
      'unified-routes-v1',
      'unified-rates-v1',
      'unified-simulator-evidence-v1',
      'swap-aggregator-routes-v1',
    ]);
  });
});

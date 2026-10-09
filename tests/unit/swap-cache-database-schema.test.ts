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
  SWAP_CACHE_POOL_IDENTITIES_STORE,
} from '../../src/ecosystems/evm/domains/quotes/cache/swap-cache-database';

describe('Swap Route cache 数据库 schema', () => {
  it('向前升级到 v5，保留既有 store 并隔离池身份缓存', () => {
    expect(SWAP_CACHE_DB_NAME).toBe('w.swapCache.v2');
    expect(SWAP_CACHE_DATABASE_VERSION).toBe(5);
    expect([
      SWAP_CACHE_ROUTEFI_STORE,
      SWAP_CACHE_V2_CHILD_STORE,
      SWAP_CACHE_UNIFIED_ROUTES_STORE,
      SWAP_CACHE_UNIFIED_RATES_STORE,
      SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE,
      SWAP_CACHE_AGGREGATOR_ROUTES_STORE,
      SWAP_CACHE_POOL_IDENTITIES_STORE,
    ]).toEqual([
      'routefi',
      'v2-child',
      'unified-routes-v1',
      'unified-rates-v1',
      'unified-simulator-evidence-v1',
      'swap-aggregator-routes-v1',
      'swap-aggregator-pool-identities-v1',
    ]);
  });
});

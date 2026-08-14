import { describe, expect, it } from 'vitest';
import {
  SWAP_CACHE_BSC_INTERNAL_AGGREGATOR_STORE,
  SWAP_CACHE_DATABASE_VERSION,
  SWAP_CACHE_DB_NAME,
  SWAP_CACHE_ROUTEFI_STORE,
  SWAP_CACHE_V2_CHILD_STORE,
} from '../../src/ecosystems/evm/features/swap/quote/swap-cache-database';

describe('Swap Route cache 数据库 schema', () => {
  it('向前升级到 v2 并保留两个既有 store', () => {
    expect(SWAP_CACHE_DB_NAME).toBe('w.swapCache.v2');
    expect(SWAP_CACHE_DATABASE_VERSION).toBe(2);
    expect([
      SWAP_CACHE_ROUTEFI_STORE,
      SWAP_CACHE_V2_CHILD_STORE,
      SWAP_CACHE_BSC_INTERNAL_AGGREGATOR_STORE,
    ]).toEqual(['routefi', 'v2-child', 'bsc-internal-aggregator']);
  });
});

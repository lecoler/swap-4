import { describe, expect, it } from 'vitest';
import {
  isUnifiedCacheTimestampFresh,
  selectUnifiedCacheDeletionIds,
} from '../../src/ecosystems/evm/domains/quotes/cache/unified-cache-retention';

describe('Unified IndexedDB cache retention', () => {
  it('removes expired and malformed records', () => {
    const now = 10_000;
    expect(selectUnifiedCacheDeletionIds([
      { id: 'fresh', chainId: 56, timestamp: 9_000 },
      { id: 'expired', chainId: 56, timestamp: 7_999 },
      { id: 'invalid-chain', chainId: 0, timestamp: 9_000 },
      { id: 'invalid-time', chainId: 56, timestamp: Number.NaN },
    ], {
      maxRecordsPerChain: 10,
      maxAgeMs: 2_000,
    }, now)).toEqual(['expired', 'invalid-chain', 'invalid-time']);
  });

  it('applies the LRU limit independently for every chain', () => {
    expect(selectUnifiedCacheDeletionIds([
      { id: 'bsc-old', chainId: 56, timestamp: 100 },
      { id: 'bsc-middle', chainId: 56, timestamp: 200 },
      { id: 'bsc-new', chainId: 56, timestamp: 300 },
      { id: 'base-old', chainId: 8453, timestamp: 100 },
      { id: 'base-new', chainId: 8453, timestamp: 200 },
    ], {
      maxRecordsPerChain: 2,
      maxAgeMs: 1_000,
    }, 500)).toEqual(['bsc-old']);
  });

  it('treats the retention boundary and a future clock value as fresh', () => {
    expect(isUnifiedCacheTimestampFresh(8_000, 2_000, 10_000)).toBe(true);
    expect(isUnifiedCacheTimestampFresh(7_999, 2_000, 10_000)).toBe(false);
    expect(isUnifiedCacheTimestampFresh(11_000, 2_000, 10_000)).toBe(true);
  });
});

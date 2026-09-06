import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUnifiedEvidenceCache } from '../../src/ecosystems/evm/domains/unified/core/evidence-cache';

vi.mock('../../src/ecosystems/evm/domains/quotes/cache/swap-cache-database', () => ({
  getSwapCacheDatabase: async () => undefined,
  idbRequestResult: vi.fn(),
  idbTransactionDone: vi.fn(),
  scheduleUnifiedSwapCacheMaintenance: vi.fn(),
  SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE: 'evidence',
}));

afterEach(() => vi.restoreAllMocks());

describe('Unified evidence cache instances', () => {
  it('keeps memory usable when persistence is unavailable and isolates instances', async () => {
    const simulator = createUnifiedEvidenceCache();
    const transfer = createUnifiedEvidenceCache();
    await simulator.write({ id: '56:simulator:revision:route', chainId: 56, observedAt: Date.now(), evidence: { tax: 10 } });
    expect(await simulator.read('56:simulator:revision:route', 1000)).toEqual({ tax: 10 });
    expect(await transfer.read('56:simulator:revision:route', 1000)).toBeUndefined();
    expect(await simulator.read('8453:simulator:revision:route', 1000)).toBeUndefined();
    expect(await simulator.read('56:simulator:next-revision:route', 1000)).toBeUndefined();
  });

  it('expires evidence using the caller freshness limit', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(100_000);
    const cache = createUnifiedEvidenceCache();
    await cache.write({ id: 'record', chainId: 56, observedAt: 100_000, evidence: 0 });
    expect(await cache.read('record', 100)).toBe(0);
    clock.mockReturnValue(100_101);
    expect(await cache.read('record', 100)).toBeUndefined();
  });
});

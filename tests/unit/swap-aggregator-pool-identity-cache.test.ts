import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Address, Hex } from 'viem';
import { createPoolIdentityCache } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-identity-cache';
import { computeV2PoolAddress, computeV3PoolAddress } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { DiscoveryRequest, Pool } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { PoolRead } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-discovery';

// Exercise serialization and pair-indexed persistence independently of browser storage availability.
const disk = vi.hoisted(() => ({ rows: new Map<string, Record<string, unknown>>(), reads: vi.fn(), failed: false }));
vi.mock('../../src/ecosystems/evm/domains/quotes/cache/swap-cache-database', () => ({
  SWAP_CACHE_POOL_IDENTITIES_STORE: 'identities', idbRequestResult: async (value: unknown) => value, idbTransactionDone: async () => undefined,
  getSwapCacheDatabase: async () => {
    if (disk.failed) throw Error('storage blocked');
    return { transaction: () => ({ objectStore: () => ({
      put: (row: Record<string, unknown>) => disk.rows.set(String(row.id), structuredClone(row)),
      index: (name: string) => ({ getAll: (key: string) => { disk.reads(name, key);return [...disk.rows.values()].filter((r) => r.scopePair === key); } }),
    }) }) };
  },
}));
const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const hash = `0x${'11'.repeat(32)}` as Hex, hashes = { [a(10)]: hash, [a(11)]: hash };
const request: DiscoveryRequest = { tokenIn: a(1), tokenOut: a(2), maxHops: 4n, wrappedNative: a(9), intermediates: [],
  v2Sources: [{ factory: a(10) }], v3Sources: [{ factory: a(11), feeTiers: [500, 3000] }], v4Sources: [{ manager: a(12), stateView: a(13), templates: [] }] };
const pool = (protocol: number, fee = 0): Pool => ({ protocol, pool: protocol === 0 ? computeV2PoolAddress(a(10), a(1), a(2), hash)
  : protocol === 1 ? computeV3PoolAddress(a(11), a(1), a(2), fee, hash) : a(0),
  source: a(10 + protocol), reader: a(0), sourceIndex: 0n,
  key: { currency0: a(1), currency1: a(2), fee, tickSpacing: protocol === 2 ? 10 : 0, hooks: a(0) } });
const read = (p: Pool, state = 1): PoolRead => ({ pool: p, state, depth: 123n, readAt: Date.now(),
  snapshot: { state, depth: 123n, reserve0: 1n, reserve1: 2n, sqrtPriceX96: 99n, tick: 1, lpFee: 500, protocolFee: 0 } });
beforeEach(() => { disk.rows.clear();disk.reads.mockClear();disk.failed = false; });
describe('shared immutable pool identity inventory', () => {
  it('persists all known fee tiers/keys, excludes nonexistent/error rows and never persists pool state', async () => {
    const cache = createPoolIdentityCache();
    cache.remember(4663, request, hashes, [read(pool(0)), read(pool(1, 500)), read(pool(1, 3000), 2), read(pool(2, 500)),
      read(pool(2, 3000), 0), read(pool(2, 10000), 3)]);
    await cache.flush();cache.clearMemory();
    const restored = await cache.read(4663, request, hashes, [[a(2), a(1)]]);
    expect(restored).toHaveLength(4);expect(disk.reads).toHaveBeenCalledOnce();expect(disk.reads.mock.calls[0][0]).toBe('pair');
    for (const row of disk.rows.values()) {
      expect(Object.keys(row).sort()).toEqual(['chainId', 'id', 'lastUsedAt', 'pool', 'scopePair']);
      expect(Object.keys(row.pool as object).sort()).toEqual(['key', 'pool', 'protocol', 'reader', 'source', 'sourceIndex']);
    }
    expect(restored.find((p) => p.protocol === 2)?.reader).toBe(a(13));
    await cache.read(4663, request, hashes, [[a(1), a(2)]]);expect(disk.reads).toHaveBeenCalledOnce();
  });
  it('isolates chain/configuration, reloads using the pair index and rejects tampered pool identity', async () => {
    const cache = createPoolIdentityCache();cache.remember(4663, request, hashes, [read(pool(1, 500))]);await cache.flush();cache.clearMemory();
    expect(await cache.read(56, request, hashes, [[a(1), a(2)]])).toEqual([]);
    expect(await cache.read(4663, { ...request, v3Sources: [{ factory: a(11), feeTiers: [3000] }] }, hashes, [[a(1), a(2)]])).toEqual([]);
    const row = [...disk.rows.values()][0];(row.pool as Pool).pool = a(99);
    cache.clearMemory();expect(await cache.read(4663, request, hashes, [[a(1), a(2)]])).toEqual([]);
  });
  it('coalesces concurrent pair reads and accepts newly discovered pools after an empty lookup', async () => {
    const cache = createPoolIdentityCache();
    await Promise.all([cache.read(4663, request, hashes, [[a(1), a(2)]]), cache.read(4663, request, hashes, [[a(2), a(1)]])]);
    expect(disk.reads).toHaveBeenCalledOnce();
    cache.remember(4663, request, hashes, [read(pool(0))]);
    expect(await cache.read(4663, request, hashes, [[a(1), a(2)]])).toHaveLength(1);await cache.flush();
  });
  it('keeps memory usable when IndexedDB is blocked or fails', async () => {
    disk.failed = true;const cache = createPoolIdentityCache();
    expect(await cache.read(4663, request, hashes, [[a(1), a(2)]])).toEqual([]);
    cache.remember(4663, request, hashes, [read(pool(0))]);await cache.flush();
    expect(await cache.read(4663, request, hashes, [[a(1), a(2)]])).toHaveLength(1);
    disk.failed = false;
    cache.remember(4663, request, hashes, [read(pool(1, 500))]);await cache.flush();cache.clearMemory();
    expect((await cache.read(4663, request, hashes, [[a(1), a(2)]])).map((p) => p.pool)).toEqual([pool(1, 500).pool.toLowerCase()]);
  });
});

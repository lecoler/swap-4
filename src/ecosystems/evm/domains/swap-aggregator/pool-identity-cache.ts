import { keccak256, toHex, type Address, type Hex } from 'viem';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { getSwapCacheDatabase, idbRequestResult, idbTransactionDone, SWAP_CACHE_POOL_IDENTITIES_STORE as STORE } from '../quotes/cache/swap-cache-database';
import { candidatePoolKey, computeV2PoolAddress, computeV3PoolAddress, orderedTokens, isInfinity, computeInfinityPoolId } from './pool-address';
import type { DiscoveryRequest, Pool } from './types';
import type { PoolRead } from './candidate-discovery';

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_PER_CHAIN = 4096;
const address = (v: unknown): Address | undefined => typeof v === 'string' && /^0x[0-9a-f]{40}$/i.test(v) ? v.toLowerCase() as Address : undefined;
type Hashes = Readonly<Record<string, Hex>>;
interface RecordValue { id: string; scopePair: string; chainId: number; lastUsedAt: number; pool: Pool }

export function poolIdentityScope(chainId: number, request: DiscoveryRequest, hashes: Hashes): string {
  return keccak256(toHex(JSON.stringify([1, chainId, request.v2Sources, request.v3Sources,
    request.v4Sources.map((s) => [s.manager, s.stateView]), Object.entries(hashes).sort(), request.infinitySources], (_, v) => typeof v === 'bigint' ? v.toString() : v)));
}

/** Cache data is untrusted. Rebuild indices/readers from configuration and retain only immutable fields. */
function restore(value: unknown, request: DiscoveryRequest, hashes: Hashes): Pool | undefined {
  try {
    const p = value as Pool, source = address(p?.source), pool = address(p?.pool);
    const currency0 = address(p?.key?.currency0), currency1 = address(p?.key?.currency1), hooks = address(p?.key?.hooks);
    if (!source || !pool || !currency0 || !currency1 || !hooks || currency0 >= currency1) return;
    const { fee, tickSpacing } = p.key;
    if (!Number.isSafeInteger(fee) || fee < 0 || !Number.isSafeInteger(tickSpacing)) return;
    const key = { currency0, currency1, fee, tickSpacing, hooks };
    if (isInfinity(p.protocol)) {
      const i = request.infinitySources?.findIndex((s) => s.protocol === p.protocol && s.manager.toLowerCase() === source) ?? -1;
      const k = p.infinityKey;
      if (i < 0 || pool !== ZERO_ADDRESS || !k || k.poolManager.toLowerCase() !== source || k.currency0.toLowerCase() !== currency0 || k.currency1.toLowerCase() !== currency1 ||
        k.hooks.toLowerCase() !== hooks || k.fee !== fee || !/^0x[0-9a-f]{64}$/i.test(k.parameters) || Number(BigInt(k.parameters) >> 16n & 0xffffffn) !== tickSpacing) return;
      computeInfinityPoolId(k);
      return { protocol: p.protocol, source, pool, reader: source, sourceIndex: BigInt(i), key, infinityKey: k };
    }
    if (p.protocol === 2) {
      const i = request.v4Sources.findIndex((s) => s.manager.toLowerCase() === source);
      if (i < 0 || pool !== ZERO_ADDRESS || tickSpacing <= 0 || tickSpacing > 32767 || fee > 1_000_000 && fee !== 0x800000) return;
      return { protocol: 2, source, pool, reader: request.v4Sources[i].stateView, sourceIndex: BigInt(i), key };
    }
    if (currency0 === ZERO_ADDRESS || hooks !== ZERO_ADDRESS || tickSpacing !== 0 || !hashes[source]) return;
    const sources = p.protocol === 0 ? request.v2Sources : p.protocol === 1 ? request.v3Sources : [];
    const i = sources.findIndex((s) => s.factory.toLowerCase() === source);
    if (i < 0 || (p.protocol === 0 ? fee !== 0 : !request.v3Sources[i].feeTiers.includes(fee))) return;
    const computed = p.protocol === 0 ? computeV2PoolAddress(source, currency0, currency1, hashes[source])
      : computeV3PoolAddress(source, currency0, currency1, fee, hashes[source], request.v3Sources[i].poolDeployer);
    if (computed.toLowerCase() !== pool) return;
    return { protocol: p.protocol, source, pool, reader: ZERO_ADDRESS, sourceIndex: BigInt(i), key };
  } catch { return; }
}

/** Positive pool inventory only. Every quote still obtains current state through the normal depth reader. */
export function createPoolIdentityCache() {
  const memory = new Map<string, RecordValue[]>();
  const pending = new Map<string, Promise<readonly Pool[]>>();
  const writes = new Map<string, RecordValue>();
  const maintained = new Map<number, number>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let flushing: Promise<void> = Promise.resolve();
  const trim = () => { while (memory.size > 512 || [...memory.values()].reduce((n, rows) => n + rows.length, 0) > MAX_PER_CHAIN) memory.delete(memory.keys().next().value!); };
  const saveMemory = (key: string, rows: RecordValue[]) => { memory.delete(key);memory.set(key, rows);trim(); };
  const maintain = (db: IDBDatabase, chainId: number) => {
    const now = Date.now();if (now - (maintained.get(chainId) ?? 0) < 60_000) return;
    maintained.set(chainId, now);
    // Runs after a batched write, never as a full-store scan on the quote path.
    try {
      const tx = db.transaction(STORE, 'readwrite'), store = tx.objectStore(STORE);
      const cursor = store.index('recency').openCursor(IDBKeyRange.bound([chainId, 0], [chainId, Number.MAX_SAFE_INTEGER]), 'prev');
      let retained = 0;
      cursor.onsuccess = () => {
        const row = cursor.result;if (!row) return;
        const record = row.value as RecordValue;
        if (++retained > MAX_PER_CHAIN || now - record.lastUsedAt >= RETENTION_MS || record.lastUsedAt > now) row.delete();
        row.continue();
      };
      void idbTransactionDone(tx).catch(() => undefined);
    } catch { /* Optional storage must not affect quoting. */ }
  };
  const flush = () => {
    if (timer !== undefined) { clearTimeout(timer);timer = undefined; }
    if (!writes.size) return flushing;
    const rows = [...writes.values()];writes.clear();
    flushing = flushing.then(async () => {
      try {
        const db = await getSwapCacheDatabase();if (!db) return;
        const tx = db.transaction(STORE, 'readwrite'), done = idbTransactionDone(tx);
        rows.forEach((row) => tx.objectStore(STORE).put(row));
        await done;new Set(rows.map((r) => r.chainId)).forEach((chain) => maintain(db, chain));
      } catch { /* Memory cache remains usable when IndexedDB is unavailable. */ }
    });
    return flushing;
  };
  return {
    async read(chainId: number, request: DiscoveryRequest, hashes: Hashes, pairs: readonly (readonly [Address, Address])[]): Promise<Pool[]> {
      const scope = poolIdentityScope(chainId, request, hashes), now = Date.now();
      const keys = [...new Set(pairs.map(([a, b]) => `${scope}:${orderedTokens(a, b).join(':')}`))];
      const reading = Promise.all(keys.map((key) => {
        const rows = memory.get(key);
        if (rows) { saveMemory(key, rows);return rows.filter((r) => now >= r.lastUsedAt && now - r.lastUsedAt < RETENTION_MS).map((r) => r.pool); }
        let reading = pending.get(key);
        if (!reading) {
          reading = (async () => {
            try {
              const db = await getSwapCacheDatabase();if (!db) return [];
              const tx = db.transaction(STORE, 'readonly');
              const values = await idbRequestResult(tx.objectStore(STORE).index('pair').getAll(key)) as RecordValue[];
              const valid: RecordValue[] = [];
              for (const row of values) {
                if (row.chainId !== chainId || row.scopePair !== key || !Number.isFinite(row.lastUsedAt)
                  || now < row.lastUsedAt || now - row.lastUsedAt >= RETENTION_MS) continue;
                const pool = restore(row.pool, request, hashes);
                if (pool && `${scope}:${orderedTokens(pool.key.currency0, pool.key.currency1).join(':')}` === key
                  && row.id === `${scope}:${pool.protocol}:${pool.source}:${candidatePoolKey(pool)}`) valid.push({ ...row, pool });
              }
              const merged = [...new Map([...valid, ...(memory.get(key) ?? [])].map((r) => [r.id, r])).values()];
              saveMemory(key, merged);return merged.map((r) => r.pool);
            } catch { return []; }
          })().finally(() => pending.delete(key));
          pending.set(key, reading);
        }
        return reading;
      }));
      // Optional disk access must not hold up a cold quote on a slow/blocked device.
      let deadline: ReturnType<typeof setTimeout> | undefined;
      const lists = await Promise.race([reading, new Promise<Pool[][]>((resolve) => { deadline = setTimeout(() => resolve([]), 25); })]);
      if (deadline !== undefined) clearTimeout(deadline);
      return lists.flat();
    },
    remember(chainId: number, request: DiscoveryRequest, hashes: Hashes, reads: Iterable<PoolRead>) {
      const scope = poolIdentityScope(chainId, request, hashes), now = Date.now();
      for (const read of reads) {
        if (read.state !== 1 && read.state !== 2) continue;
        const pool = restore(read.pool, request, hashes);if (!pool) continue;
        const scopePair = `${scope}:${orderedTokens(pool.key.currency0, pool.key.currency1).join(':')}`;
        const row: RecordValue = { id: `${scope}:${pool.protocol}:${pool.source}:${candidatePoolKey(pool)}`, scopePair, chainId, lastUsedAt: now, pool };
        saveMemory(scopePair, [...new Map([...(memory.get(scopePair) ?? []), row].map((r) => [r.id, r])).values()]);
        writes.set(row.id, row);
      }
      if (writes.size && timer === undefined) timer = setTimeout(() => { void flush(); }, 250);
    },
    flush,
    clearMemory() { memory.clear(); },
  };
}
export const poolIdentityCache = createPoolIdentityCache();

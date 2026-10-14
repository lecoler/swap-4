import { describe, expect, it, vi } from 'vitest';
import { decodeFunctionData, encodeFunctionResult, type Address } from 'viem';
import { getAggregatorProfile } from '../../src/ecosystems/evm/domains/swap-aggregator/config/profiles';
import { indexPoolCatalog, loadPoolCatalog, poolCatalogScope, type PoolCatalogFile } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-catalog';
import { candidatePoolKey } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { discoverCandidatePools } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-discovery';
import { createDiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { AggregatorClient, type AggregatorRpc } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { getAggregatorCoreDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/deployments';
import { CANDIDATES_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/CandidatePools';
import type { Pool } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import pgp from '../../src/ecosystems/evm/domains/swap-aggregator/pool-catalogs/pgp.json';

const profile = getAggregatorProfile(860621), file = pgp as PoolCatalogFile;
const pool = { ...file.pools[0], sourceIndex: 0n } as Pool;
const address = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
describe('verified per-chain pool catalog', () => {
  it('only replaces probes for recorded pairs and invalidates on source/hash/revision changes', () => {
    const catalog = indexPoolCatalog(file, profile)!;
    const missing = { ...pool, pool: address(42) };
    const unknownPair = { ...missing, key: { ...pool.key, currency1: address(99) } };
    expect(catalog.filter([pool, missing, unknownPair])).toEqual([pool, unknownPair]);
    expect(catalog.pair(pool.key.currency1, pool.key.currency0)).toContainEqual(pool);
    expect(indexPoolCatalog(file, { ...profile, chainId: 1 })).toBeUndefined();
    expect(indexPoolCatalog(file, { ...profile, catalogRevision: 'new' })).toBeUndefined();
    expect(indexPoolCatalog(file, profile, { ...profile.sources, v2Sources: [{ factory: address(200) }] })).toBeUndefined();
    expect(poolCatalogScope(profile)).toBe(file.scope);
  });

  it('keeps newly advertised pools and fixed legs outside the configured-probe filter', async () => {
    const advertised = { ...pool, pool: address(41) };
    const request = createDiscoveryRequest(860621, pool.key.currency0, pool.key.currency1, { intermediates: [], maxHops: 1n });
    const first = { enabled: true, internalMarket: false, tokenIn: request.tokenIn, tokenOut: request.tokenOut,
      pool: advertised, adapter: address(5), data: '0x' as const };
    const catalog = indexPoolCatalog(file, profile)!;
    const read = vi.fn(async (_protocol: number, _source: Address, ids: readonly string[]) => [ids.map(() => 100n), ids.map(() => 1)] as const);
    const result = await discoverCandidatePools({ ...request, v2Sources: [] }, read,
      { poolCatalog: catalog, knownAddressPools: [advertised], first });
    expect(result.pools.map(candidatePoolKey)).toContain(advertised.pool);
    expect(result.hasRoute).toBe(true);
  });

  it('uses fresh PGP reserves on every call and does not look up known factory pairs again', async () => {
    let reserve = 1000n;
    const call = vi.fn(async ({ data }) => {
      const decoded = decodeFunctionData({ abi: CANDIDATES_ABI, data });
      expect(decoded.functionName).toBe('readSnapshotPage');
      if (decoded.functionName !== 'readSnapshotPage') throw Error('unexpected method');
      const [jobs] = decoded.args;
      const values = jobs.flatMap((job) => job.ids.map(() => ({ depth: reserve, state: 1, data: reserve | reserve << 112n })));
      return { data: encodeFunctionResult({ abi: CANDIDATES_ABI, functionName: 'readSnapshotPage', result: {
        values, nextJob: BigInt(jobs.length), nextIndex: 0n, done: true } }) };
    });
    const client = new AggregatorClient(getAggregatorCoreDeployment(860621)!, { call } as unknown as AggregatorRpc);
    const request = createDiscoveryRequest(860621, pool.key.currency0, pool.key.currency1);
    const before = await client.discover(request);reserve = 2000n;
    const after = await client.discover(request);
    expect(call).toHaveBeenCalledTimes(2);
    expect(before.snapshots?.[0].reserve0).toBe(1000n);
    expect(after.snapshots?.[0].reserve0).toBe(2000n);
    expect(before.pools.map(candidatePoolKey)).toEqual(after.pools.map(candidatePoolKey));
  });

  it('loads the selected chain only and retains all positive pool identities without mutable fields', async () => {
    const catalog = await loadPoolCatalog(profile);
    expect(catalog?.pair(pool.key.currency0, pool.key.currency1)?.length).toBeGreaterThan(0);
    expect(new Set(file.pools.map((p) => candidatePoolKey({ ...p, sourceIndex: 0n }))).size).toBe(file.pools.length);
    expect(file.pools.every((p) => !('depth' in p) && !('reserve0' in p) && !('price' in p))).toBe(true);
  });
});

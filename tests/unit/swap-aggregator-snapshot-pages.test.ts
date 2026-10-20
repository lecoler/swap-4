import { describe, expect, it, vi } from 'vitest';
import { decodeFunctionData, encodeFunctionResult, parseAbi, type Address, type Hex } from 'viem';
import { AggregatorClient, type AggregatorRpc } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { CANDIDATES_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/CandidatePools';
import type { AggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { MULTICALL3_READ_ABI } from '../../src/ecosystems/evm/domains/rpc/read-multicall';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const POOL_SNAPSHOT_PAGE_ABI = CANDIDATES_ABI.filter((entry) => entry.type === 'function' && entry.name === 'readSnapshotPage');
const POOL_IDENTITY_PAGE_ABI = CANDIDATES_ABI.filter((entry) => entry.type === 'function' && entry.name === 'readPoolPage');
const deployment: AggregatorDeployment = { chainId: 4663, revision: 'pages', snapshotPages: true, contracts: {
  SwapExecutor: a(1), CandidatePools: a(2), PathQuoter: a(3), FixedRouteQuoter: a(4),
  UniswapV2Adapter: a(5), UniswapV3Adapter: a(6), UniswapV4Adapter: a(7),
} };
const snapshot = (state = 1) => ({ depth: 100n, state, data: 1n << 96n });
describe('candidate gas cursors', () => {
  it('shares one RPC between Infinity identities and ordinary cursors and resumes both without losing rows', async () => {
    const infinityAbi = parseAbi([
      'struct Key { address currency0; address currency1; address hooks; address poolManager; uint24 fee; bytes32 parameters; }',
      'struct Snapshot { uint256 depth; uint8 state; uint256 data; }',
      'struct Query { uint8 protocol; address manager; bytes32 id; }',
      'struct Identity { bool valid; Key key; Snapshot snapshot; }',
      'function readInfinityPage(Query[] queries,uint256 cursor) view returns ((Identity[] values,uint256 next) page)',
    ]);
    const key = { currency0: a(1), currency1: a(2), hooks: a(0), poolManager: a(40), fee: 500, parameters: `0x${'0'.repeat(64)}` as Hex };
    const infinityQueries = [4, 5].map((protocol, i) => ({ protocol: protocol as 4 | 5, manager: a(40), id: `0x${String(i + 1).padStart(64, '0')}` as Hex }));
    const queries = [100, 101].map((n) => ({ protocol: 0 as const, source: a(0), reader: a(0), id: a(n) }));
    const call = vi.fn(async ({ data, gas }: { data: Hex; gas: bigint }) => {
      expect(gas).toBe(30000000n);
      const [calls] = decodeFunctionData({ abi: MULTICALL3_READ_ABI, data }).args;
      expect(calls).toHaveLength(2);
      const first = call.mock.calls.length === 1;
      const [, cursor] = decodeFunctionData({ abi: infinityAbi, data: calls[0].callData }).args;
      const [, , identity] = decodeFunctionData({ abi: POOL_IDENTITY_PAGE_ABI, data: calls[1].callData }).args;
      expect([cursor, identity]).toEqual(first ? [0n, 0n] : [1n, 1n]);
      return { data: encodeFunctionResult({ abi: MULTICALL3_READ_ABI, functionName: 'aggregate3', result: [
        { success: true, returnData: encodeFunctionResult({ abi: infinityAbi, functionName: 'readInfinityPage', result: {
          values: [{ valid: true, key, snapshot: snapshot() }], next: first ? 1n : 2n,
        } }) },
        { success: true, returnData: encodeFunctionResult({ abi: POOL_IDENTITY_PAGE_ABI, functionName: 'readPoolPage', result: {
          identities: [{ valid: true, source: a(10), key: { currency0: a(1), currency1: a(2), hooks: a(0), fee: 0, tickSpacing: 0 }, snapshot: snapshot() }],
          nextIdentity: first ? 1n : 2n, snapshots: { values: first ? [] : [snapshot()], nextJob: first ? 0n : 1n, nextIndex: 0n, done: !first },
        } }) },
      ] }) };
    });
    const client = new AggregatorClient({ ...deployment, infinitySnapshots: true }, { call } as unknown as AggregatorRpc);
    const result = await client.readPoolsWithIdentity(queries, [{ protocol: 0, source: a(0), ids: [a(200)] }], () => true, infinityQueries);
    expect(call).toHaveBeenCalledTimes(2);expect(result.infinity).toHaveLength(2);
    expect(result.identities).toHaveLength(2);expect(result.depths[0][0]).toEqual([100n]);
  });
  it('continues identity and snapshot cursors in order and restores subdivided jobs', async () => {
    const queries = [{ protocol: 0 as const, source: a(0), reader: a(0), id: a(100) }, { protocol: 1 as const, source: a(0), reader: a(0), id: a(101) }];
    const jobs = [{ protocol: 0 as const, source: a(0), ids: Array.from({ length: 135 }, (_, i) => a(200 + i)) }];
    const row = { valid: true, source: a(10), key: { currency0: a(1), currency1: a(2), fee: 500, tickSpacing: 0, hooks: a(0) }, snapshot: snapshot() };
    const call = vi.fn(async ({ data }: { data: Hex }) => {
      const [input, ids, identity, job, index] = decodeFunctionData({ abi: POOL_IDENTITY_PAGE_ABI, data }).args;
      expect(ids[0].id).toHaveLength(66);expect(input.map((j) => j.ids.length)).toEqual([125, 10]);
      const first = call.mock.calls.length === 1;
      expect([identity, job, index]).toEqual(first ? [0n, 0n, 0n] : [1n, 0n, 0n]);
      return { data: encodeFunctionResult({ abi: POOL_IDENTITY_PAGE_ABI, functionName: 'readPoolPage', result: {
        identities: [row], nextIdentity: first ? 1n : 2n, snapshots: { values: first ? [] : Array.from({ length: 135 }, () => snapshot()),
          nextJob: first ? 0n : 2n, nextIndex: 0n, done: !first },
      } }) };
    });
    const result = await new AggregatorClient(deployment, { call } as unknown as AggregatorRpc).readPoolsWithIdentity(queries, jobs);
    expect(call).toHaveBeenCalledTimes(2);expect(result.identities).toHaveLength(2);expect(result.depths[0][0]).toHaveLength(135);
  });
  it('sends the whole work list and resumes exactly at a cross-protocol boundary', async () => {
    const jobs = [{ protocol: 0 as const, source: a(0), ids: Array.from({ length: 600 }, (_, i) => a(i + 100)) },
      { protocol: 1 as const, source: a(0), ids: [] },
      { protocol: 2 as const, source: a(10), ids: [`0x${'12'.repeat(32)}` as Hex] }];
    const call = vi.fn(async ({ data }: { data: Hex }) => {
      const decoded = decodeFunctionData({ abi: POOL_SNAPSHOT_PAGE_ABI, data });
      const [input, job, index] = decoded.args;
      expect(input.map((j) => j.ids.length)).toEqual([125, 125, 125, 125, 100, 1]);
      expect(input[0].ids[0]).toHaveLength(66);
      expect([job, index]).toEqual(call.mock.calls.length === 1 ? [0n, 0n] : [5n, 0n]);
      return { data: encodeFunctionResult({ abi: POOL_SNAPSHOT_PAGE_ABI, functionName: 'readSnapshotPage', result:
        call.mock.calls.length === 1 ? { values: Array.from({ length: 600 }, () => snapshot()), nextJob: 5n, nextIndex: 0n, done: false }
          : { values: [snapshot(3)], nextJob: 6n, nextIndex: 0n, done: true } }) };
    });
    const result = await new AggregatorClient(deployment, { call } as unknown as AggregatorRpc).readDepthsTogether(jobs);
    expect(call).toHaveBeenCalledTimes(2);
    expect(result.map((r) => r[0].length)).toEqual([600, 0, 1]);
    expect(result[2][1]).toEqual([3]);
  });
  it.each(['wrong-cursor', 'stalled', 'early-depth'] as const)('rejects a combined %s response without continuing', async (kind) => {
    const query = { protocol: 0 as const, source: a(0), reader: a(0), id: a(100) };
    const call = vi.fn(async () => ({ data: encodeFunctionResult({ abi: POOL_IDENTITY_PAGE_ABI, functionName: 'readPoolPage', result: {
      identities: [], nextIdentity: kind === 'wrong-cursor' ? 1n : 0n,
      snapshots: { values: kind === 'early-depth' ? [snapshot()] : [], nextJob: 0n, nextIndex: 0n, done: false },
    } }) }));
    const client = new AggregatorClient(deployment, { call } as unknown as AggregatorRpc);
    await expect(client.readPoolsWithIdentity([query], [{ protocol: 0, source: a(0), ids: [a(200)] }])).rejects.toThrow(
      kind === 'stalled' ? 'BUDGET_EXHAUSTED' : kind === 'wrong-cursor' ? 'INVALID_DEPTH_CURSOR' : 'INVALID_DEPTH_RESULT');
    expect(call).toHaveBeenCalledOnce();
  });
  it('discards a combined page after cancellation without sending the continuation', async () => {
    let active = true;
    const queries = [100, 101].map((n) => ({ protocol: 0 as const, source: a(0), reader: a(0), id: a(n) }));
    const call = vi.fn(async () => {
      active = false;
      return { data: encodeFunctionResult({ abi: POOL_IDENTITY_PAGE_ABI, functionName: 'readPoolPage', result: {
        identities: [{ valid: true, source: a(10), key: { currency0: a(1), currency1: a(2), fee: 0, tickSpacing: 0, hooks: a(0) }, snapshot: snapshot() }],
        nextIdentity: 1n, snapshots: { values: [], nextJob: 0n, nextIndex: 0n, done: false },
      } }) };
    });
    await expect(new AggregatorClient(deployment, { call } as unknown as AggregatorRpc).readPoolsWithIdentity(queries, [], () => active))
      .rejects.toMatchObject({ name: 'AbortError' });
    expect(call).toHaveBeenCalledOnce();
  });
  it('packs a large V2/V3 batch into one RPC and restores results to their original protocol groups', async () => {
    const jobs = [{ protocol: 0 as const, source: a(10), ids: Array.from({ length: 135 }, (_, i) => a(i + 100)) },
      { protocol: 1 as const, source: a(11), ids: Array.from({ length: 675 }, (_, i) => a(i + 1000)) }];
    const call = vi.fn(async ({ data }: { data: Hex }) => {
      const [input] = decodeFunctionData({ abi: POOL_SNAPSHOT_PAGE_ABI, data }).args;
      expect(input.flatMap((j) => j.ids)).toEqual(jobs.flatMap((j) => j.ids.map((id) => `0x${id.slice(2).padStart(64, '0')}`)));
      return { data: encodeFunctionResult({ abi: POOL_SNAPSHOT_PAGE_ABI, functionName: 'readSnapshotPage', result: {
        values: input.flatMap((j) => j.ids.map(() => ({ ...snapshot(), depth: j.protocol === 0 ? 100n : 200n }))),
        nextJob: BigInt(input.length), nextIndex: 0n, done: true,
      } }) };
    });
    const result = await new AggregatorClient(deployment, { call } as unknown as AggregatorRpc).readDepthsTogether(jobs);
    expect(call).toHaveBeenCalledOnce();expect(result.map((r) => r[0].length)).toEqual([135, 675]);
    expect(result[0][0].every((d) => d === 100n)).toBe(true);expect(result[1][0].every((d) => d === 200n)).toBe(true);
  });
  it('continues within a subdivided group without duplicating or skipping results', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => a(i + 100));
    const call = vi.fn(async ({ data }: { data: Hex }) => {
      const [input, job, index] = decodeFunctionData({ abi: POOL_SNAPSHOT_PAGE_ABI, data }).args;
      const first = call.mock.calls.length === 1;
      expect([job, index]).toEqual(first ? [0n, 0n] : [1n, 5n]);
      return { data: encodeFunctionResult({ abi: POOL_SNAPSHOT_PAGE_ABI, functionName: 'readSnapshotPage', result: {
        values: Array.from({ length: first ? 130 : 20 }, () => snapshot()), nextJob: first ? 1n : BigInt(input.length), nextIndex: first ? 5n : 0n, done: !first,
      } }) };
    });
    const [depths] = await new AggregatorClient(deployment, { call } as unknown as AggregatorRpc).readDepthBatch(0, a(10), ids);
    expect(depths).toHaveLength(150);expect(call).toHaveBeenCalledTimes(2);
  });
  it.each(['wrong-cursor', 'stalled'] as const)('rejects %s without looping or pretending discovery is complete', async (kind) => {
    const call = vi.fn(async () => ({ data: encodeFunctionResult({ abi: POOL_SNAPSHOT_PAGE_ABI, functionName: 'readSnapshotPage', result: {
      values: kind === 'stalled' ? [] : [snapshot()], nextJob: 0n, nextIndex: 0n, done: false,
    } }) }));
    const client = new AggregatorClient(deployment, { call } as unknown as AggregatorRpc);
    await expect(client.readDepthBatch(0, a(0), [a(100)])).rejects.toThrow(kind === 'stalled' ? 'BUDGET_EXHAUSTED' : 'INVALID_DEPTH_CURSOR');
    expect(call).toHaveBeenCalledOnce();
  });
});

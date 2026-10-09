import { describe, expect, it, vi } from 'vitest';
import { decodeFunctionData, encodeFunctionResult, type Address, type Hex } from 'viem';
import { AggregatorClient, type AggregatorRpc } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { POOL_SNAPSHOT_PAGE_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/PoolSnapshotPage';
import type { AggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/types';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const deployment: AggregatorDeployment = { chainId: 4663, revision: 'pages', snapshotPages: true, contracts: {
  SwapExecutor: a(1), CandidatePools: a(2), PathQuoter: a(3), FixedRouteQuoter: a(4),
  UniswapV2Adapter: a(5), UniswapV3Adapter: a(6), UniswapV4Adapter: a(7),
} };
const snapshot = (state = 1) => ({ depth: 100n, state, data: 1n << 96n });
describe('candidate gas cursors', () => {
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

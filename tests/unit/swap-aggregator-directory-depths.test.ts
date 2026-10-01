import { describe, expect, it, vi } from 'vitest';
import type { Address } from 'viem';
import type { AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import type { DepthBatchReader, PoolRead } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-discovery';
import type { Pool } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { readDirectoryDepths } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/directory-depths';

const addr = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const pool = (n: number, source = addr(90)): Pool => ({ protocol: 2, source, reader: addr(91), pool: addr(0), sourceIndex: 0n,
  key: { currency0: addr(1), currency1: addr(n + 2), fee: 3000, tickSpacing: 60, hooks: addr(0) } });
function fixture() {
  const read = vi.fn<DepthBatchReader>(async (_p, _s, ids) => [ids.map(() => 100n), ids.map(() => 1)]);
  return { read, client: { readDepthBatch: read } as unknown as AggregatorClient, reads: new Map<string, PoolRead>() };
}
describe('directory V4 prefilter batches', () => {
  it('reads batches sequentially until all pools are processed', async () => {
    const f = fixture();let running = 0, maximum = 0;
    f.read.mockImplementation(async (_p, _s, ids) => {
      running++;maximum = Math.max(maximum, running);await Promise.resolve();running--;
      return [ids.map(() => 100n), ids.map(() => 1)];
    });
    await readDirectoryDepths(Array.from({ length: 3100 }, (_, i) => pool(i)), f.client, f.reads, () => {});
    expect(maximum).toBe(1);
    expect(f.read.mock.calls.map(([, , ids]) => ids.length)).toEqual([1000, 1000, 1000, 100]);
    expect(f.reads.size).toBe(3100);
  });
  it('bounds calls to 1000, deduplicates exact identities, isolates managers, and reuses the request map', async () => {
    const f = fixture(), pools = Array.from({ length: 1001 }, (_, i) => pool(i));
    pools.push(pools[0], pool(0, addr(92)));
    await readDirectoryDepths(pools, f.client, f.reads, () => {});
    expect(f.read.mock.calls.map(([, , ids]) => ids.length)).toEqual([1000, 1, 1]);
    expect(f.read.mock.calls.map(([p, s]) => [p, s])).toEqual([[2, addr(90)], [2, addr(90)], [2, addr(92)]]);
    expect(f.reads.size).toBe(1002);
    await readDirectoryDepths(pools, f.client, f.reads, () => {});
    expect(f.read).toHaveBeenCalledTimes(3);
  });
  it('rejects malformed state results and stops launching later batches after failure', async () => {
    const f = fixture(); f.read.mockResolvedValue([[], []]);
    await expect(readDirectoryDepths([pool(1)], f.client, f.reads, () => {})).rejects.toThrow('INVALID_DEPTH_RESULT');
    expect(f.reads.size).toBe(0);
    f.read.mockClear(); f.read.mockRejectedValue(Error('RPC unavailable'));
    await expect(readDirectoryDepths(Array.from({ length: 3000 }, (_, i) => pool(i)), f.client, f.reads, () => {})).rejects.toThrow('RPC unavailable');
    expect(f.read).toHaveBeenCalledTimes(1);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeFunctionData, encodeFunctionResult, parseAbi, type Address, type Hex } from 'viem';
import { createV4PoolIdentityReader } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/v4-pool-identity';
import { computeV4PoolId } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { MULTICALL3_READ_ABI } from '../../src/ecosystems/evm/domains/rpc/read-multicall';
import type { AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import type { DiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { SourcePool } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const abi = parseAbi(['function poolKeys(bytes25) view returns (address,address,uint24,int24,address)']);
const key = { currency0: a(1), currency1: a(2), fee: 8388608, tickSpacing: 1, hooks: a(42) };
const hint: SourcePool = { id: computeV4PoolId(key), protocol: 2, manager: a(10), token0: a(1), token1: a(2),
  queriedTokens: [a(2)], sources: ['geckoterminal'], observations: [] };
const request: DiscoveryRequest = { tokenIn: a(1), tokenOut: a(2), wrappedNative: a(9), maxHops: 4n, intermediates: [],
  v2Sources: [], v3Sources: [], v4Sources: [{ manager: a(10), stateView: a(11), templates: [] }] };
const encoded = (k = key) => encodeFunctionResult({ abi, functionName: 'poolKeys', result: [k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks] });
function fixture() {
  const call = vi.fn(async () => ({ data: encodeFunctionResult({ abi: MULTICALL3_READ_ABI, functionName: 'aggregate3',
    result: [{ success: true, returnData: encoded() }] }) }));
  const client = { deployment: { chainId: 4663 }, rpc: { call } } as unknown as AggregatorClient;
  return { call, client, read: createV4PoolIdentityReader({ [a(10)]: a(20) }) };
}
afterEach(() => vi.useRealTimers());
describe('V4 advertised pool identity recovery', () => {
  it('does not block light; full reads the configured PositionManager and caches only the verified key', async () => {
    const f = fixture();
    expect(await f.read(request, f.client, [hint], () => true, false)).toEqual([hint]);expect(f.call).not.toHaveBeenCalled();
    const full = await f.read(request, f.client, [hint], () => true, true);
    expect(full[0]).toMatchObject({ key, fee: key.fee });
    const input = (f.call.mock.calls[0] as unknown as [{ data: Hex }])[0];
    const calls = decodeFunctionData({ abi: MULTICALL3_READ_ABI, data: input.data }).args[0];
    expect(calls).toHaveLength(1);expect(calls[0].target.toLowerCase()).toBe(a(20));
    expect(decodeFunctionData({ abi, data: calls[0].callData }).args[0]).toBe(hint.id.slice(0, 52));
    expect(await f.read(request, f.client, [hint], () => true, false)).toEqual(full);expect(f.call).toHaveBeenCalledOnce();
    await f.read(request, { ...f.client, deployment: { ...f.client.deployment, chainId: 56 } } as AggregatorClient, [hint], () => true, true);
    expect(f.call).toHaveBeenCalledTimes(2);
  });
  it.each(['hash', 'tokens', 'unset', 'malformed', 'revert'] as const)('rejects %s identities and cools down missing entries', async (kind) => {
    vi.useFakeTimers();vi.setSystemTime(1000);
    const f = fixture();
    const input = kind === 'hash' ? { ...hint, id: `${hint.id.slice(0, 64)}ff` as Hex }
      : kind === 'tokens' ? { ...hint, token1: a(3) } : hint;
    f.call.mockResolvedValue({ data: encodeFunctionResult({ abi: MULTICALL3_READ_ABI, functionName: 'aggregate3', result: [{
      success: kind !== 'revert', returnData: kind === 'malformed' ? '0x12' : kind === 'unset' ? encoded({ ...key, tickSpacing: 0 }) : encoded(),
    }] }) });
    expect((await f.read(request, f.client, [input], () => true, true))[0].key).toBeUndefined();
    await f.read(request, f.client, [input], () => true, true);expect(f.call).toHaveBeenCalledOnce();
    vi.setSystemTime(31000);await f.read(request, f.client, [input], () => true, true);expect(f.call).toHaveBeenCalledTimes(2);
  });
  it('skips complete/unsupported identities and keeps them on an RPC failure', async () => {
    const f = fixture(), complete = { ...hint, key }, foreign = { ...hint, manager: a(99) };
    expect(await f.read(request, f.client, [complete, foreign], () => true, true)).toEqual([complete, foreign]);
    expect(f.call).not.toHaveBeenCalled();f.call.mockRejectedValue(new Error('offline'));
    expect(await f.read(request, f.client, [complete, hint], () => true, true)).toEqual([complete, hint]);
    expect(f.call).toHaveBeenCalledOnce();
  });
  it('discards a late response after the selection changes', async () => {
    const f = fixture();let current = true;
    f.call.mockImplementation(async () => {
 current = false;return { data: encodeFunctionResult({ abi: MULTICALL3_READ_ABI, functionName: 'aggregate3',
      result: [{ success: true, returnData: encoded() }] }) };
});
    expect(await f.read(request, f.client, [hint], () => current, true)).toEqual([]);
    expect((await f.read(request, f.client, [hint], () => true, false))[0].key).toBeUndefined();
  });
});

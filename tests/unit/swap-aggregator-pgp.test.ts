import { describe, expect, it, vi } from 'vitest';
import { decodeFunctionData, encodeFunctionResult, type Address } from 'viem';
import { AggregatorClient, type AggregatorRpc } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { FACTORY_V2_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/factory-v2-discovery';
import { PGP_AGGREGATOR_PROFILE as profile } from '../../src/ecosystems/evm/domains/swap-aggregator/config/pgp';
import { createDiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { childRoutingPreparation } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/child-routing';
import type { AggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
const address = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const zero = address(0), token = address(100), base = profile.intermediates.find((t) => t !== zero && t !== profile.wrappedNative)!;
const deployment: AggregatorDeployment = { chainId: 860621, revision: 'pgp-test', contracts: {
  SwapExecutor: address(1), CandidatePools: address(2), FixedRouteQuoter: address(3), PathQuoter: address(4), UniswapV2Adapter: address(5) } };
const request = createDiscoveryRequest(860621, zero, token);
describe('PGP local V2 discovery', () => {
  it('uses factory identity and fresh reserves without CREATE2 or protocol API sources', async () => {
    let reserve = 1000n;
    const call = vi.fn(async ({ data }) => {
      const decoded = decodeFunctionData({ abi: FACTORY_V2_ABI, data });
      expect(decoded.functionName).toBe('readV2Pairs');
      const [, pairs, cursor] = decoded.args;expect(cursor).toBe(0n);
      return { data: encodeFunctionResult({ abi: FACTORY_V2_ABI, functionName: 'readV2Pairs', result: [pairs.map((_, i) => ({
        pool: address(200 + i), snapshot: { depth: reserve, state: 1, data: reserve | reserve << 112n } })), BigInt(pairs.length)] }) };
    });
    const client = new AggregatorClient(deployment, { call } as unknown as AggregatorRpc);
    const a = await client.discover(request);reserve = 2000n;const b = await client.discover(request);
    expect(a.hasRoute).toBe(true);expect(call).toHaveBeenCalledTimes(2);
    expect(a.snapshots?.[0].reserve0).toBe(1000n);expect(b.snapshots?.[0].reserve0).toBe(2000n);
    expect(profile.sources.v3Sources).toEqual([]);expect(profile.sources.v4Sources).toEqual([]);expect(profile.initCodeHashes).toEqual({});
  });
  it('filters missing and zero-reserve pairs instead of quoting them', async () => {
    const call = vi.fn(async ({ data }) => {
      const [, pairs] = decodeFunctionData({ abi: FACTORY_V2_ABI, data }).args;
      return { data: encodeFunctionResult({ abi: FACTORY_V2_ABI, functionName: 'readV2Pairs', result: [pairs.map((_, i) => ({
        pool: i ? address(200 + i) : zero, snapshot: { depth: 0n, state: i ? 2 : 0, data: 0n } })), BigInt(pairs.length)] }) };
    });
    const result = await new AggregatorClient(deployment, { call } as unknown as AggregatorRpc).discover(request);
    expect(result.hasRoute).toBe(false);expect(result.pools).toEqual([]);
  });
  it('rejects nonadvancing cursors and stale results', async () => {
    let current = true;
    const call = vi.fn(async () => ({ data: encodeFunctionResult({ abi: FACTORY_V2_ABI, functionName: 'readV2Pairs', result: [[], 0n] }) }));
    const client = new AggregatorClient(deployment, { call } as unknown as AggregatorRpc);
    await expect(client.discover(request)).rejects.toThrow('AGGREGATOR_INVALID_DEPTH_CURSOR');
    call.mockImplementation(async () => { current = false;return { data: encodeFunctionResult({ abi: FACTORY_V2_ABI, functionName: 'readV2Pairs', result: [[], 0n] }) }; });
    await expect(client.discover(request, { current: () => current })).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('keeps child-parent restrictions without requiring a CREATE2 hash', () => {
    const router = address(50), factory = profile.sources.v2Sources[0].factory;
    const result = childRoutingPreparation([{ chainId: 860621, address: token, symbol: 'C', decimals: 18,
      v2Routing: { routerAddress: router, additionalBaseAddresses: [base], tokenListVersion: '1' } }], profile,
    new Map([[router, { factory, wrapped: profile.wrappedNative }]]));
    expect(result.discoveryTokens).toEqual([base.toLowerCase()]);expect(result.discoveryPools).toEqual([]);
  });
});

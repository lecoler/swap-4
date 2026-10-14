import { describe, expect, it } from 'vitest';
import { childRoutingPreparation } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/child-routing';
import { getAggregatorProfile } from '../../src/ecosystems/evm/domains/swap-aggregator/config/profiles';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import type { CandidateStage } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

const child = '0x1111111111111111111111111111111111111111';
const router = '0x2222222222222222222222222222222222222222' as const;
describe('aggregator child routing stays within mode contract on every EVM chain', () => {
  for (const chainId of [1, 56, 8453, 4663, 42161]) it(`restricts child edges while keeping parent bridges on ${chainId}`, () => {
    const p = getAggregatorProfile(chainId), parent = p.wrappedNative;
    const token: Token = { chainId, address: child, symbol: 'Child', decimals: 18,
      v2Routing: { routerAddress: router, additionalBaseAddresses: [parent, parent, child] } };
    const prepared = childRoutingPreparation([token], p, new Map([[router, { factory: p.sources.v2Sources[0].factory, wrapped: parent }]]));
    const pair = prepared.discoveryPools[0];
    expect(prepared.discoveryTokens).toEqual([parent.toLowerCase()]);
    expect(prepared.discoveryPools).toHaveLength(1);
    const wrongProtocol = { ...pair, protocol: 1 };
    const bridge = { ...pair, key: { ...pair.key, currency0: parent, currency1: router } };
    const graph: CandidateStage = { kind: 'known-pools', tokenIn: child, tokenOut: router, wrappedNative: parent, maxHops: 4n,
      pools: [pair, wrongProtocol, bridge], first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY };
    expect(prepared.filterCandidates(graph).pools).toEqual([pair, bridge]);
  });
  it('rejects a router from another factory or chain before producing a quote', () => {
    const p = getAggregatorProfile(1);
    const token: Token = { chainId: 1, address: child, symbol: 'C', decimals: 18, v2Routing: { routerAddress: router, additionalBaseAddresses: [p.wrappedNative] } };
    expect(() => childRoutingPreparation([token], p, new Map([[router, { factory: router, wrapped: p.wrappedNative }]]))).toThrow('CHILD_FACTORY_UNSUPPORTED');
    expect(() => childRoutingPreparation([token], p, new Map([[router, { factory: p.sources.v2Sources[0].factory, wrapped: child }]]))).toThrow('CHILD_ROUTER_UNSUPPORTED');
  });
});

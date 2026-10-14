import { describe, expect, it } from 'vitest';
import { encodeAbiParameters, getAddress, parseAbiParameters, type Address } from 'viem';
import { selectAggregatorCandidates } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/candidate-selection';
import { aggregatorRoutePresentation } from '../../src/ecosystems/evm/domains/swap-aggregator/route-details';
import { poolIdentity } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import type { AggregatorDeployment, Candidates, Pool, RouteQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
const a = (n: number) => getAddress(`0x${n.toString(16).padStart(40, '0')}` as Address);
const pool = (n: number, protocol: 0 | 1 | 2, token0 = a(1), token1 = a(2)): Pool => ({ protocol, pool: a(n), source: a(30), reader: a(31), sourceIndex: 0n, key: { currency0: token0, currency1: token1, hooks: a(0), fee: protocol === 0 ? 0 : n, tickSpacing: 10 } });
const candidate = (pools: Pool[], depths: bigint[], depthStates: number[]) => ({ pools, depths, depthStates, hasRoute: true, discoveryComplete: false, failures: [{ source: a(31), parameters: '0x', reason: '0x1234' }], first: { enabled: false }, last: { enabled: false } }) as unknown as Candidates;
describe('new mode candidate policy and presentation', () => {
  it('takes three across protocols, preserves fixed pools and keeps depth diagnostics aligned', () => {
    const p = [pool(10, 0), pool(11, 1), pool(12, 2), pool(13, 2), pool(14, 0)];
    const c = candidate(p, [2n ** 90n, 2n ** 90n, 10n, 0n, 2n ** 100n], [1, 1, 1, 2, 3]);
    c.last = { ...c.last, enabled: true, internalMarket: false, pool: p[3] };
    const selected = selectAggregatorCandidates(c);
    expect(selected.candidates.pools).toEqual(p.slice(0, 4));
    expect(selected.candidates.depths).toEqual(c.depths.slice(0, 4));
    expect(selected.candidates.depthStates).toEqual([1, 1, 1, 2]);
    expect(selected.largestPoolIds).toEqual([poolIdentity(p[0])]);
    expect(selected.depthFiltered).toBe(true);
    expect(selected.candidates.failures).toBe(c.failures);
    expect(c.pools).toHaveLength(5);
  });
  it('uses the largest pool per pair on the first quote and retains a smaller fixed boundary', () => {
    const p = [pool(10, 0), pool(11, 1), pool(12, 2), pool(13, 0, a(2), a(3))];
    const c = candidate(p, [10n, 30n, 20n, 5n], [1, 1, 1, 1]);
    c.last = { ...c.last, enabled: true, internalMarket: false, pool: p[0] };
    const first = selectAggregatorCandidates(c, 1);
    expect(first.candidates.pools).toEqual([p[0], p[1], p[3]]);
    expect(first.largestPoolIds).toEqual([poolIdentity(p[1]), poolIdentity(p[3])]);
    expect(selectAggregatorCandidates(c, 3).candidates.pools).toEqual(p);
  });
  it('does not merge native and wrapped pairs for ranking', () => {
    const p = [pool(10, 0, a(0), a(2)), pool(11, 1, a(3), a(2))];
    expect(selectAggregatorCandidates(candidate(p, [1n, 2n], [1, 1])).largestPoolIds).toHaveLength(2);
    expect(() => selectAggregatorCandidates(candidate(p, [1n], [1, 1]))).toThrow('DEPTH_MISMATCH');
  });
  it('hides only display wraps, keeps real PoolKey and every hop in advanced details', () => {
    const deployment = { chainId: 1, contracts: { UniswapV2Adapter: a(20), UniswapV3Adapter: a(21), UniswapV4Adapter: a(22) } } as AggregatorDeployment;
    const key = { currency0: a(0), currency1: a(2), fee: 0x800000, tickSpacing: 8, hooks: a(30) };
    const hop = encodeAbiParameters(parseAbiParameters('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)'), [{ key, hookData: '0x' }]);
    const step = (adapter: Address, tokens: Address[], hopData: `0x${string}`[]) => ({ amountInMax: 1n, fundingAmount: 1n, amountOut: 1n, segment: { adapter, params: { tokens, hopData, context: '0x' as const, recipient: a(9) } } });
    const quote: RouteQuote = { amountIn: 1n, amountOut: 1n, feeAmount: 1n, feeToken: a(3), plan: { feeNode: 1n, segments: [
      step(a(20), [a(1), a(3)], [encodeAbiParameters(parseAbiParameters('address'), [a(40)])]),
      step(a(0), [a(3), a(0)], ['0x']), step(a(22), [a(0), a(2)], [hop]),
    ] } };
    const original = structuredClone(quote);
    const view = aggregatorRoutePresentation(quote, deployment, `0x${'00'.repeat(32)}`, a(3));
    expect(view.path).toEqual([a(1), a(3), a(2)]);
    expect(view.protocols).toEqual(['Uniswap V2', 'Uniswap V4']);
    expect(view.advancedDetails.poolHopCount).toBe(2);
    expect(view.legs[2]).toMatchObject({ tokenIn: a(0), decoded: { currency0: a(0), hooks: a(30), tickSpacing: 8 }, fee: '0x800000' });
    expect(view.legs[0].serviceFee).toEqual({ token: a(3), amount: '1', before: false });
    expect(quote).toEqual(original);
  });
});

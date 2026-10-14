import { describe, expect, it, vi } from 'vitest';
import { decodeFunctionData, encodeFunctionResult, type Address } from 'viem';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { matchesCommonRoutePrefix } from '../../src/ecosystems/evm/domains/swap-aggregator/route-policy';
import { enumerateCompleteRoutes } from '../../src/ecosystems/evm/domains/swap-aggregator/route-enumeration';
import { createAmountRouteSelector } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/amount-route-selection';
import { AggregatorClient, type AggregatorRpc } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { getAggregatorProfile } from '../../src/ecosystems/evm/domains/swap-aggregator/config/profiles';
import { poolIdentity } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { PATH_QUOTER_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/PathQuoter';
import type { AggregatorDeployment, Candidates, Pool, PoolSnapshot, RouteSearchRequest, RoutesResult, QuoteLeg } from '../../src/ecosystems/evm/domains/swap-aggregator/types';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const [N, A, P, X, C, U, W] = [0, 1, 2, 3, 4, 5, 6].map(a);
const scope = { tokenIn: A, tokenOut: U, wrappedNative: W, commonTokens: [C, U], first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY };

describe('common endpoint currency policy', () => {
  it.each([
    [[A, U], true], [[A, P, U], true], [[A, C, U], true], [[A, P, C, U], true],
    [[A, C, X, U], false], [[A, P, X, U], false], [[A, P, C, W, U], false],
    [[A, W, N, U], true], [[A, P, N, W, U], true],
  ] as const)('keeps the allowed structure and its reverse: %j', (path, allowed) => {
    expect(matchesCommonRoutePrefix(path, scope)).toBe(allowed);
    expect(matchesCommonRoutePrefix([...path].reverse(), { ...scope, tokenIn: U, tokenOut: A })).toBe(allowed);
    expect(matchesCommonRoutePrefix([...path].reverse(), scope, true)).toBe(allowed);
    if (allowed) for (let i = 1; i <= path.length; i++) {
      expect(matchesCommonRoutePrefix(path.slice(0, i), scope)).toBe(true);
      expect(matchesCommonRoutePrefix([...path].reverse().slice(0, i), scope, true)).toBe(true);
    }
  });
  it('prunes an invalid prefix before it takes a beam slot, but keeps an unfinished output neighbour', () => {
    expect(matchesCommonRoutePrefix([A, C, X], scope)).toBe(false);
    expect(matchesCommonRoutePrefix([U, P], { ...scope, tokenIn: U, tokenOut: A })).toBe(true);
    expect(matchesCommonRoutePrefix([U, P, X], { ...scope, tokenIn: U, tokenOut: A })).toBe(false);
  });
  it('only uses common currencies between common endpoints; ordinary-to-ordinary is unchanged', () => {
    expect(matchesCommonRoutePrefix([U, W, C], { ...scope, tokenIn: U, tokenOut: C })).toBe(true);
    expect(matchesCommonRoutePrefix([U, P, C], { ...scope, tokenIn: U, tokenOut: C })).toBe(false);
    expect(matchesCommonRoutePrefix([A, C, X, P], { ...scope, tokenOut: P })).toBe(true);
  });
  it('applies the ordinary rule after a fixed boundary, in both directions and with native wrap', () => {
    const fixed = { ...EMPTY_BOUNDARY, enabled: true, internalMarket: true, tokenIn: A, tokenOut: P };
    const withFirst = { ...scope, first: fixed };
    const path = [A, P, X, C, U];
    for (let i = 1; i <= path.length; i++) {
      expect(matchesCommonRoutePrefix(path.slice(0, i), withFirst)).toBe(true);
      expect(matchesCommonRoutePrefix([...path].reverse().slice(0, i), withFirst, true)).toBe(true);
    }
    expect(matchesCommonRoutePrefix([A, P, C, X, U], withFirst)).toBe(false);
    expect(matchesCommonRoutePrefix([A, P, C, N, W], { ...withFirst, tokenOut: W })).toBe(true);
    expect(matchesCommonRoutePrefix([U, C, X, P, A], { ...scope, tokenIn: U, tokenOut: A,
      last: { ...fixed, tokenIn: P, tokenOut: A } })).toBe(true);
  });
});

// Deliberately overvalue the disallowed bridge: pre-ranking must not consume the
// route budget before the common-currency rule gets a chance to reject it.
function graph(common: Address = C, output: Address = U, chainId = 4663) {
  const source = getAggregatorProfile(chainId).sources.v2Sources[0].factory;
  const pairs = [[A, common], [common, X], [X, output], [common, output], [A, output], [A, P], [P, common]];
  const pools: Pool[] = pairs.map(([x, y], i) => ({ protocol: 0, source, reader: N, sourceIndex: 0n, pool: a(100 + i),
    key: { currency0: x, currency1: y, hooks: N, fee: 0, tickSpacing: 0 } }));
  const snapshots: PoolSnapshot[] = pools.map((_, i) => ({ state: 1, depth: 1_000_000n, reserve0: 1_000_000n,
    reserve1: i === 1 ? 1_000_000_000n : 1_000_000n, sqrtPriceX96: 0n, tick: 0, lpFee: 0, protocolFee: 0 }));
  const candidates: Candidates = { ...scope, commonTokens: [common, output], tokenOut: output, maxHops: 4n, pools, snapshots,
    depths: snapshots.map((s) => s.depth), depthStates: snapshots.map((s) => s.state), first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY,
    currencies: [...new Set(pairs.flat())], hasRoute: true, discoveryComplete: true, liquidityFiltered: false, failures: [] };
  const request: RouteSearchRequest = { candidates, amount: 100n, largestPoolIds: pools.map(poolIdentity), depthFiltered: false,
    context: { recipient: a(90), finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 },
    bindings: pools.map(() => ({ adapter: a(91), forwardHookData: '0x', reverseHookData: '0x', forwardContext: '0x', reverseContext: '0x' })) };
  return { request, candidates, source };
}
const pathOf = (route: readonly QuoteLeg[]) => [route[0].tokenIn, ...route.map((l) => l.tokenOut)];

describe('fast and full route policy integration', () => {
  it.each([false, true])('filters before fast/full ranking, preserving direct and paired routes (reversed=%s)', (reverse) => {
    const { request, candidates, source } = graph();
    if (reverse) { candidates.tokenIn = U;candidates.tokenOut = A; }
    const expected = [[A, C, U], [A, U], [A, P, C, U]].map((p) => reverse ? [...p].reverse() : p);
    expect(enumerateCompleteRoutes(request, { allInteriorPools: true }).map(pathOf)).toEqual(expect.arrayContaining(expected));
    for (const eo of [false, true]) {
      const selected = createAmountRouteSelector({ [source.toLowerCase()]: 3000 })(request, candidates, eo);
      expect(selected.routes.length).toBeGreaterThan(0);
      expect(selected.routes.map(pathOf)).not.toEqual(expect.arrayContaining([reverse ? [U, X, C, A] : [A, C, X, U]]));
      expect(selected.routes.map(pathOf)).toEqual(expect.arrayContaining([reverse ? [U, A] : [A, U]]));
    }
  });
  it.each([false, true])('retains the fixed curve leg while pruning its invalid ordinary bridge (EO=%s)', (eo) => {
    const { request, candidates, source } = graph();
    candidates.first = { ...EMPTY_BOUNDARY, enabled: true, internalMarket: true, adapter: a(98), tokenIn: A, tokenOut: P, data: '0x12' };
    const routes = createAmountRouteSelector({ [source.toLowerCase()]: 3000 })(request, candidates, eo).routes;
    expect(routes.map(pathOf)).toContainEqual([A, P, C, U]);
    expect(routes.every((route) => route[0].adapter === a(98) && !pathOf(route).includes(X))).toBe(true);
  });
  it.each([false, true])('makes no empty path RPC when the common rule excludes the entire graph (fast=%s)', async (fast) => {
    const profile = getAggregatorProfile(4663);
    const { candidates } = graph(profile.wrappedNative, profile.intermediates[1]);
    candidates.pools = candidates.pools.slice(0, 3);
    candidates.snapshots = candidates.snapshots!.slice(0, 3);
    candidates.depths = candidates.depths.slice(0, 3);candidates.depthStates = candidates.depthStates.slice(0, 3);
    const call = vi.fn();
    const deployment: AggregatorDeployment = { chainId: 4663, revision: 'no-common-route', contracts: { SwapExecutor: a(90), CandidatePools: a(91),
      PathQuoter: a(92), FixedRouteQuoter: a(93), UniswapV2Adapter: a(94), UniswapV3Adapter: a(95), UniswapV4Adapter: a(96) } };
    const client = new AggregatorClient(deployment, { call, request: vi.fn() } as unknown as AggregatorRpc,
      createAmountRouteSelector(profile.v2FeePips));
    await expect(client.search(fast ? { ...candidates, kind: 'known-pools' } : {
      candidates, largestPoolIds: candidates.pools.map(poolIdentity), depthFiltered: false,
    }, 100n, false, { context: { recipient: A, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } })).rejects.toThrow('NO_SOURCE_ROUTE');
    expect(call).not.toHaveBeenCalled();
  });
  it.each([56, 1, 8453, 4663])('injects chain-owned common currencies into the actual fast RPC on chain %s', async (chainId) => {
    const profile = getAggregatorProfile(chainId), common = profile.wrappedNative;
    const output = profile.intermediates.find((a) => a !== N && a.toLowerCase() !== common.toLowerCase())!;
    const { request } = graph(common, output, chainId);
    const deployment: AggregatorDeployment = { chainId, revision: 'common-rule', contracts: { SwapExecutor: a(90), CandidatePools: a(91),
      PathQuoter: a(92), FixedRouteQuoter: a(93), UniswapV2Adapter: a(94), UniswapV3Adapter: a(95), UniswapV4Adapter: a(96) } };
    const call = vi.fn(async ({ data }: Parameters<AggregatorRpc['call']>[0]) => {
      const decoded = decodeFunctionData({ abi: PATH_QUOTER_ABI, data: data! });
      if (decoded.functionName !== 'quoteRoutesExactInput') throw Error('Unexpected RPC');
      const paths = decoded.args[0].routes.map(pathOf);
      expect(paths).toContainEqual([A, common, output]);expect(paths).toContainEqual([A, output]);
      expect(paths.every((path) => !path.includes(X))).toBe(true);
      const result: RoutesResult = { evaluated: BigInt(paths.length), done: true, retryRequired: false, feeConfigHash: `0x${'0'.repeat(64)}`, gasUsed: 1n,
        result: { status: 1, quote: { amountIn: 0n, amountOut: 0n, feeAmount: 0n, feeToken: N, plan: { feeNode: 0n, segments: [] } },
          failures: [], prunedByK: false, liquidityFiltered: false, depthFiltered: false, evaluationComplete: true } };
      return { data: encodeFunctionResult({ abi: PATH_QUOTER_ABI, functionName: decoded.functionName, result }) };
    });
    const client = new AggregatorClient(deployment, { call, request: vi.fn() } as unknown as AggregatorRpc);
    // A source does not supply policy configuration; the client supplies it.
    await client.search({ ...request.candidates, commonTokens: undefined, kind: 'known-pools' }, 100n, false, { context: request.context });
    expect(call).toHaveBeenCalledOnce();
  });
});

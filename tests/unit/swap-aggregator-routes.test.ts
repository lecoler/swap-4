import { describe, expect, it, vi } from 'vitest';
import { decodeAbiParameters, decodeFunctionData, encodeFunctionResult, parseAbiParameters, type Address, type Hex } from 'viem';
import { AggregatorClient, type AggregatorRpc } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { enumerateCompleteRoutes } from '../../src/ecosystems/evm/domains/swap-aggregator/route-enumeration';
import { poolIdentity } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { PATH_QUOTER_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/PathQuoter';
import { ROBINHOOD_AGGREGATOR_SOURCES as SOURCES } from '../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/sources';
import type { AggregatorDeployment, CandidateSelection, Pool, SearchRequest, RouteQuote, RoutesResult } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { getSwapRefreshIntervalMs } from '../../src/ecosystems/evm/config/quote-lifetime';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const zero = a(0), hash = `0x${'1'.repeat(64)}` as Hex;
const context = { recipient: a(90), finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 };
const deployment: AggregatorDeployment = { chainId: 4663, revision: 'route-test', contracts: {
  SwapExecutor: a(91), CandidatePools: a(92), FixedRouteQuoter: a(93), PathQuoter: a(94),
  UniswapV2Adapter: a(95), UniswapV3Adapter: a(96), UniswapV4Adapter: a(97),
} };
const pool = (x: number, y: number, id: number): Pool => ({ protocol: 0, pool: a(id), source: SOURCES.v2Sources[0].factory, reader: zero, sourceIndex: 0n,
  key: { currency0: a(x), currency1: a(y), fee: 0, tickSpacing: 0, hooks: zero } });
function request(pools: Pool[], start = 1, end = 5, hops = 4): SearchRequest {
  return { candidates: { tokenIn: a(start), tokenOut: a(end), wrappedNative: zero, maxHops: BigInt(hops),
    pools, depths: pools.map(() => 100n), depthStates: pools.map(() => 1), first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY,
    currencies: [...new Set(pools.flatMap((p) => [p.key.currency0, p.key.currency1]))], hasRoute: true, discoveryComplete: true, liquidityFiltered: false, failures: [] },
  bindings: pools.map(() => ({ adapter: deployment.contracts.UniswapV2Adapter, forwardHookData: '0x', reverseHookData: '0x', forwardContext: '0x', reverseContext: '0x' })),
  largestPoolIds: pools.map(poolIdentity), depthFiltered: false, amount: 1000n, context };
}
const signature = (route: ReturnType<typeof enumerateCompleteRoutes>[number]) => [route[0].tokenIn, ...route.map((leg) => leg.tokenOut)].map((s) => s.toLowerCase()).join(':');

describe('complete route enumeration and batch pricing', () => {
  it('matches an independent exhaustive four-hop graph oracle, including free native conversion', () => {
    const coins = [0, 1, 2, 3, 4, 5];
    const pairs = [[0, 2], [1, 2], [1, 3], [2, 3], [2, 4], [3, 4], [3, 5], [4, 5]];
    const pools = pairs.map(([x, y], i) => pool(x, y, 100 + i));
    for (const maximum of [1, 2, 3, 4]) for (const wrap of [false, true]) {
      const r = request(pools, 0, 5, maximum); r.candidates = { ...r.candidates, wrappedNative: wrap ? a(1) : zero };
      const expected: string[] = [];
      const visit = (nodes: number[], hops: number) => {
        const last = nodes[nodes.length - 1];
        if (last === 5) { expected.push(nodes.map(a).join(':')); return; }
        for (const next of coins) if (!nodes.includes(next)) {
          if (wrap && [last, next].every((v) => v === 0 || v === 1)) visit([...nodes, next], hops);
          if (hops < maximum && pairs.some(([x, y]) => (x === last && y === next) || (y === last && x === next))) visit([...nodes, next], hops + 1);
        }
      };
      visit([0], 0);
      expect(enumerateCompleteRoutes(r).map(signature).sort()).toEqual(expected.sort());
    }
  });
  it('keeps both endpoint pool choices while requiring the largest actual interior pool', () => {
    const pools = [pool(1, 2, 101), pool(1, 2, 102), pool(2, 3, 103), pool(2, 3, 104), pool(3, 4, 105), pool(3, 4, 106)];
    const r = { ...request(pools, 1, 4), largestPoolIds: [pools[0], pools[2], pools[4]].map(poolIdentity) };
    const routes = enumerateCompleteRoutes(r);
    expect(routes).toHaveLength(4);
    for (const route of routes) expect(decodeAbiParameters(parseAbiParameters('address'), route[1].data)[0].toLowerCase()).toBe(a(103));
    expect(enumerateCompleteRoutes({ ...r, candidates: { ...r.candidates, last: { ...EMPTY_BOUNDARY, enabled: true, tokenIn: a(3), tokenOut: a(4), pool: pools[5] } } })).toHaveLength(2);
  });
  it('supports fixed internal legs, wrapper boundaries and one leg satisfying both endpoints', () => {
    const r = request([pool(1, 2, 101)], 0, 5, 2);
    const last = { ...EMPTY_BOUNDARY, enabled: true, internalMarket: true, tokenIn: a(2), tokenOut: a(5), adapter: a(99), data: '0x1234' as Hex };
    const found = enumerateCompleteRoutes({ ...r, candidates: { ...r.candidates, wrappedNative: a(1), last } });
    expect(found).toHaveLength(1); expect(found[0]).toHaveLength(3); expect(found[0][2]).toMatchObject({ protocol: 3, adapter: a(99), data: '0x1234' });
    const direct = request([pool(1, 5, 102)], 1, 5, 1);
    const boundary = { ...EMPTY_BOUNDARY, enabled: true, tokenIn: a(1), tokenOut: a(5), pool: direct.candidates.pools[0] };
    expect(enumerateCompleteRoutes({ ...direct, candidates: { ...direct.candidates, first: boundary, last: boundary } })).toHaveLength(1);
    expect(enumerateCompleteRoutes({ ...r, candidates: { ...r.candidates, tokenOut: r.candidates.tokenIn } })).toEqual([]);
  });
  it('encodes forward and reverse V4 Hook data and transfer contexts independently', () => {
    const p: Pool = { ...pool(1, 5, 0), protocol: 2, key: { ...pool(1, 5, 0).key, fee: 0x800000, tickSpacing: 8, hooks: a(99) } };
    const r = request([p]); r.bindings = [{ ...r.bindings[0], forwardHookData: '0x1234', reverseHookData: '0x5678', forwardContext: '0xab', reverseContext: '0xcd' }];
    for (const reverse of [false, true]) {
      const leg = enumerateCompleteRoutes({ ...r, candidates: { ...r.candidates, tokenIn: reverse ? a(5) : a(1), tokenOut: reverse ? a(1) : a(5) } })[0][0];
      const [hop] = decodeAbiParameters(parseAbiParameters('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)'), leg.data);
      expect(hop.hookData).toBe(reverse ? '0x5678' : '0x1234'); expect(leg.context).toBe(reverse ? '0xcd' : '0xab');
    }
  });
  function batchFixture() {
    const r = request(Array.from({ length: 10 }, (_, i) => pool(1, 5, 100 + i)));
    const selection: CandidateSelection = { candidates: r.candidates, largestPoolIds: r.largestPoolIds, depthFiltered: false };
    const quote: RouteQuote = { amountIn: 1000n, amountOut: 100n, feeAmount: 0n, feeToken: zero, plan: { feeNode: 0n, segments: [] } };
    let retry = false, blocked = false;
    const calls: { pools: Address[]; gas: bigint; functionName: string }[] = [];
    const call = vi.fn(async ({ data }: { data: Hex }) => {
      const decoded = decodeFunctionData({ abi: PATH_QUOTER_ABI, data });
      if (decoded.functionName !== 'quoteRoutesExactInput' && decoded.functionName !== 'quoteRoutesExactOutput') throw Error('Legacy DFS RPC must not run');
      const [payload, feeHash, routeGas] = decoded.args;
      const ids = payload.routes.map((route) => decodeAbiParameters(parseAbiParameters('address'), route[0].data)[0]);
      calls.push({ pools: ids, gas: routeGas, functionName: decoded.functionName });
      expect(feeHash).toBe(calls.length === 1 ? `0x${'0'.repeat(64)}` : hash);
      const evaluated = retry && calls.length === 1 ? 2 : blocked && ids[0].toLowerCase() === a(102) ? 0 : ids.length;
      const best = evaluated ? BigInt(ids[evaluated - 1]) : 0n;
      const result: RoutesResult = { result: { status: evaluated ? 0 : 3, quote: { ...quote, amountIn: 2000n - best, amountOut: best },
        prunedByK: false, liquidityFiltered: false, depthFiltered: false, evaluationComplete: evaluated === ids.length, failures: [] },
      evaluated: BigInt(evaluated), done: evaluated === ids.length, retryRequired: evaluated !== ids.length, gasUsed: 500_000n, feeConfigHash: hash };
      return { data: encodeFunctionResult({ abi: PATH_QUOTER_ABI, functionName: decoded.functionName, result }) };
    });
    const client = new AggregatorClient(deployment, { call } as unknown as AggregatorRpc);
    return { client, calls, selection, call, setRetry: () => { retry = true; }, setBlocked: () => { retry = true;blocked = true; } };
  }
  it.each([false, true])('supplies all ten routes in one call when gas allows (EO=%s)', async (eo) => {
    const f = batchFixture(); const result = await f.client.search(f.selection, 1000n, eo, { context });
    expect(f.calls.map((c) => c.pools.length)).toEqual([10]);
    expect(result).toMatchObject({ status: 0, evaluationComplete: true, quote: { amountIn: 1891n, amountOut: 109n } });
  });
  it.each([false, true])('reuses identical selected routes across metadata changes without renewing their quote time (EO=%s)', async (eo) => {
    vi.useFakeTimers();vi.setSystemTime(100000);
    try {
      const f = batchFixture(), first = await f.client.search(f.selection, 1000n, eo, { context });
      vi.advanceTimersByTime(10);
      const selection = { ...f.selection, candidates: { ...f.selection.candidates, depths: f.selection.candidates.depths.map((d) => d + 1n), discoveryComplete: false } };
      const cached = await f.client.search(selection, 1000n, eo, { context });
      expect(cached.quote).toBe(first.quote);expect(cached.quotedAt).toBe(first.quotedAt);
      expect(cached.evaluationComplete).toBe(false);expect(f.call).toHaveBeenCalledOnce();
      vi.advanceTimersByTime(getSwapRefreshIntervalMs(4663, 'quote'));
      f.calls.length = 0;await f.client.search(selection, 1000n, eo, { context });
      expect(f.call).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });
  it('reprices changed amounts, recipients and routes even within the normal refresh interval', async () => {
    const f = batchFixture();
    await f.client.search(f.selection, 1000n, false, { context });
    f.calls.length = 0;await f.client.search(f.selection, 1001n, false, { context });
    f.calls.length = 0;await f.client.search(f.selection, 1001n, false, { context: { ...context, recipient: a(80) } });
    const r = request([...f.selection.candidates.pools.slice(0, 9), pool(1, 5, 999)]);
    f.calls.length = 0;await f.client.search({ candidates: r.candidates, largestPoolIds: r.largestPoolIds, depthFiltered: false },
      1001n, false, { context: { ...context, recipient: a(80) } });
    expect(f.call).toHaveBeenCalledTimes(4);
  });
  it.each([false, true])('prices a known-identity graph without depths, using at most eight full routes (EO=%s)', async (eo) => {
    const f = batchFixture(), { tokenIn, tokenOut, wrappedNative, maxHops, pools, first, last } = f.selection.candidates;
    const result = await f.client.search({ kind: 'known-pools', tokenIn, tokenOut, wrappedNative, maxHops, pools, first, last }, 1000n, eo, { context });
    expect(f.calls).toHaveLength(1);expect(f.calls[0].pools).toHaveLength(8);
    expect(f.calls[0].functionName).toBe(eo ? 'quoteRoutesExactOutput' : 'quoteRoutesExactInput');
    expect(result).toMatchObject({ status: 0, evaluationComplete: false, prunedByK: true, depthFiltered: false });
  });
  it.each([false, true])('includes a late direct pool before long-bridge variants consume the fast budget (EO=%s)', async (eo) => {
    const f = batchFixture(), pools = [pool(1, 2, 101), pool(2, 3, 102),
      ...Array.from({ length: 10 }, (_, i) => pool(3, 5, 200 + i)), pool(1, 5, 999)];
    const { tokenIn, tokenOut, wrappedNative, maxHops, first, last } = f.selection.candidates;
    await f.client.search({ kind: 'known-pools', tokenIn, tokenOut, wrappedNative, maxHops, pools, first, last }, 1000n, eo, { context });
    expect(f.calls[0].pools[0].toLowerCase()).toBe(a(999));expect(f.calls[0].pools).toHaveLength(8);
  });
  it('retains free wraps and fixed boundaries when enumerating shortest fast routes', () => {
    const r = request([pool(1, 2, 101)], 0, 5, 2);
    const last = { ...EMPTY_BOUNDARY, enabled: true, internalMarket: true, tokenIn: a(2), tokenOut: a(5), adapter: a(99), data: '0x1234' as Hex };
    const routes = enumerateCompleteRoutes({ ...r, candidates: { ...r.candidates, wrappedNative: a(1), last } },
      { shortestFirst: true, maximumRoutes: 9, allInteriorPools: true });
    expect(routes).toHaveLength(1);expect(routes[0].map((leg) => leg.tokenOut)).toEqual([a(1), a(2), a(5)]);
  });
  it('a disconnected known graph makes no empty RPC', async () => {
    const f = batchFixture();
    await expect(f.client.search({ kind: 'known-pools', tokenIn: a(40), tokenOut: a(41), wrappedNative: zero,
      maxHops: 4n, pools: f.selection.candidates.pools, first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY }, 1n, false, { context })).rejects.toThrow('NO_SOURCE_ROUTE');
    expect(f.call).not.toHaveBeenCalled();
  });
  it.each([false, true])('prices other routes before retrying the expensive route once at the maximum cap (EO=%s)', async (eo) => {
    const f = batchFixture(); f.setRetry();
    const progress = vi.fn();
    const result = await f.client.search(f.selection, 1000n, eo, { context }, () => true, progress);
    expect(f.calls.map((c) => [c.pools.length, c.gas])).toEqual([[10, 4_000_000n], [7, 4_000_000n], [1, 32_000_000n]]);
    expect(f.calls[1].pools[0].toLowerCase()).toBe(a(103));
    expect(f.calls[2].pools[0].toLowerCase()).toBe(a(102));expect(result.evaluationComplete).toBe(true);
    expect(progress.mock.calls.map(([r]) => r.quote.amountOut)).toEqual([101n, 109n]);
    expect(progress.mock.calls.every(([r]) => r.evaluationComplete === false)).toBe(true);
  });
  it('stops new batch requests when the user changes the quote', async () => {
    const f = batchFixture();
    await expect(f.client.search(f.selection, 1000n, false, { context }, () => f.calls.length === 0)).rejects.toMatchObject({ name: 'AbortError' });
    expect(f.call).toHaveBeenCalledTimes(1);
  });
  it.each([false, true])('keeps later winners and incomplete coverage when the maximum retry still stalls (EO=%s)', async (eo) => {
    const f = batchFixture();f.setBlocked();
    const result = await f.client.search(f.selection, 1000n, eo, { context });
    expect(result).toMatchObject({ status: 0, evaluationComplete: false, quote: { amountOut: 109n, amountIn: 1891n } });
    expect(f.calls).toHaveLength(3);expect(f.calls[2].gas).toBe(32_000_000n);
  });
  it('cancels the deferred queue when a newer request supersedes a published normal quote', async () => {
    const f = batchFixture();f.setRetry();let current = true;
    await expect(f.client.search(f.selection, 1000n, false, { context }, () => current,
      (result) => { if (result.quote.amountOut === 109n) current = false; })).rejects.toMatchObject({ name: 'AbortError' });
    expect(f.calls).toHaveLength(2);
  });
});

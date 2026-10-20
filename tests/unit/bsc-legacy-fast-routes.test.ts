import { describe, expect, it, vi } from 'vitest';
import { decodeAbiParameters, decodeFunctionData, encodeAbiParameters, encodeFunctionData, encodeFunctionResult, keccak256, parseAbiParameters, type Address, type Hex } from 'viem';
import { bscLegacyFastRoutes as readFastRoutes, bscLegacyRouteCandidates, createBscLegacyRouteReader,
  type BscLegacyFastRouteOptions, type BscLegacyRouteReader } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/bsc-fast-routes';
import { BSC_UNIFIED_V7_PROFILE } from '../../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import { UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI as ABI } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';
import type { UnifiedExecutionPlan } from '../../src/ecosystems/evm/domains/unified/core/types';
import type { RouteFiOnchainRoute, RouteFiOnchainRouteLeg } from '../../src/ecosystems/evm/domains/routefi/onchain/types';
import { createDiscoveryRequest, EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { BSC_AGGREGATOR_PROFILE as PROFILE } from '../../src/ecosystems/evm/domains/swap-aggregator/config/bsc';
import { getAggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/config';
import { computeInfinityPoolId, computeV2PoolAddress, computeV3PoolAddress, computeV4PoolId } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { bindCandidatePools, type AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { enumerateCompleteRoutes } from '../../src/ecosystems/evm/domains/swap-aggregator/route-enumeration';
import { V2_ADAPTER_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/UniswapV2Adapter';
import type { Boundary } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { getSwapRefreshIntervalMs } from '../../src/ecosystems/evm/config/quote-lifetime';
import { BSC_FAST_ROUTE_ABI } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/bsc-fast-routes/abi';

const isolatedReaders = new WeakMap<AggregatorClient, BscLegacyRouteReader>();
function bscLegacyFastRoutes(request: Parameters<typeof readFastRoutes>[0], client: AggregatorClient, options: BscLegacyFastRouteOptions) {
  let reader = options.reader ?? isolatedReaders.get(client);
  if (!reader) { reader = createBscLegacyRouteReader();isolatedReaders.set(client, reader); }
  return readFastRoutes(request, client, { ...options, reader });
}

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const hash = `0x${'0'.repeat(64)}` as Hex;
const request = createDiscoveryRequest(56, a(1), a(2));
const context = { recipient: a(99), finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 };
const deployment = getAggregatorDeployment(56)!;

describe('isolated legacy quote ABI', () => {
  it.each([
    ['quoteBestExactInputV7', false, false], ['quoteBestExactOutputV7', true, false],
    ['quoteChildExactInputV7', false, true], ['quoteChildExactOutputV7', true, true],
  ] as const)('preserves deployed calldata for %s', (functionName, exactOutput, child) => {
    const request = { tokenIn: a(1), tokenOut: a(2), amountIn: 100n, amountOut: 100n, slippageBps: 100 };
    const hints = [{ childToken: a(1), router: a(3), baseTokens: [a(2)] }];
    const args = child ? [request, hints] as const : [request] as const;
    const data = encodeFunctionData({ abi: BSC_FAST_ROUTE_ABI, functionName, args });
    expect(data).toBe(encodeFunctionData({ abi: ABI, functionName, args }));
    expect(decodeFunctionData({ abi: ABI, data }).args?.[0]).toEqual({
      tokenIn: a(1), tokenOut: a(2), [exactOutput ? 'amountOut' : 'amountIn']: 100n, slippageBps: 100,
    });
  });
});
const options = { amount: 100n, exactOutput: false, current: () => true, context };
const route = (legs: RouteFiOnchainRouteLeg[]): RouteFiOnchainRoute => ({ legs, poolHopCount: legs.reduce((n, leg) => n + leg.poolHops, 0), routeHash: hash });
function poolLeg(input = a(1), output = a(2), protocolType: 0 | 1 = 0): RouteFiOnchainRouteLeg {
  const source = protocolType === 0 ? request.v2Sources[1] : request.v3Sources[1], factory = source.factory;
  const pool = protocolType === 0 ? computeV2PoolAddress(factory, input, output, PROFILE.initCodeHashes[factory])
    : computeV3PoolAddress(factory, input, output, 100, PROFILE.initCodeHashes[factory], request.v3Sources[1].poolDeployer);
  return { protocolType, venueKey: hash, adapter: a(80), tokenIn: input, tokenOut: output, pool,
    fee: protocolType === 0 ? 25 : 100, adapterData: '0x', poolHops: 1 };
}
function plan(mainRoute: RouteFiOnchainRoute): UnifiedExecutionPlan {
  return { mainRoute, feeRoute: route([{ ...poolLeg(), pool: a(666) }]), feeAnchor: a(77), feeSettlement: a(78),
    sourceFeeAmount: 987n, expectedUserAmountOut: 999_999n, userAmountOutMin: 0n, expectedSettledFee: 888n,
    feeAmountOutMin: 0n, behaviorFlags: 999n, planHash: hash };
}
function boundary(input: Address, output: Address): Boundary {
  return { ...EMPTY_BOUNDARY, enabled: true, internalMarket: true, tokenIn: input, tokenOut: output, adapter: a(90), data: '0x1234' };
}
function clientFor(result: UnifiedExecutionPlan = plan(route([poolLeg()])), exactOutput = false) {
  const call = vi.fn(async (_args: { data: Hex }) => ({ data: encodeFunctionResult({ abi: ABI,
    functionName: exactOutput ? 'quoteBestExactOutputV7' : 'quoteBestExactInputV7', result: [true,
      exactOutput ? { executionPlan: result, requiredAmountIn: 12345n, maxAmountIn: 55555n, planHash: hash } : result, hash] }) }));
  const client = { deployment, rpc: { call } } as unknown as AggregatorClient;
  return { client, call };
}
const UNI_POOL = parseAbiParameters('(bytes32 poolId,bytes32 venueKey,address poolManager,address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks,bytes hookData,bytes32 hookDataHash,bool quoteEnabled,bool swapEnabled,uint8 hookStatus,bytes extraData),bool');
const INFINITY_POOL = parseAbiParameters('(bytes32 poolId,bytes32 venueKey,address poolManager,address currency0,address currency1,address hooks,uint24 fee,int24 tickSpacing,bytes32 parameters,bytes hookData,bytes32 hookDataHash,bool quoteEnabled,bool swapEnabled,uint8 hookStatus,bytes extraData),bool');
function managerLeg(infinity = false, reverse = false, native = false): RouteFiOnchainRouteLeg {
  const key = { currency0: native ? a(0) : a(1), currency1: a(2), hooks: a(77), fee: 500, tickSpacing: 10 };
  const poolManager = infinity ? request.infinitySources![0].manager : request.v4Sources[0].manager;
  const parameters = `0x${'0'.repeat(58)}0a0000` as Hex;
  const poolId = infinity ? computeInfinityPoolId({ ...key, poolManager, parameters }) : computeV4PoolId(key);
  const metadata = { ...key, poolId, venueKey: hash, poolManager, hookData: '0x' as Hex, hookDataHash: keccak256('0x'),
    quoteEnabled: true, swapEnabled: true, hookStatus: 0, extraData: '0x' as Hex };
  return { protocolType: infinity ? 2 : 4, venueKey: hash, adapter: a(80), tokenIn: reverse ? a(2) : native ? request.wrappedNative : a(1),
    tokenOut: reverse ? native ? request.wrappedNative : a(1) : a(2), pool: a(0), fee: 500, poolHops: 1,
    adapterData: infinity ? encodeAbiParameters(INFINITY_POOL, [{ ...metadata, parameters }, !reverse]) : encodeAbiParameters(UNI_POOL, [metadata, !reverse]) };
}

describe('BSC old route identities with current execution', () => {
  it('converts V2/V3 pool identities and discards every old fee and amount field', async () => {
    for (const protocol of [0, 1] as const) {
      const f = clientFor(plan(route([poolLeg(a(1), a(2), protocol)])));
      const stage = await bscLegacyFastRoutes(request, f.client, options);
      expect(stage).toMatchObject({ kind: 'known-pools', currencyPaths: [[a(1), a(2)]], pools: [{ protocol, sourceIndex: 1n }] });
      expect(stage).not.toHaveProperty('expectedUserAmountOut');expect(stage).not.toHaveProperty('feeRoute');
      expect(stage!.pools).toHaveLength(1);
      const decoded = decodeFunctionData({ abi: ABI, data: f.call.mock.calls[0][0].data });
      expect(decoded.functionName).toBe('quoteBestExactInputV7');expect(decoded.args).toEqual([{ tokenIn: a(1), tokenOut: a(2), amountIn: 100n, slippageBps: 100 }]);
      expect(f.call.mock.calls[0][0]).toMatchObject({ to: BSC_UNIFIED_V7_PROFILE.quoteFacade, gas: 55_000_000n, batch: false });
      const current = enumerateCompleteRoutes({ candidates: stage!, bindings: bindCandidatePools(stage!.pools, deployment, { context }),
        amount: 100n, context, largestPoolIds: [], depthFiltered: false }, { allInteriorPools: true });
      expect(current).toHaveLength(1);expect(current[0][0].adapter).not.toBe(a(80));
    }
  });
  it('uses the independent EO selector and unwraps its execution plan without accepting input limits', async () => {
    const f = clientFor(undefined, true), stage = await bscLegacyFastRoutes(request, f.client, { ...options, exactOutput: true });
    expect(stage!.pools).toHaveLength(1);expect(stage).not.toHaveProperty('requiredAmountIn');expect(stage).not.toHaveProperty('maxAmountIn');
    const decoded = decodeFunctionData({ abi: ABI, data: f.call.mock.calls[0][0].data });
    expect(decoded.functionName).toBe('quoteBestExactOutputV7');expect(decoded.args).toEqual([{ tokenIn: a(1), tokenOut: a(2), amountOut: 100n, slippageBps: 100 }]);
  });
  it.each([false, true])('converts full manager keys and native directions for Infinity=%s', (infinity) => {
    for (const reverse of [false, true]) for (const native of [false, true]) {
      const leg = managerLeg(infinity, reverse, native), req = { ...request, tokenIn: leg.tokenIn, tokenOut: leg.tokenOut };
      const stage = bscLegacyRouteCandidates(req, route([leg]));
      expect(stage!.pools[0]).toMatchObject({ protocol: infinity ? 4 : 2, key: { currency0: native ? a(0) : a(1), currency1: a(2), hooks: a(77) } });
      expect(stage!.currencyPaths).toEqual([[leg.tokenIn.toLowerCase(), leg.tokenOut.toLowerCase()]]);
      if (infinity) expect(stage!.pools[0].infinityKey!.parameters).toBe(`0x${'0'.repeat(58)}0a0000`);
    }
  });
  it('rejects malformed, unconfigured, discontinuous, looping and overlong main routes', () => {
    for (const legs of [[{ ...poolLeg(), pool: a(666) }], [{ ...poolLeg(), protocolType: 7 }], [{ ...poolLeg(), poolHops: 2 }],
      [poolLeg(a(3), a(2))], [poolLeg(a(1), a(3)), poolLeg(a(1), a(2))],
      [poolLeg(a(1), a(3)), poolLeg(a(3), a(1)), poolLeg(a(1), a(2))], [{ ...managerLeg(), adapterData: '0x1234' as Hex }]]) {
      expect(bscLegacyRouteCandidates(request, route(legs))).toBeUndefined();
    }
    expect(bscLegacyRouteCandidates({ ...request, maxHops: 1n }, route([poolLeg(a(1), a(3)), poolLeg(a(3), a(2))]))).toBeUndefined();
    expect(bscLegacyRouteCandidates(request, { ...route([poolLeg()]), poolHopCount: 2 })).toBeUndefined();
  });
  it('validates manager id, direction and current Hook data instead of silently changing a variant', () => {
    const leg = managerLeg(), [metadata] = decodeAbiParameters(UNI_POOL, leg.adapterData);
    for (const updated of [{ ...metadata, poolId: hash }, { ...metadata, poolManager: a(66) },
      { ...metadata, hookData: '0x1234' as Hex, hookDataHash: keccak256('0x1234') }, { ...metadata, quoteEnabled: false }]) {
      expect(bscLegacyRouteCandidates(request, route([{ ...leg, adapterData: encodeAbiParameters(UNI_POOL, [updated, true]) }]))).toBeUndefined();
    }
    expect(bscLegacyRouteCandidates(request, route([{ ...leg, adapterData: encodeAbiParameters(UNI_POOL, [metadata, false]) }]))).toBeUndefined();
  });
  it('keeps child router hints optional and applies only to the queried bridge endpoints', async () => {
    const f = clientFor(), hints = [{ childToken: a(1), router: BSC_UNIFIED_V7_PROFILE.childRouter, baseTokens: [a(2)] },
      { childToken: a(66), router: a(99), baseTokens: [a(2)] }];
    const stage = await bscLegacyFastRoutes(request, f.client, { ...options, childHints: hints });expect(stage!.pools).toHaveLength(1);
    const decoded = decodeFunctionData({ abi: ABI, data: f.call.mock.calls[0][0].data });
    expect(decoded.functionName).toBe('quoteChildExactInputV7');expect(decoded.args![1]).toEqual([hints[0]]);
  });
  it.each([false, true])('reads only the amount-dependent current boundary before old discovery for EO=%s', async (exactOutput) => {
    const first = boundary(a(10), a(1)), last = boundary(a(2), a(11));
    const f = clientFor(undefined, exactOutput), oldResponse = await f.call({ data: '0x' });f.call.mockClear();
    f.call.mockResolvedValueOnce({ data: encodeFunctionResult({ abi: V2_ADAPTER_ABI, functionName: exactOutput ? 'quoteExactOutput' : 'quoteExactInput',
      result: { amountInSpent: 456n, amountOutReceived: 234n, refunds: [] } }) }).mockResolvedValueOnce(oldResponse);
    const stage = await bscLegacyFastRoutes({ ...request, tokenIn: a(10), tokenOut: a(11) }, f.client,
      { ...options, exactOutput, boundaries: { first, last } });
    expect(stage).toMatchObject({ first, last, currencyPaths: [[a(1), a(2)]] });expect(f.call).toHaveBeenCalledTimes(2);
    const currentBoundary = decodeFunctionData({ abi: V2_ADAPTER_ABI, data: f.call.mock.calls[0][0].data });
    const segment = currentBoundary.args![0] as { tokens: readonly Address[]; recipient: Address };
    expect(segment.tokens.map((token) => token.toLowerCase())).toEqual(exactOutput ? [a(2), a(11)] : [a(10), a(1)]);
    expect(segment.recipient.toLowerCase()).toBe((exactOutput ? context.recipient : deployment.contracts.SwapExecutor).toLowerCase());
    const quoted = decodeFunctionData({ abi: ABI, data: f.call.mock.calls[1][0].data });
    expect(quoted.args![0]).toMatchObject(exactOutput ? { amountOut: 456n } : { amountIn: 234n });
  });
  it('skips the old RPC when fixed legs share a bridge currency and preserves both current legs', async () => {
    const f = clientFor(), first = boundary(a(10), a(1)), last = boundary(a(1), a(11));
    const stage = await bscLegacyFastRoutes({ ...request, tokenIn: a(10), tokenOut: a(11) }, f.client, { ...options, boundaries: { first, last } });
    expect(f.call).not.toHaveBeenCalled();expect(stage!.pools).toEqual([]);expect(stage!.currencyPaths).toEqual([[a(1)]]);
    const routes = enumerateCompleteRoutes({ candidates: stage!, bindings: [], amount: 100n, context, largestPoolIds: [], depthFiltered: false });
    expect(routes).toHaveLength(1);expect(routes[0].map((leg) => leg.adapter)).toEqual([a(90), a(90)]);
  });
  it('binds a noninternal fixed pool to its current adapter and encodes its current hop data', async () => {
    const input = a(10), leg = poolLeg(input, a(1));
    const pool = bscLegacyRouteCandidates({ ...request, tokenIn: input, tokenOut: a(1) }, route([leg]))!.pools[0];
    const first = { ...EMPTY_BOUNDARY, enabled: true, tokenIn: input, tokenOut: a(1), pool };
    const f = clientFor(), oldResponse = await f.call({ data: '0x' });f.call.mockClear();
    f.call.mockResolvedValueOnce({ data: encodeFunctionResult({ abi: V2_ADAPTER_ABI, functionName: 'quoteExactInput',
      result: { amountInSpent: 100n, amountOutReceived: 345n, refunds: [] } }) }).mockResolvedValueOnce(oldResponse);
    const stage = await bscLegacyFastRoutes({ ...request, tokenIn: input }, f.client, { ...options, boundaries: { first } });
    expect(stage!.pools).toHaveLength(2);expect(f.call.mock.calls[0][0]).toMatchObject({ to: deployment.sourceAdapters![pool.source] });
    const decoded = decodeFunctionData({ abi: V2_ADAPTER_ABI, data: f.call.mock.calls[0][0].data });
    expect(decoded.args![0]).toMatchObject({ hopData: [encodeAbiParameters(parseAbiParameters('address'), [pool.pool])] });
  });
  it('converts an explicit old native wrap without creating another pool hop', () => {
    const wrap = { ...poolLeg(), protocolType: 5, tokenIn: a(0), tokenOut: request.wrappedNative, pool: a(0), poolHops: 0 };
    const main = route([wrap, poolLeg(request.wrappedNative, a(2))]);
    const stage = bscLegacyRouteCandidates({ ...request, tokenIn: a(0) }, main)!;
    expect(stage.pools).toHaveLength(1);expect(stage.currencyPaths).toEqual([[request.wrappedNative.toLowerCase(), a(2)]]);
    expect(bscLegacyRouteCandidates({ ...request, tokenIn: a(0) }, route([{ ...wrap, tokenOut: a(0) }, poolLeg(request.wrappedNative, a(2))]))).toBeUndefined();
  });
  it('skips unnecessary boundary reads and reuses an already known bridge amount', async () => {
    for (const exactOutput of [false, true]) {
      const f = clientFor(undefined, exactOutput), fixed = exactOutput ? { first: boundary(a(10), a(1)) } : { last: boundary(a(2), a(11)) };
      await bscLegacyFastRoutes({ ...request, tokenIn: exactOutput ? a(10) : a(1), tokenOut: exactOutput ? a(2) : a(11) }, f.client,
        { ...options, exactOutput, boundaries: fixed });expect(f.call).toHaveBeenCalledOnce();
    }
    const f = clientFor();await bscLegacyFastRoutes({ ...request, tokenIn: a(10) }, f.client,
      { ...options, boundaries: { first: boundary(a(10), a(1)) }, bridgeAmount: 123n });
    expect(f.call).toHaveBeenCalledOnce();expect(decodeFunctionData({ abi: ABI, data: f.call.mock.calls[0][0].data }).args![0]).toMatchObject({ amountIn: 123n });
  });
  it('preserves current final-transfer rounding and Executor recipient for the EO output boundary', async () => {
    const f = clientFor(undefined, true), oldResponse = await f.call({ data: '0x' });f.call.mockClear();
    f.call.mockResolvedValueOnce({ data: encodeFunctionResult({ abi: V2_ADAPTER_ABI, functionName: 'quoteExactOutput',
      result: { amountInSpent: 234n, amountOutReceived: 112n, refunds: [] } }) }).mockResolvedValueOnce(oldResponse);
    const stage = await bscLegacyFastRoutes({ ...request, tokenOut: a(11) }, f.client,
      { ...options, exactOutput: true, amount: 101n, context: { ...context, finalTransferBps: 1000 }, boundaries: { last: boundary(a(2), a(11)) } });
    expect(stage!.pools).toHaveLength(1);
    const decoded = decodeFunctionData({ abi: V2_ADAPTER_ABI, data: f.call.mock.calls[0][0].data });
    expect((decoded.args![0] as { recipient: Address }).recipient.toLowerCase()).toBe(deployment.contracts.SwapExecutor.toLowerCase());
    expect(decoded.args![1]).toBe(113n);
  });
  it('isolates old failure while preserving cancellation and chain boundaries', async () => {
    const f = clientFor();f.call.mockRejectedValueOnce(new Error('V3QuoteInconclusive'));
    expect(await bscLegacyFastRoutes(request, f.client, options)).toBeUndefined();expect(f.call).toHaveBeenCalledOnce();
    const other = clientFor(), otherClient = { ...other.client, deployment: { ...deployment, chainId: 1 } } as AggregatorClient;
    expect(await bscLegacyFastRoutes(request, otherClient, options)).toBeUndefined();expect(other.call).not.toHaveBeenCalled();
    await expect(bscLegacyFastRoutes(request, f.client, { ...options, current: () => false })).rejects.toMatchObject({ name: 'AbortError' });
    const abort = new AbortController();abort.abort();await expect(bscLegacyFastRoutes(request, f.client, { ...options, signal: abort.signal })).rejects.toMatchObject({ name: 'AbortError' });
    const late = clientFor();let current = true;late.call.mockImplementationOnce(async () => { current = false;throw new Error('late failure'); });
    await expect(bscLegacyFastRoutes(request, late.client, { ...options, current: () => current })).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('returns no fast route for old ok=false, malformed response or failed boundary without retrying', async () => {
    for (const response of [{ data: encodeFunctionResult({ abi: ABI, functionName: 'quoteBestExactInputV7', result: [false, plan(route([])), hash] }) },
      { data: '0x1234' as Hex }]) {
      const f = clientFor();f.call.mockResolvedValueOnce(response);
      expect(await bscLegacyFastRoutes(request, f.client, options)).toBeUndefined();expect(f.call).toHaveBeenCalledOnce();
    }
    const f = clientFor();f.call.mockRejectedValueOnce(new Error('boundary unavailable'));
    expect(await bscLegacyFastRoutes({ ...request, tokenIn: a(10) }, f.client,
      { ...options, boundaries: { first: boundary(a(10), a(1)) } })).toBeUndefined();expect(f.call).toHaveBeenCalledOnce();
  });
});

describe('BSC old main-route hint sharing', () => {
  const readRequest = (client: AggregatorClient, amount = 100n, account?: Address) => ({ client, abi: ABI, functionName: 'quoteBestExactInputV7', account,
    data: encodeFunctionData({ abi: ABI, functionName: 'quoteBestExactInputV7', args: [{ tokenIn: a(1), tokenOut: a(2), amountIn: amount, slippageBps: 100 }] }) });
  it('shares in-flight work and cached identities while each consumer keeps cancellation independent', async () => {
    const reader = createBscLegacyRouteReader(), f = clientFor(), response = await f.call({ data: '0x' });f.call.mockClear();
    let finish!: (value: typeof response) => void;
    f.call.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const abort = new AbortController();
    const cancelled = readFastRoutes(request, f.client, { ...options, reader, signal: abort.signal });
    const live = readFastRoutes(request, f.client, { ...options, reader });
    await vi.waitFor(() => expect(f.call).toHaveBeenCalledOnce());abort.abort();finish(response);
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });expect((await live)!.pools).toHaveLength(1);
    expect((await reader(readRequest(f.client)))!.legs).toHaveLength(1);expect(f.call).toHaveBeenCalledOnce();
    expect(await reader(readRequest(f.client))).not.toHaveProperty('expectedUserAmountOut');
  });
  it('keeps the original request time instead of extending freshness on a cache hit or late completion', async () => {
    vi.useFakeTimers();vi.setSystemTime(100_000);
    try {
      const reader = createBscLegacyRouteReader(), f = clientFor(), input = readRequest(f.client), ttl = getSwapRefreshIntervalMs(56, 'quote');
      await reader(input);vi.advanceTimersByTime(ttl - 1);await reader(input);expect(f.call).toHaveBeenCalledOnce();
      vi.advanceTimersByTime(1);await reader(input);expect(f.call).toHaveBeenCalledTimes(2);
      const late = clientFor(), response = await late.call({ data: '0x' });late.call.mockClear();
      let finish!: (value: typeof response) => void;late.call.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
      const pending = reader(readRequest(late.client, 777n));vi.advanceTimersByTime(ttl);finish(response);await pending;
      await reader(readRequest(late.client, 777n));expect(late.call).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });
  it('separates amount and account identities, bounds the cache to 48, and never caches failures', async () => {
    const reader = createBscLegacyRouteReader(), f = clientFor();
    await reader(readRequest(f.client));await reader(readRequest(f.client, 100n, a(90)));
    await reader(readRequest(f.client, 100n, a(91)));await reader(readRequest(f.client, 101n));expect(f.call).toHaveBeenCalledTimes(4);
    for (let amount = 102n; amount <= 148n; amount++) await reader(readRequest(f.client, amount));
    const calls = f.call.mock.calls.length;await reader(readRequest(f.client));expect(f.call).toHaveBeenCalledTimes(calls + 1);
    const failed = clientFor();failed.call.mockRejectedValueOnce(new Error('RPC unavailable'));
    await expect(reader(readRequest(failed.client, 999n))).rejects.toThrow('RPC unavailable');
    expect((await reader(readRequest(failed.client, 999n)))!.legs).toHaveLength(1);expect(failed.call).toHaveBeenCalledTimes(2);
    const denied = clientFor();denied.call.mockResolvedValueOnce({ data: encodeFunctionResult({ abi: ABI, functionName: 'quoteBestExactInputV7', result: [false, plan(route([])), hash] }) });
    expect(await reader(readRequest(denied.client, 1000n))).toBeUndefined();await reader(readRequest(denied.client, 1000n));expect(denied.call).toHaveBeenCalledTimes(2);
  });
});

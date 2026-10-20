import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { encodeAbiParameters, encodeErrorResult, encodeFunctionResult, getAddress, parseAbi, parseAbiParameters, type Address } from 'viem';
import { FAILED_LEG_ABI, FAILED_LEG_TTL_MS, FailedLegNoRouteError, FailedLegRecoveryError, clearFailedLegsForTests, excludeFailedLegs,
  failedLegScope, hasBlockedPlan, isBlockedLeg, recordFailedLeg } from '../../src/ecosystems/evm/domains/swap-aggregator/failed-legs';
import { AggregatorQuoteSource } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-source';
import { AggregatorClient, type AggregatorRpc } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { getAggregatorProfile } from '../../src/ecosystems/evm/domains/swap-aggregator/config/profiles';
import { PATH_QUOTER_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/PathQuoter';
import { clearAggregatorRouteMemoryForTests } from '../../src/ecosystems/evm/domains/swap-aggregator/route-cache';
import { resolveAggregatorContractError } from '../../src/ecosystems/evm/domains/swap-aggregator/contract-error';
import { buildAggregatorFinalQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/final-quote';
import { submit, describeError } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator';
import type { TradeExecutionContext } from '../../src/ecosystems/evm/features/swap/modes/execution';
import { OnchainSubmitPrecheckError } from '../../src/ecosystems/evm/domains/wallet/onchain-submit-precheck';
import type { CandidateQuoteGroup, LayeredCandidates } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { AGGREGATOR_SOURCE_ID, type AggregatorDeployment, type KnownPoolRoutes, type QuoteLeg, type RawAggregatorQuote, type RouteQuote, type RoutesResult } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import type { BuildTradeInput } from '../../src/ecosystems/evm/domains/trading/trade-adapter';
import { createRouteEdges } from '../../src/ecosystems/evm/domains/swap-aggregator/route-enumeration';
import { getChain } from '../../src/ecosystems/evm/config/chains';
import { setLocale, setLocaleMessagesForTests } from '../../src/shared/i18n';
import { zhCNEvm } from '../../src/shared/i18n/locales/zh-CN-evm';

const addr = (n: number) => getAddress(`0x${n.toString(16).padStart(40, '0')}` as Address);
const deployment: AggregatorDeployment = { chainId: 56, revision: 'failed-leg-test', contracts: {
  SwapExecutor: addr(1), CandidatePools: addr(2), PathQuoter: addr(3), FixedRouteQuoter: addr(4), UniswapV2Adapter: addr(5),
} };
const context: QuoteRequestContext = { chainId: 56, account: addr(20),
  inputToken: { chainId: 56, address: addr(10), decimals: 18, symbol: 'A' },
  outputToken: { chainId: 56, address: addr(11), decimals: 18, symbol: 'B' },
  payAmount: '10', receiveAmount: '', quoteSide: 'exactIn', slippageBps: 100, feeMode: 'FROM_INPUT' };
const leg: QuoteLeg = { tokenIn: addr(10), tokenOut: addr(11), adapter: addr(5), protocol: 0,
  data: encodeAbiParameters(parseAbiParameters('address'), [addr(30)]), context: '0x' };
const alternative: QuoteLeg = { ...leg, data: encodeAbiParameters(parseAbiParameters('address'), [addr(31)]) };
const amount = 10n * 10n ** 18n;
const plan = (l: QuoteLeg) => ({ feeNode: 0n, segments: [{ amountInMax: amount, fundingAmount: amount, amountOut: amount * 2n,
  segment: { adapter: l.adapter, params: { tokens: [l.tokenIn, l.tokenOut], hopData: [l.data], recipient: addr(20), context: '0x' as const } } }] });
const quote: RouteQuote = { plan: plan(leg), amountIn: amount, amountOut: amount * 2n, feeToken: addr(10), feeAmount: 0n };
function raw(): RawAggregatorQuote {
  return { kind: 'swap-aggregator-v1', deployment, context, quote, quoteContext: { recipient: addr(20), finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 },
    request: { tokenIn: addr(10), tokenOut: addr(11), amount, limit: 1n, recipient: addr(20), plan: quote.plan },
    createdAt: Date.now(), routeHash: `0x${'00'.repeat(32)}`, evaluationComplete: true, prunedByK: false, liquidityFiltered: false, depthFiltered: false };
}
const original = encodeErrorResult({ abi: parseAbi(['error Error(string)']), errorName: 'Error', args: ['Pancake: TRANSFER_FAILED'] });
const failure = (pool = addr(30), reason = original) => ({ data: encodeErrorResult({ abi: FAILED_LEG_ABI, errorName: 'LegExecutionFailed',
  args: [leg.adapter, pool, leg.tokenIn, leg.tokenOut, reason] }) });
const precheck = () => new OnchainSubmitPrecheckError('estimate-gas', 'EVM_ESTIMATE_GAS_FAILED', failure(), { to: deployment.contracts.SwapExecutor, data: '0x1234' });
const group: CandidateQuoteGroup = { id: 'pair', revision: '1', legs: [leg, alternative],
  group: { currencies: [leg.tokenIn, leg.tokenOut], roots: [0n, 1n], nodes: [{ leg: 0n, next: [] }, { leg: 1n, next: [] }] } };
const knownPools = (pool = addr(30)): KnownPoolRoutes => ({
  kind: 'known-pools', tokenIn: leg.tokenIn, tokenOut: leg.tokenOut, wrappedNative: addr(40),
  maxHops: 4n, first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY,
  pools: [{ protocol: 0, pool, source: getAggregatorProfile(56).sources.v2Sources[0].factory, reader: addr(0), sourceIndex: 0n,
    key: { currency0: leg.tokenIn, currency1: leg.tokenOut, fee: 0, tickSpacing: 0, hooks: addr(0) } }],
});
beforeEach(() => { clearFailedLegsForTests(); clearAggregatorRouteMemoryForTests(); });
afterEach(() => { vi.useRealTimers();setLocale('en-US'); });

it('server quote precheck errors do not create a failed-leg exclusion or trigger recovery', async () => {
  const r={...raw(),serverQuote:true},error=precheck(),execute=vi.fn().mockRejectedValue(error);
  await expect(submit({quote:{sourceId:AGGREGATOR_SOURCE_ID,raw:r},execute} as unknown as TradeExecutionContext)).rejects.toBe(error);
  expect(execute).toHaveBeenCalledOnce();
  expect(hasBlockedPlan(r.request.plan,failedLegScope(r))).toBe(false);
  expect(describeError(error).message).not.toContain('Looking for another');
});

it('server quote precheck errors do not create a failed-leg exclusion or trigger recovery', async () => {
  const r={...raw(),serverQuote:true},error=precheck(),execute=vi.fn().mockRejectedValue(error);
  await expect(submit({quote:{sourceId:AGGREGATOR_SOURCE_ID,raw:r},execute} as unknown as TradeExecutionContext)).rejects.toBe(error);
  expect(execute).toHaveBeenCalledOnce();
  expect(hasBlockedPlan(r.request.plan,failedLegScope(r))).toBe(false);
  expect(describeError(error).message).not.toContain('Looking for another');
});

it('scopes a confirmed failure to its exact pool/direction, account, recipient, amount and deployment, then expires', () => {
  vi.useFakeTimers();
  const r = raw(), scope = failedLegScope(r);
  expect(recordFailedLeg(precheck(), r)).toBe(true);
  expect(hasBlockedPlan(r.request.plan, scope)).toBe(true);
  expect(isBlockedLeg(leg, scope)).toBe(true);
  expect(isBlockedLeg(alternative, scope)).toBe(false);
  expect(isBlockedLeg({ ...leg, tokenIn: leg.tokenOut, tokenOut: leg.tokenIn }, scope)).toBe(false);
  for (const changed of [{ account: addr(21) }, { recipient: addr(21) }, { amount: 1n }, { exactOutput: true },
    { deployment: { ...deployment, chainId: 1 } }, { deployment: { ...deployment, revision: 'next' } }]) {
    expect(isBlockedLeg(leg, { ...scope, ...changed })).toBe(false);
  }
  vi.advanceTimersByTime(FAILED_LEG_TTL_MS);
  expect(isBlockedLeg(leg, scope)).toBe(false);
});

it('does not guess a leg from raw revert text, empty/OOG errors or an identity outside the submitted plan', () => {
  for (const error of [failure(addr(32)), failure(addr(30), '0x'), { data: original }, Error('Pancake: TRANSFER_FAILED'), Error('429')]) {
    expect(recordFailedLeg(error, raw())).toBe(false);
  }
  expect(resolveAggregatorContractError(failure())?.code).toBe('SAFE_ERC20_TRANSFER');
});

it('removes dead continuations without turning their prefix into a valid terminal route', () => {
  recordFailedLeg(precheck(), raw());
  const prefix = { ...leg, tokenIn: addr(12), tokenOut: leg.tokenIn, data: alternative.data };
  const dag = { ...group, legs: [prefix, leg, alternative], group: { currencies: [addr(12), leg.tokenIn, leg.tokenOut],
    roots: [0n, 1n], nodes: [{ leg: 0n, next: [2n] }, { leg: 0n, next: [2n, 3n] }, { leg: 1n, next: [] }, { leg: 2n, next: [] }] } };
  const filtered = excludeFailedLegs([dag], failedLegScope(raw()));
  expect(filtered[0].group).toEqual({ ...dag.group, roots: [0n], nodes: [{ leg: 0n, next: [1n] }, { leg: 1n, next: [] }] });
  expect(filtered[0].legs).toEqual([prefix, alternative]);
  expect(excludeFailedLegs([{ ...group, group: { ...group.group, roots: [0n], nodes: [{ leg: 0n, next: [] }] } }], failedLegScope(raw()))).toEqual([]);
});

it('excludes a directed pool before local route ranking while retaining its reverse and another pool', () => {
  recordFailedLeg(precheck(), raw());
  const edges = createRouteEdges({ candidates: { tokenIn: leg.tokenIn, tokenOut: leg.tokenOut, wrappedNative: addr(0),
    maxHops: 4n, first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY,
    pools: [30, 31].map((n) => ({ protocol: 0, pool: addr(n), source: addr(90), reader: addr(0), sourceIndex: 0n,
      key: { currency0: leg.tokenIn, currency1: leg.tokenOut, fee: 0, tickSpacing: 0, hooks: addr(0) } })) },
    bindings: [30, 31].map(() => ({ adapter: leg.adapter, forwardHookData: '0x', reverseHookData: '0x', forwardContext: '0x', reverseContext: '0x' })),
    amount, largestPoolIds: [], depthFiltered: false, context: raw().quoteContext, allowLeg: (l) => !isBlockedLeg(l, failedLegScope(raw())) });
  expect(edges.map((e) => [e.leg.data, e.leg.tokenIn])).toEqual([
    [leg.data, leg.tokenOut], [alternative.data, leg.tokenIn], [alternative.data, leg.tokenOut],
  ]);
});

it('only records failures from a user submit precheck and requests quote recovery, never submits again', async () => {
  const execute = vi.fn().mockRejectedValue(precheck());
  const input = { quote: { sourceId: AGGREGATOR_SOURCE_ID, raw: raw() }, execute } as unknown as TradeExecutionContext;
  const error = await submit(input).catch((error) => error);
  expect(error).toBeInstanceOf(FailedLegRecoveryError);
  setLocaleMessagesForTests('zh-CN', zhCNEvm);setLocale('zh-CN');
  expect(describeError(error)).toMatchObject({ recovery: 'quote', preflightFailed: false,
    message: 'A→B交易路径无法交易，已临时排除，正在寻找其他可用路径。请等待并确认新报价后再发起交易。' });
  expect(execute).toHaveBeenCalledOnce();
  expect(hasBlockedPlan(quote.plan, failedLegScope(raw()))).toBe(true);
  clearFailedLegsForTests();
  for (const error of [failure(), new OnchainSubmitPrecheckError('gas-price', 'EVM_GAS_PRICE_UNAVAILABLE', failure()),
    new OnchainSubmitPrecheckError('estimate-gas', 'EVM_ESTIMATE_GAS_FAILED', failure(), { to: context.inputToken.address, data: '0x095ea7b3' }),
    Object.assign(Error('User rejected'), { code: 4001 }), new OnchainSubmitPrecheckError('estimate-gas', 'EVM_ESTIMATE_GAS_FAILED', { data: original })]) {
    execute.mockRejectedValueOnce(error);
    await expect(submit(input)).rejects.toBe(error);
    expect(hasBlockedPlan(quote.plan, failedLegScope(raw()))).toBe(false);
  }
});

it('snapshots the submitted multi-hop path using token symbols without querying metadata', () => {
  const r = raw(), wrapped = getChain(56).wrappedNative!.address;
  r.request.plan = { ...r.request.plan, segments: [{ ...r.request.plan.segments[0],
    segment: { ...r.request.plan.segments[0].segment, params: { ...r.request.plan.segments[0].segment.params,
      tokens: [context.inputToken.address, wrapped, context.outputToken.address], hopData: [leg.data, alternative.data] } } }] };
  const error = new FailedLegRecoveryError(r);
  r.request.plan = plan(alternative);
  expect(error.path).toBe('A→WBNB→B');
  expect(describeError(error).message).toContain('A→WBNB→B');
});

it('rejects a second click on an already excluded cached plan before allowance or execution RPC', async () => {
  recordFailedLeg(precheck(), raw());
  await expect(buildAggregatorFinalQuote({ quote: { sourceId: AGGREGATOR_SOURCE_ID, raw: raw() } } as unknown as BuildTradeInput))
    .rejects.toBeInstanceOf(FailedLegRecoveryError);
});

it.each(['exactIn', 'exactOut'] as const)('filters fast/cached and layered %s routes but quotes an alternative in one search', async (quoteSide) => {
  const c = { ...context, quoteSide, receiveAmount: quoteSide === 'exactOut' ? '20' : '' };
  const r = raw(); r.context = c; r.request = { ...r.request, amount: quoteSide === 'exactOut' ? quote.amountOut : quote.amountIn };
  recordFailedLeg(precheck(), r);
  const stage: LayeredCandidates = { kind: 'layered', tokenIn: leg.tokenIn, tokenOut: leg.tokenOut, wrappedNative: addr(40),
    maxHops: 4n, first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY, pools: [], groups: [group], sourcesComplete: true };
  const result = { quote, status: 0, failures: [], evaluationComplete: true, prunedByK: false, liquidityFiltered: false, depthFiltered: false };
  const search = vi.fn(async (selected: LayeredCandidates) => {
    expect(selected.groups[0].group).toEqual({ ...group.group, roots: [0n], nodes: [{ leg: 0n, next: [] }] });
    expect(selected.groups[0].legs).toEqual([alternative]);
    return { ...result, quote: { ...quote, plan: plan(alternative) } };
  });
  const requote = vi.fn();
  const source = new AggregatorQuoteSource({ deployment: () => deployment, selectCandidates: vi.fn(),
    client: () => ({ search, requote }) as unknown as AggregatorClient,
    candidateStages: async function* () { yield { ...stage, kind: 'fast-quote' as const, result, quotedAt: Date.now() };yield stage; } });
  const onProgress = vi.fn(), found = await source.quote(c, { requestKey: 'blocked', onProgress });
  expect((found.raw as RawAggregatorQuote).quote.plan).toEqual(plan(alternative));
  expect(search).toHaveBeenCalledOnce();expect(requote).not.toHaveBeenCalled();
  for (const [progress] of onProgress.mock.calls) expect((progress.raw as RawAggregatorQuote).quote.plan).toEqual(plan(alternative));
});

it('reuses the completed candidate graph after a clicked failure, without another candidate request or fixed-route call', async () => {
  const stage: LayeredCandidates = { kind: 'layered', tokenIn: leg.tokenIn, tokenOut: leg.tokenOut, wrappedNative: addr(40),
    maxHops: 4n, first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY, pools: [], groups: [group], sourcesComplete: true };
  const result = { quote, status: 0, failures: [], evaluationComplete: true, prunedByK: false, liquidityFiltered: false, depthFiltered: false };
  const search = vi.fn(async (selected: LayeredCandidates) => ({ ...result, quote: { ...quote,
    plan: plan(selected.groups[0].legs[Number(selected.groups[0].group.nodes[0].leg)]) } }));
  const requote = vi.fn(), candidateRequest = vi.fn();
  const source = new AggregatorQuoteSource({ deployment: () => deployment, selectCandidates: vi.fn(),
    client: () => ({ search, requote }) as unknown as AggregatorClient,
    candidateStages: async function* (_request, _client, options) { candidateRequest();yield stage;options.onCoverage?.(true); } });
  const first = await source.quote(context, { requestKey: 'initial' });
  expect(recordFailedLeg(precheck(), first.raw as RawAggregatorQuote)).toBe(true);
  const second = await source.quote(context, { requestKey: 'recovery' });
  expect((second.raw as RawAggregatorQuote).quote.plan).toEqual(plan(alternative));
  expect(candidateRequest).toHaveBeenCalledOnce();expect(search).toHaveBeenCalledTimes(2);expect(requote).not.toHaveBeenCalled();
});

it('rejects a late quote started before the failed leg was recorded', async () => {
  let finish!: (value: unknown) => void;
  const search = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
  const stage: LayeredCandidates = { kind: 'layered', tokenIn: leg.tokenIn, tokenOut: leg.tokenOut, wrappedNative: addr(40),
    maxHops: 4n, first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY, pools: [], groups: [group], sourcesComplete: true };
  const source = new AggregatorQuoteSource({ deployment: () => deployment, selectCandidates: vi.fn(),
    client: () => ({ search }) as unknown as AggregatorClient, candidateStages: async function* () { yield stage; } });
  const onProgress = vi.fn(), pending = source.quote(context, { requestKey: 'late', onProgress });
  const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  await vi.waitFor(() => expect(search).toHaveBeenCalledOnce());
  recordFailedLeg(precheck(), raw());
  finish({ quote, status: 0, failures: [], evaluationComplete: true, prunedByK: false, liquidityFiltered: false, depthFiltered: false });
  await rejected;expect(onProgress).not.toHaveBeenCalled();
});

it.each([true, false])('does not quote an empty graph and distinguishes completed=%s recovery from missing sources', async (complete) => {
  recordFailedLeg(precheck(), raw());
  const search = vi.fn();
  const source = new AggregatorQuoteSource({ deployment: () => deployment, selectCandidates: vi.fn(),
    client: () => ({ search }) as unknown as AggregatorClient,
    candidateStages: async function* (_request, _client, options) {
      yield { kind: 'layered' as const, tokenIn: leg.tokenIn, tokenOut: leg.tokenOut, wrappedNative: addr(40),
        maxHops: 4n, first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY, pools: [],
        groups: [{ ...group, group: { ...group.group, roots: [0n], nodes: [{ leg: 0n, next: [] }] } }], sourcesComplete: true };
      options.onCoverage?.(complete);
    } });
  const error = await source.quote(context, { requestKey: 'no-alternative' }).catch((error) => error);
  setLocaleMessagesForTests('zh-CN', zhCNEvm);setLocale('zh-CN');
  expect(error instanceof FailedLegNoRouteError).toBe(complete);
  expect(describeError(error)).toMatchObject({ recovery: 'none', message: complete
    ? '已临时排除无法交易的路径，暂未找到其他可用路径。请稍后重试或调整兑换数量。' : '预览报价暂不可用，请重试。' });
  expect(search).not.toHaveBeenCalled();
});

it.each([
  ['exactIn', true], ['exactOut', true], ['exactIn', false], ['exactOut', false],
] as const)('handles a fully excluded fast pool graph in %s with source completion=%s', async (quoteSide, complete) => {
  const c = { ...context, quoteSide, receiveAmount: quoteSide === 'exactOut' ? '20' : '' };
  const r = raw();r.context = c;r.request = { ...r.request, amount: quoteSide === 'exactOut' ? quote.amountOut : amount };
  recordFailedLeg(precheck(), r);
  const call = vi.fn(), request = vi.fn();
  const client = new AggregatorClient(deployment, { call, request } as unknown as AggregatorRpc);
  const source = new AggregatorQuoteSource({ deployment: () => deployment, selectCandidates: vi.fn(), client: () => client,
    candidateStages: async function* (_request, _client, options) {
      yield knownPools();options.onCoverage?.(complete);
    } });
  const onProgress = vi.fn(), error = await source.quote(c, { requestKey: 'empty-fast-pools', onProgress }).catch((error) => error);
  setLocaleMessagesForTests('zh-CN', zhCNEvm);setLocale('zh-CN');
  expect(describeError(error)).toMatchObject({ recovery: 'none', message: complete
    ? '已临时排除无法交易的路径，暂未找到其他可用路径。请稍后重试或调整兑换数量。' : '预览报价暂不可用，请重试。' });
  expect(onProgress).not.toHaveBeenCalled();expect(call).not.toHaveBeenCalled();expect(request).not.toHaveBeenCalled();
});

it.each([true, false])('preserves an alternative RPC failure when excluded fast pools arrive first=%s', async (emptyFirst) => {
  recordFailedLeg(precheck(), raw());
  const timeout = Error('RPC timeout'), call = vi.fn().mockRejectedValue(timeout);
  const client = new AggregatorClient(deployment, { call } as unknown as AggregatorRpc);
  const source = new AggregatorQuoteSource({ deployment: () => deployment, selectCandidates: vi.fn(), client: () => client,
    candidateStages: async function* (_request, _client, options) {
      for (const pool of emptyFirst ? [30, 31] : [31, 30]) yield knownPools(addr(pool));
      options.onCoverage?.(true);
    } });
  await expect(source.quote(context, { requestKey: 'empty-fast-and-rpc-failure' })).rejects.toBe(timeout);
  expect(call).toHaveBeenCalledOnce();
});

it('quotes a later usable pool after an excluded fast pool without retaining an incomplete-search error', async () => {
  recordFailedLeg(precheck(), raw());
  const result: RoutesResult = { result: { quote: { ...quote, plan: plan(alternative) }, status: 0, failures: [],
    evaluationComplete: true, prunedByK: false, liquidityFiltered: false, depthFiltered: false },
    evaluated: 1n, done: true, retryRequired: false, gasUsed: 500_000n, feeConfigHash: `0x${'0'.repeat(64)}` };
  const call = vi.fn().mockResolvedValue({ data: encodeFunctionResult({ abi: PATH_QUOTER_ABI, functionName: 'quoteRoutesExactInput', result }) });
  const client = new AggregatorClient(deployment, { call } as unknown as AggregatorRpc);
  const source = new AggregatorQuoteSource({ deployment: () => deployment, selectCandidates: vi.fn(), client: () => client,
    candidateStages: async function* (_request, _client, options) {
      yield knownPools();yield knownPools(addr(31));options.onCoverage?.(true);
    } });
  const onProgress = vi.fn(), found = await source.quote(context, { requestKey: 'fast-pool-alternative', onProgress });
  expect((found.raw as RawAggregatorQuote).quote.plan).toEqual(plan(alternative));
  expect((found.raw as RawAggregatorQuote).evaluationComplete).toBe(true);
  for (const [progress] of onProgress.mock.calls) expect((progress.raw as RawAggregatorQuote).quote.plan).toEqual(plan(alternative));
  expect(call).toHaveBeenCalledOnce();
});

it('keeps searching while a later alternative is pending instead of reporting no route or republishing the failed plan', async () => {
  recordFailedLeg(precheck(), raw());
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  const stage: LayeredCandidates = { kind: 'layered', tokenIn: leg.tokenIn, tokenOut: leg.tokenOut, wrappedNative: addr(40),
    maxHops: 4n, first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY, pools: [], groups: [group], sourcesComplete: true };
  const search = vi.fn(async () => ({ quote: { ...quote, plan: plan(alternative) }, status: 0, failures: [],
    evaluationComplete: true, prunedByK: false, liquidityFiltered: false, depthFiltered: false }));
  const source = new AggregatorQuoteSource({ deployment: () => deployment, selectCandidates: vi.fn(),
    client: () => ({ search }) as unknown as AggregatorClient,
    candidateStages: async function* (_request, _client, options) {
      yield { ...stage, groups: [{ ...group, group: { ...group.group, roots: [0n], nodes: [{ leg: 0n, next: [] }] } }] };
      await waiting;yield stage;options.onCoverage?.(true);
    } });
  const onProgress = vi.fn(), done = vi.fn();
  const pending = source.quote(context, { requestKey: 'slow-alternative', onProgress }).then(done);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(search).not.toHaveBeenCalled();expect(onProgress).not.toHaveBeenCalled();expect(done).not.toHaveBeenCalled();
  release();await pending;
  expect((done.mock.calls[0][0].raw as RawAggregatorQuote).quote.plan).toEqual(plan(alternative));
  expect(search).toHaveBeenCalledOnce();
});

it('preserves a recovery RPC failure rather than declaring that alternatives are exhausted', async () => {
  recordFailedLeg(precheck(), raw());
  const timeout = Error('RPC timeout');
  const search = vi.fn().mockRejectedValue(timeout);
  const source = new AggregatorQuoteSource({ deployment: () => deployment, selectCandidates: vi.fn(),
    client: () => ({ search }) as unknown as AggregatorClient,
    candidateStages: async function* (_request, _client, options) {
      yield { kind: 'layered' as const, tokenIn: leg.tokenIn, tokenOut: leg.tokenOut, wrappedNative: addr(40),
        maxHops: 4n, first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY, pools: [], groups: [group], sourcesComplete: true };
      options.onCoverage?.(true);
    } });
  await expect(source.quote(context, { requestKey: 'recovery-timeout' })).rejects.toBe(timeout);
  expect(describeError(timeout).recovery).toBe('none');
  expect(search).toHaveBeenCalledOnce();
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeAbiParameters, decodeFunctionData, encodeAbiParameters, encodeErrorResult, encodeFunctionResult, getAddress, keccak256, parseAbiParameters, type Address } from 'viem';
import { selectAggregatorCandidates } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/candidate-selection';
import { AggregatorClient, bindCandidatePools, planStructure, stableHash, type AggregatorRpc } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { ROBINHOOD_AGGREGATOR_SOURCES } from '../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/sources';
import { ROBINHOOD_AGGREGATOR_PROFILE } from '../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/profile';
import { AggregatorQuoteSource, aggregatorRouteKey, aggregatorSwapRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-source';
import { clearAggregatorRouteMemoryForTests, getAggregatorRoute, saveAggregatorRoute } from '../../src/ecosystems/evm/domains/swap-aggregator/route-cache';
import { EXECUTOR_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/SwapExecutor';
import type { AggregatorDeployment, Candidates, Pool, RawAggregatorQuote, RouteQuote, SearchResult } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { analyzeAggregatorSimulation, measureAggregatorTax } from '../../src/ecosystems/evm/domains/swap-aggregator/dynamic-tax';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import { previewInput, previewOutput } from '../../src/ecosystems/evm/features/swap/page/swap-display-helpers';
import { applyTransferObservations, clearTransferObservationsForTests, observeTransferMismatch, TRANSFER_OBSERVATION_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/transfer-observations';
import { getQuoteCacheSoftTtlMs, getQuoteCacheTtlMs, getSwapRefreshIntervalMs, SWAP_REFRESH_POLICY } from '../../src/ecosystems/evm/config/quote-lifetime';
import { V4PoolDirectory } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-directory';
import { pricePath, pricePoolScope, rememberPricePools } from '../../src/ecosystems/evm/domains/swap-aggregator/price-pools';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { buildRiskCacheKey, clearRiskCache, getCachedRisk, setCachedRisk } from '../../src/ecosystems/evm/domains/risk/risk-cache';
import { withSelectionQuote } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/selection-quote';
import { sharePendingAggregatorQuote } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pending-quote';
import { estimateAmountIn, estimateAmountOut } from '../../src/ecosystems/evm/domains/quotes/quote-estimate';

const address = (n: number) => getAddress(`0x${n.toString(16).padStart(40, '0')}` as Address);
const deployment: AggregatorDeployment = { chainId: 4663, revision: 'test-1', contracts: {
  SwapExecutor: address(1), CandidatePools: address(2), FixedRouteQuoter: address(3), PathQuoter: address(4),
  UniswapV2Adapter: address(5), UniswapV3Adapter: address(6), UniswapV4Adapter: address(7),
} };
const context: QuoteRequestContext = { chainId: 4663, account: address(8),
  inputToken: { chainId: 4663, address: address(0), decimals: 18, symbol: 'ETH' },
  outputToken: { chainId: 4663, address: address(9), decimals: 18, symbol: 'A' },
  payAmount: '1', receiveAmount: '', quoteSide: 'exactIn', slippageBps: 100, feeMode: 'FROM_INPUT' };
const quote: RouteQuote = { amountIn: 10n ** 18n, amountOut: 2n * 10n ** 18n, feeToken: address(10), feeAmount: 8n * 10n ** 15n,
  plan: { feeNode: 0n, segments: [{ amountInMax: 10n ** 18n, fundingAmount: 10n ** 18n, amountOut: 2n * 10n ** 18n,
    segment: { adapter: deployment.contracts.UniswapV4Adapter!, params: { tokens: [address(0), address(9)], hopData: ['0x1234'], context: '0x', recipient: address(8) } } }] } };
const emptyCandidates = { pools: [], depths: [], depthStates: [], first: { enabled: false }, last: { enabled: false } } as unknown as Candidates;
const result: SearchResult = { quote, status: 0, failures: [], evaluationComplete: true, prunedByK: false, liquidityFiltered: true, depthFiltered: true };
function fixture() {
  const expandCandidates = vi.fn().mockResolvedValue(undefined);
  const client = { discover: vi.fn().mockResolvedValue(emptyCandidates),
    search: vi.fn(async (_selection: unknown, amount: bigint, eo: boolean, ..._rest: unknown[]) => ({ ...result,
      quote: { ...quote, amountIn: eo ? amount / 2n : amount, amountOut: eo ? amount : amount * 2n } })),
    searchBatch: vi.fn(), requote: vi.fn(async (_plan: unknown, amount: bigint, eo: boolean, ..._rest: unknown[]) =>
      ({ ...quote, amountIn: eo ? amount / 2n : amount, amountOut: eo ? amount : amount * 2n })) };
  const source = new AggregatorQuoteSource({ expandCandidates, selectCandidates: selectAggregatorCandidates, deployment: () => deployment, client: () => client as unknown as AggregatorClient });
  return { client, source, expandCandidates };
}
beforeEach(() => { clearAggregatorRouteMemoryForTests(); clearTransferObservationsForTests(); clearRiskCache(); });

describe('aggregator selection prequote', () => {
  it('discards an invalid cached common-endpoint bridge before fixed-route RPC and searches again', async () => {
    const { source, client } = fixture();
    const usdg = ROBINHOOD_AGGREGATOR_PROFILE.intermediates[1];
    const invalid: RouteQuote['plan'] = { ...quote.plan, segments: [{ ...quote.plan.segments[0], segment: { ...quote.plan.segments[0].segment,
      params: { ...quote.plan.segments[0].segment.params, tokens: [address(0), address(77), usdg, address(9)], hopData: ['0x', '0x', '0x'] } } }] };
    await saveAggregatorRoute({ id: `${aggregatorRouteKey(context, deployment)}:templates-v1:`, plan: invalid,
      lastUsedAt: Date.now(), searchedAt: Date.now(), selectedAmount: (10n ** 18n).toString(), diagnostics: result }, () => true);
    const found = await source.quote(context, { requestKey: 'invalid-cache' });
    expect(found.outputAmount).toBe(quote.amountOut.toString());
    expect(client.requote).not.toHaveBeenCalled();expect(client.search).toHaveBeenCalledOnce();
  });
  it('skips disconnected local routes and continues to quote the Worker candidates', async () => {
    const f = fixture();
    const candidateStages = async function* () {
      yield { ...emptyCandidates, hasRoute: false, discoveryComplete: true };
      yield { ...emptyCandidates, hasRoute: true, discoveryComplete: true };
    };
    const source = new AggregatorQuoteSource({ candidateStages, deployment: () => deployment,
      selectCandidates: selectAggregatorCandidates, client: () => f.client as unknown as AggregatorClient });
    const q = await source.quote(context, { requestKey: 'skip-empty-local' });
    expect(BigInt(q.outputAmount ?? '0')).toBeGreaterThan(0n);expect(f.client.search).toHaveBeenCalledOnce();
  });
  const scope = (c: QuoteRequestContext) => stableHash([c.chainId, c.account, c.recipient, c.inputToken, c.outputToken, c.quoteSide]);
  it('releases a completed flight before its consumer starts another request', async () => {
    const value = await fixture().source.quote(context, { requestKey: 'base' });
    const quote = vi.fn().mockResolvedValue(value), shared = sharePendingAggregatorQuote(quote, scope);
    await shared(context, { requestKey: 'first' });
    expect((await shared(context, { requestKey: 'next' })).requestKey).toBe('next');
    expect(quote).toHaveBeenCalledTimes(2);
  });
  it.each(['exactIn', 'exactOut'] as const)('keeps one pending %s search when only slippage or the legacy tax field changes', async (quoteSide) => {
    const f = fixture(), source = withSelectionQuote(f.source, scope);
    const c = { ...context, quoteSide, receiveAmount: '2' };
    let finish!: (q: SearchResult) => void;
    f.client.search.mockImplementationOnce(() => new Promise<SearchResult>((resolve) => { finish = resolve; }));
    const controller = new AbortController(), oldProgress = vi.fn(), progress = vi.fn();
    const old = source.quote(c, { requestKey: 'old', signal: controller.signal, onProgress: oldProgress });
    const rejected = expect(old).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(f.client.search).toHaveBeenCalledOnce());controller.abort();await rejected;
    // The public controller replaces the request after its normal input debounce.
    await new Promise((resolve) => setTimeout(resolve, 100));
    const latestContext = { ...c, slippageBps: 400, exactOutTaxBps: 300 };
    const latest = source.quote(latestContext, { requestKey: 'new', onProgress: progress });
    finish(result);
    const found = await latest, raw = found.raw as RawAggregatorQuote;
    expect(f.client.discover).toHaveBeenCalledOnce();expect(f.client.search).toHaveBeenCalledOnce();
    expect(f.client.requote).not.toHaveBeenCalled();expect(oldProgress).not.toHaveBeenCalled();
    expect(found.requestKey).toBe('new');expect(raw.context).toEqual(latestContext);
    expect(raw.request).toEqual(aggregatorSwapRequest(latestContext, quote, c.account!));
    expect(raw.quote.amountIn).toBe(quote.amountIn);expect(raw.quote.amountOut).toBe(quote.amountOut);
    expect(Date.parse(found.preview!.expiresAt!)).toBe(raw.createdAt + getQuoteCacheTtlMs(c.chainId));
    for (const [value] of progress.mock.calls) expect(value.requestKey).toBe('new');
  });
  it.each(['exactIn', 'exactOut'] as const)('shares the same atomic %s amount across input formatting changes', async (quoteSide) => {
    const f = fixture(), source = withSelectionQuote(f.source, scope);
    let finish!: (q: SearchResult) => void;
    f.client.search.mockImplementationOnce(() => new Promise<SearchResult>((resolve) => { finish = resolve; }));
    const c = { ...context, quoteSide, payAmount: '1', receiveAmount: '2' };
    const controller = new AbortController(), first = source.quote(c, { requestKey: 'first', signal: controller.signal });
    const cancelled = expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(f.client.search).toHaveBeenCalledOnce());controller.abort();await cancelled;
    const second = source.quote({ ...c, payAmount: '1.0', receiveAmount: '2.00' }, { requestKey: 'formatted' });
    finish(result);expect((await second).requestKey).toBe('formatted');
    expect(f.client.discover).toHaveBeenCalledOnce();expect(f.client.search).toHaveBeenCalledOnce();
  });
  it.each([{ payAmount: '3' }, { account: address(88) }, { recipient: address(87) }, { outputToken: { ...context.outputToken, address: address(89) } }])('does not share a pending quote across pricing identities: %j', async (change) => {
    const f = fixture(), source = withSelectionQuote(f.source, scope);
    let finish!: (q: SearchResult) => void;
    f.client.search.mockImplementationOnce(() => new Promise<SearchResult>((resolve) => { finish = resolve; }));
    const old = source.quote(context, { requestKey: 'old' });
    const rejected = expect(old).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(f.client.search).toHaveBeenCalledOnce());
    const next = await source.quote({ ...context, ...change }, { requestKey: 'new' });
    finish(result);await rejected;
    expect(next.requestKey).toBe('new');expect(f.client.search).toHaveBeenCalledTimes(2);
  });
  it('releases pending source work when the amount is cleared without a replacement', async () => {
    const f = fixture();let sourceSignal: AbortSignal | undefined;
    const candidateStages = async function* (_request: unknown, _client: unknown, options: { signal?: AbortSignal }) {
      sourceSignal = options.signal;
      await new Promise<void>((resolve) => sourceSignal!.addEventListener('abort', () => resolve(), { once: true }));
      yield emptyCandidates;
    };
    const source = withSelectionQuote(new AggregatorQuoteSource({ deployment: () => deployment, candidateStages,
      selectCandidates: selectAggregatorCandidates, client: () => f.client as unknown as AggregatorClient }), scope);
    const controller = new AbortController();
    const pending = source.quote(context, { requestKey: 'clear', signal: controller.signal });
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(sourceSignal).toBeDefined());controller.abort();await rejected;
    await vi.waitFor(() => expect(sourceSignal?.aborted).toBe(true));
    expect(f.client.search).not.toHaveBeenCalled();
  });
  it('keeps the first search when preparation resolves the initially unknown market revision', async () => {
    const f = fixture();let revision: string | undefined, finish!: (r: SearchResult) => void;
    f.client.search.mockImplementationOnce(() => new Promise<SearchResult>((resolve) => { finish = resolve; }));
    const source = withSelectionQuote(new AggregatorQuoteSource({ deployment: () => deployment,
      client: () => f.client as unknown as AggregatorClient, selectCandidates: selectAggregatorCandidates,
      prepare: async () => {
        revision = 'resolved-market';return { revision, account: context.account,
          context: { recipient: context.account!, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } };
      },
    }), (c) => `${scope(c)}:${revision}`);
    const controller = new AbortController(), old = source.quote(context, { requestKey: 'initial', signal: controller.signal });
    const rejected = expect(old).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(f.client.search).toHaveBeenCalledOnce());controller.abort();await rejected;
    const next = source.quote({ ...context, slippageBps: 400 }, { requestKey: 'limits-after-classification' });
    finish(result);expect((await next).requestKey).toBe('limits-after-classification');
    expect(f.client.search).toHaveBeenCalledOnce();expect(f.client.discover).toHaveBeenCalledOnce();
  });
  it.each([false, true])('returns only a display rate then reprices the actual amount (%s)', async (eo) => {
    const f = fixture(), source = withSelectionQuote(f.source, scope), onRate = vi.fn();
    const c = { ...context, quoteSide: eo ? 'exactOut' as const : 'exactIn' as const, receiveAmount: eo ? '2' : '' };
    await expect(source.selection!.warmup(c, { signal: new AbortController().signal, onRate })).resolves.toBeUndefined();
    expect(onRate).toHaveBeenCalledOnce();
    const rate = onRate.mock.calls[0][0];
    expect(rate.source).toBe('seed');expect(rate.raw).toBeUndefined();expect(rate.preview).toBeUndefined();
    expect(rate.priceQuote.raw.quote.plan).toEqual(quote.plan);
    expect(eo ? estimateAmountIn('6000000000000000000', rate) : estimateAmountOut('3000000000000000000', rate))
      .toBe(eo ? '3000000000000000000' : '6000000000000000000');
    await source.selection!.warmup(c, { signal: new AbortController().signal, onRate });
    expect(f.client.search).toHaveBeenCalledOnce();
    const actual = await source.quote({ ...c, payAmount: '3', receiveAmount: '6' }, { requestKey: 'actual' });
    expect(actual.requestKey).toBe('actual');expect(actual.inputAmount).toBe('3000000000000000000');
    expect(f.client.requote.mock.calls[0][1]).toBe(eo ? 6n * 10n ** 18n : 3n * 10n ** 18n);
  });
  it('stops after the first candidate stage and leaves full comparison to the real request', async () => {
    const f = fixture(), nextFull = vi.fn();
    const candidateStages = async function* () { yield emptyCandidates;nextFull();yield emptyCandidates; };
    const base = new AggregatorQuoteSource({ candidateStages, deployment: () => deployment, selectCandidates: selectAggregatorCandidates,
      client: () => f.client as unknown as AggregatorClient });
    const source = withSelectionQuote(base, scope);
    await source.selection!.warmup(context, { signal: new AbortController().signal, onRate: vi.fn() });
    expect(nextFull).not.toHaveBeenCalled();expect(f.client.search).toHaveBeenCalledOnce();
    const progress = vi.fn();await source.quote(context, { requestKey: 'same-seed-amount', onProgress: progress });
    expect(f.client.requote).not.toHaveBeenCalled();expect(progress.mock.calls[0][0].requestKey).toBe('same-seed-amount');
    expect(nextFull).toHaveBeenCalledOnce();expect(f.client.search).toHaveBeenCalledTimes(2);
  });
  it.each(['exactIn', 'exactOut'] as const)('refreshes a changed %s balance seed while reusing the route', async (quoteSide) => {
    const f = fixture(), source = withSelectionQuote(f.source, scope), onRate = vi.fn();
    const c = { ...context, quoteSide, receiveAmount: quoteSide === 'exactOut' ? '2' : '' };
    const options = { signal: new AbortController().signal, onRate };
    await source.selection!.warmup(c, options);
    const next = { ...c, payAmount: '3', receiveAmount: '6' };
    await source.selection!.warmup(next, options);
    expect(f.client.requote).toHaveBeenCalledOnce();
    expect(f.client.requote.mock.calls[0][1]).toBe(quoteSide === 'exactOut' ? 6n * 10n ** 18n : 3n * 10n ** 18n);
    expect(onRate.mock.calls[onRate.mock.calls.length - 1][0]).toMatchObject({
      amountInUnits: '3000000000000000000', amountOutUnits: '6000000000000000000', source: 'seed',
    });
    await source.selection!.warmup(next, options);
    expect(f.client.search).toHaveBeenCalledOnce();
    expect(f.client.requote).toHaveBeenCalledOnce();
  });
  it('hands pending discovery to the real amount without sending a seed path RPC', async () => {
    const f = fixture();let release!: (c: Candidates) => void;
    f.client.discover.mockImplementationOnce(() => new Promise<Candidates>((r) => { release = r; }));
    const source = withSelectionQuote(f.source, scope), onRate = vi.fn();
    const seed = source.selection!.warmup(context, { signal: new AbortController().signal, onRate });
    await vi.waitFor(() => expect(f.client.discover).toHaveBeenCalledOnce());
    const active = source.quote({ ...context, payAmount: '3' }, { requestKey: 'user' });
    release(emptyCandidates);await seed;
    expect((await active).inputAmount).toBe('3000000000000000000');
    expect(onRate).not.toHaveBeenCalled();expect(f.client.search).toHaveBeenCalledOnce();
    expect(f.client.search.mock.calls[0][1]).toBe(3n * 10n ** 18n);
  });
  it('joins an already running seed quote, does not wait for full, and ignores cancelled waiters', async () => {
    const f = fixture();let finish!: (q: SearchResult) => void;
    f.client.search.mockImplementationOnce(() => new Promise<SearchResult>((r) => { finish = r; }));
    const source = withSelectionQuote(f.source, scope), onRate = vi.fn();
    const seed = source.selection!.warmup(context, { signal: new AbortController().signal, onRate });
    await vi.waitFor(() => expect(f.client.search).toHaveBeenCalledOnce());
    const cancelled = new AbortController();
    const old = source.quote({ ...context, payAmount: '2' }, { requestKey: 'old', signal: cancelled.signal });
    const rejected = expect(old).rejects.toMatchObject({ name: 'AbortError' });cancelled.abort();await rejected;
    const active = source.quote({ ...context, payAmount: '3' }, { requestKey: 'latest' });
    finish(result);await seed;await active;
    expect(onRate).not.toHaveBeenCalled();expect(f.client.discover).toHaveBeenCalledTimes(2);
    expect(f.client.requote).toHaveBeenCalledOnce();expect(f.client.requote.mock.calls[0][1]).toBe(3n * 10n ** 18n);
  });
  it('does not publish a cancelled selection and isolates rates by account, pair, side and revision', async () => {
    const f = fixture();let revision = 'v1';const source = withSelectionQuote(f.source, (c) => scope(c) + revision);
    const controller = new AbortController(), onRate = vi.fn();let release!: (c: Candidates) => void;
    f.client.discover.mockImplementationOnce(() => new Promise<Candidates>((r) => { release = r; }));
    const pending = source.selection!.warmup(context, { signal: controller.signal, onRate });
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(f.client.discover).toHaveBeenCalledOnce());controller.abort();release(emptyCandidates);await rejected;
    expect(onRate).not.toHaveBeenCalled();expect(f.client.search).not.toHaveBeenCalled();
    await source.selection!.warmup(context, { signal: new AbortController().signal, onRate });
    expect(await source.selection!.readRate(context)).toBeDefined();
    for (const c of [{ ...context, account: address(77) }, { ...context, quoteSide: 'exactOut' as const },
      { ...context, outputToken: { ...context.outputToken, address: address(78) } }]) expect(await source.selection!.readRate(c)).toBeUndefined();
    revision = 'v2';expect(await source.selection!.readRate(context)).toBeUndefined();
  });
  it('does not let a failed seed block a later real quote', async () => {
    const f = fixture(), source = withSelectionQuote(f.source, scope), onRate = vi.fn();
    f.client.search.mockRejectedValueOnce(new Error('temporarily unavailable'));
    await source.selection!.warmup(context, { signal: new AbortController().signal, onRate });
    expect(onRate).not.toHaveBeenCalled();
    expect((await source.quote(context, { requestKey: 'retry' })).amountQuoteConfirmed).toBe(true);
  });
  it.each(['sources', 'path'] as const)('takes over a failed seed without awaiting full, when claimed during %s', async (claimDuring) => {
    const f = fixture();let finishSeed!: () => void;
    f.client.search.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => { finishSeed = resolve; });return { ...result, status: 1 };
    });
    const waiting = vi.fn();
    type StageOptions = { signal?: AbortSignal; sourceLease?: AbortSignal; onSourceWait?: (waiting: boolean) => void };
    const candidateStages = async function* (_r: unknown, _c: unknown, options: StageOptions) {
      yield emptyCandidates;
      if (options.sourceLease) {
        await new Promise<void>((resolve) => {
          options.signal!.addEventListener('abort', () => resolve(), { once: true });
          waiting();options.onSourceWait?.(true);
        });
        options.onSourceWait?.(false);throw new DOMException('seed claimed', 'AbortError');
      }
    };
    const source = withSelectionQuote(new AggregatorQuoteSource({ candidateStages, deployment: () => deployment,
      selectCandidates: selectAggregatorCandidates, client: () => f.client as unknown as AggregatorClient }), scope);
    const onRate = vi.fn(), seed = source.selection!.warmup(context, { signal: new AbortController().signal, onRate });
    await vi.waitFor(() => expect(f.client.search).toHaveBeenCalledOnce());
    if (claimDuring === 'sources') { finishSeed();await vi.waitFor(() => expect(waiting).toHaveBeenCalledOnce()); }
    const active = source.quote({ ...context, payAmount: '3' }, { requestKey: 'takeover' });
    if (claimDuring === 'path') { expect(f.client.search).toHaveBeenCalledOnce();finishSeed(); }
    expect((await active).inputAmount).toBe('3000000000000000000');await seed;
    expect(f.client.search).toHaveBeenCalledTimes(2);expect(f.client.search.mock.calls[1][1]).toBe(3n * 10n ** 18n);
    expect(onRate).not.toHaveBeenCalled();expect(f.client.requote).not.toHaveBeenCalled();
  });
});

it.each([false, true])('preserves fundraising currencies and fixed boundaries during no-route fallback (%s)', async (fixed) => {
  const { client } = fixture();
  client.search.mockResolvedValueOnce({ ...result, status: 1 });
  const discover = vi.fn().mockResolvedValue(emptyCandidates);
  const expandCandidates = vi.fn().mockResolvedValue(emptyCandidates);
  const discoveryTokens = [address(70)];
  const boundaries = fixed ? { last: { ...EMPTY_BOUNDARY, enabled: true, internalMarket: true,
    tokenIn: address(70), tokenOut: context.outputToken.address, adapter: address(71), data: '0x' as const } } : undefined;
  const source = new AggregatorQuoteSource({ deployment: () => deployment, client: () => client as unknown as AggregatorClient,
    selectCandidates: selectAggregatorCandidates, discover, expandCandidates,
    prepare: async () => ({ discoveryTokens, boundaries, context: { recipient: address(8), finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } }),
  });
  await source.quote(context, { requestKey: 'fundraising-discovery' });
  expect(discover.mock.calls[0][2].discoveryTokens).toEqual(discoveryTokens);
  expect(expandCandidates.mock.calls[0][3].discoveryTokens).toEqual(discoveryTokens);
  expect(discover.mock.calls[0][2].boundaries).toEqual(boundaries);
  expect(expandCandidates.mock.calls[0][3].boundaries).toEqual(boundaries);
  expect(expandCandidates).toHaveBeenCalledOnce();
});
describe('aggregator ordinary background path refresh', () => {
  it.each([false, true])('resumes an interrupted full search at the same amount after changing slippage (new source: %s)', async (recreateSource) => {
    const { client } = fixture();
    let rounds = 0;
    const full = { ...emptyCandidates, currencyPaths: [[address(0), address(9)]] };
    const stages = vi.fn(async function* (_request: unknown, _client: unknown, options: { signal?: AbortSignal }) {
      const round = ++rounds;
      yield emptyCandidates;
      if (round === 1) {
        await new Promise<void>((resolve) => {
          options.signal!.addEventListener('abort', () => resolve(), { once: true });
          if (options.signal!.aborted) resolve();
        });
        throw new DOMException('Selection changed', 'AbortError');
      }
      yield full;
    });
    const create = () => new AggregatorQuoteSource({ candidateStages: stages, deployment: () => deployment,
      selectCandidates: selectAggregatorCandidates, client: () => client as unknown as AggregatorClient });
    const source = create(), controller = new AbortController(), progress = vi.fn();
    const interrupted = source.quote(context, { requestKey: 'selected-with-amount', signal: controller.signal, onProgress: progress });
    const cancelled = expect(interrupted).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(progress).toHaveBeenCalledOnce());
    controller.abort();await cancelled;
    const resumed = recreateSource ? create() : source;
    const changed = { ...context, slippageBps: 200 };
    await resumed.quote(changed, { requestKey: 'auto-slippage-updated' });
    expect(stages).toHaveBeenCalledTimes(2);
    expect(client.search).toHaveBeenCalledTimes(3);
    await resumed.quote(changed, { requestKey: 'fixed-refresh-after-full' });
    expect(stages).toHaveBeenCalledTimes(2);
  });
  it('does not let a superseded full search suppress or invalidate its completed replacement', async () => {
    const { client } = fixture();let release!: () => void, rounds = 0;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const stages = vi.fn(async function* () {
      const round = ++rounds;
      yield emptyCandidates;
      if (round === 1) await gate;
      yield { ...emptyCandidates, currencyPaths: [[address(0), address(9)]] };
    });
    const source = new AggregatorQuoteSource({ candidateStages: stages, deployment: () => deployment,
      selectCandidates: selectAggregatorCandidates, client: () => client as unknown as AggregatorClient });
    const progress = vi.fn();
    const old = source.quote(context, { requestKey: 'obsolete-full', onProgress: progress });
    const superseded = expect(old).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(progress).toHaveBeenCalledOnce());
    await source.quote(context, { requestKey: 'replacement-full' });
    release();await superseded;
    expect(stages).toHaveBeenCalledTimes(2);
    await source.quote(context, { requestKey: 'replacement-fixed-refresh' });
    expect(stages).toHaveBeenCalledTimes(2);
  });
  it('enables early recovery only until a real quote succeeds and deduplicates the eventual full result', async () => {
    const { client } = fixture();client.search.mockResolvedValueOnce({ ...result, status: 1 });
    let release!: () => void;const gate = new Promise<void>((resolve) => { release = resolve; });
    const recoveryChecks: boolean[] = [];
    const recovered = { ...emptyCandidates, currencyPaths: [[address(0), address(9)]] };
    const candidateStages = async function* (_r: unknown, _c: unknown, options: { needsRecovery?: () => boolean }) {
      yield emptyCandidates;recoveryChecks.push(options.needsRecovery!());
      yield recovered;recoveryChecks.push(options.needsRecovery!());
      await gate;yield recovered;
    };
    const source = new AggregatorQuoteSource({ candidateStages, deployment: () => deployment,
      selectCandidates: selectAggregatorCandidates, client: () => client as unknown as AggregatorClient });
    const progress = vi.fn(), pending = source.quote(context, { requestKey: 'recover-before-full', onProgress: progress });
    await vi.waitFor(() => expect(progress).toHaveBeenCalledOnce());
    expect(recoveryChecks).toEqual([true, false]);expect(client.search).toHaveBeenCalledTimes(2);
    release();await pending;expect(client.search).toHaveBeenCalledTimes(2);
  });
  it('keeps a light quote usable while full is slow without rereading candidates or rerunning path search', async () => {
    vi.useFakeTimers();
    try {
      const { client } = fixture();let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const stages = vi.fn(async function* () { yield emptyCandidates;await gate;yield emptyCandidates; });
      const source = new AggregatorQuoteSource({ candidateStages: stages, deployment: () => deployment,
        selectCandidates: selectAggregatorCandidates, client: () => client as unknown as AggregatorClient });
      const progress = vi.fn(), pending = source.quote(context, { requestKey: 'slow-full', onProgress: progress });
      await vi.waitFor(() => expect(progress).toHaveBeenCalledOnce());
      await vi.advanceTimersByTimeAsync(getQuoteCacheTtlMs(4663) - getQuoteCacheSoftTtlMs(4663));
      expect(client.requote).toHaveBeenCalledOnce();expect(progress).toHaveBeenCalledTimes(2);
      expect(client.search).toHaveBeenCalledOnce();expect(stages).toHaveBeenCalledOnce();
      release();await pending;
      expect(client.search).toHaveBeenCalledOnce();expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it('does not repeatedly retry a failed maintenance quote while waiting for full', async () => {
    vi.useFakeTimers();
    try {
      const { client } = fixture();let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const source = new AggregatorQuoteSource({ candidateStages: async function* () { yield emptyCandidates;await gate;yield emptyCandidates; },
        deployment: () => deployment, selectCandidates: selectAggregatorCandidates, client: () => client as unknown as AggregatorClient });
      client.requote.mockRejectedValueOnce(new Error('RPC offline'));
      const progress = vi.fn(), pending = source.quote(context, { requestKey: 'slow-full-failed', onProgress: progress });
      await vi.waitFor(() => expect(progress).toHaveBeenCalledOnce());
      await vi.advanceTimersByTimeAsync(getQuoteCacheTtlMs(4663) * 3);
      expect(client.requote).toHaveBeenCalledOnce();expect(client.search).toHaveBeenCalledOnce();
      release();await pending;expect(client.search).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it('keeps incremental candidates after publishing a cached-route quote at a new amount', async () => {
    const { client } = fixture();
    const candidateStages = vi.fn(async function* (_request: unknown, _client: unknown, _options: { fullOnly?: boolean }) { yield emptyCandidates; });
    const source = new AggregatorQuoteSource({ candidateStages, deployment: () => deployment,
      selectCandidates: selectAggregatorCandidates, client: () => client as unknown as AggregatorClient });
    await source.quote(context, { requestKey: 'first' });
    const progress = vi.fn();
    await source.quote({ ...context, payAmount: '2' }, { requestKey: 'changed', onProgress: progress });
    expect(candidateStages.mock.calls[0][2].fullOnly).toBe(false);
    expect(candidateStages.mock.calls[1][2].fullOnly).toBe(false);
    expect(progress.mock.calls[0][0].outputAmount).toBe((4n * 10n ** 18n).toString());
    expect(client.requote).toHaveBeenCalledOnce();expect(client.search).toHaveBeenCalledTimes(2);
  });
  it.each(['exactIn', 'exactOut'] as const)('publishes light, compares full and retains the normal fixed-refresh path (%s)', async (quoteSide) => {
    const { client, expandCandidates } = fixture();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const second = { ...emptyCandidates, currencyPaths: [[address(0), address(9)]] };
    const candidateStages = vi.fn(async function* () { yield emptyCandidates;await gate;yield second; });
    client.search.mockResolvedValueOnce(result).mockResolvedValueOnce({ ...result, quote: { ...quote,
      ...(quoteSide === 'exactIn' ? { amountOut: quote.amountOut + 10n } : { amountIn: quote.amountIn - 10n }) } });
    const source = new AggregatorQuoteSource({ candidateStages, expandCandidates, deployment: () => deployment,
      selectCandidates: selectAggregatorCandidates, client: () => client as unknown as AggregatorClient });
    const progress = vi.fn(), request = { ...context, quoteSide, receiveAmount: '2' };
    const pending = source.quote(request, { requestKey: 'two-stages', onProgress: progress });
    await vi.waitFor(() => expect(progress).toHaveBeenCalledOnce());release();
    const final = await pending;expect(client.search).toHaveBeenCalledTimes(2);
    expect(quoteSide === 'exactIn' ? BigInt(final.outputAmount!) : BigInt(final.inputAmount!))
      .toBe(quoteSide === 'exactIn' ? quote.amountOut + 10n : quote.amountIn - 10n);
    expect(expandCandidates).not.toHaveBeenCalled();expect(client.discover).not.toHaveBeenCalled();
    const now = vi.spyOn(Date, 'now').mockReturnValue((final.raw as RawAggregatorQuote).createdAt + getSwapRefreshIntervalMs(4663, 'quote'));
    try { await source.quote(request, { requestKey: 'fixed' }); } finally { now.mockRestore(); }
    expect(candidateStages).toHaveBeenCalledOnce();expect(client.requote).toHaveBeenCalledOnce();
  });
  it('does not add a path RPC when full has the same fresh selected routes', async () => {
    const { client } = fixture();
    const source = new AggregatorQuoteSource({ candidateStages: async function* () { yield emptyCandidates;yield { ...emptyCandidates }; },
      deployment: () => deployment, client: () => client as unknown as AggregatorClient, selectCandidates: selectAggregatorCandidates });
    await source.quote(context, { requestKey: 'same-stage' });expect(client.search).toHaveBeenCalledOnce();
  });
  it.each(['exactIn', 'exactOut'] as const)('publishes an already verified fast quote without another RPC, then compares full (%s)', async (quoteSide) => {
    const { client } = fixture();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const fast = { ...emptyCandidates, kind: 'fast-quote' as const, quotedAt: Date.now(), result: { ...result, evaluationComplete: false } };
    const improved = { ...quote, ...(quoteSide === 'exactIn' ? { amountOut: quote.amountOut + 10n } : { amountIn: quote.amountIn - 10n }) };
    client.search.mockResolvedValue({ ...result, quote: improved });
    const source = new AggregatorQuoteSource({ candidateStages: async function* () { yield fast;await gate;yield emptyCandidates; },
      deployment: () => deployment, client: () => client as unknown as AggregatorClient, selectCandidates: selectAggregatorCandidates });
    const progress = vi.fn(), pending = source.quote({ ...context, quoteSide, receiveAmount: '2' }, { requestKey: 'contract-fast', onProgress: progress });
    await vi.waitFor(() => expect(progress).toHaveBeenCalledOnce());
    expect(client.search).not.toHaveBeenCalled();expect(client.requote).not.toHaveBeenCalled();
    expect((progress.mock.calls[0][0].raw as RawAggregatorQuote).evaluationComplete).toBe(false);
    release();const final = await pending;
    expect(client.search).toHaveBeenCalledOnce();expect(client.requote).not.toHaveBeenCalled();
    expect(final.inputAmount).toBe(improved.amountIn.toString());expect(final.outputAmount).toBe(improved.amountOut.toString());
  });
  it('uses server winners without path RPC while retaining client fixed-route refresh', async () => {
    const { client } = fixture();
    const candidateStages = vi.fn(async function* () {
      yield { ...emptyCandidates, kind: 'fast-quote' as const, serverQuote: true, quotedAt: Date.now(), result };
    });
    const source = new AggregatorQuoteSource({ candidateStages, serverQuotes: () => true,
      deployment: () => deployment, client: () => client as unknown as AggregatorClient, selectCandidates: selectAggregatorCandidates });
    const first = await source.quote(context, { requestKey: 'server-first' });
    expect((first.raw as RawAggregatorQuote).serverQuote).toBe(true);
    expect(client.search).not.toHaveBeenCalled();expect(client.requote).not.toHaveBeenCalled();
    const now = vi.spyOn(Date, 'now').mockReturnValue((first.raw as RawAggregatorQuote).createdAt + getSwapRefreshIntervalMs(4663, 'quote'));
    try {
      const refreshed = await source.quote(context, { requestKey: 'server-fixed' });
      expect((refreshed.raw as RawAggregatorQuote).serverQuote).toBe(true);
    } finally { now.mockRestore(); }
    expect(candidateStages).toHaveBeenCalledOnce();expect(client.requote).toHaveBeenCalledOnce();
    expect(client.search).not.toHaveBeenCalled();
  });
  it('does not hold a completed fast quote behind an earlier full PathQuoter RPC', async () => {
    const { client } = fixture();let release!: () => void, publishFast!: () => Promise<void>;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const improved = { ...quote, amountOut: quote.amountOut + 10n };
    client.search.mockImplementation(async () => { await gate;return { ...result, quote: improved }; });
    const source = new AggregatorQuoteSource({ candidateStages: async function* (_request, _client, options) {
      publishFast = () => options.onFastQuote!({ ...emptyCandidates, kind: 'fast-quote', quotedAt: Date.now(), result });
      yield emptyCandidates;
    }, deployment: () => deployment, client: () => client as unknown as AggregatorClient, selectCandidates: selectAggregatorCandidates });
    const progress = vi.fn(), pending = source.quote(context, { requestKey: 'full-before-fast', onProgress: progress });
    await vi.waitFor(() => expect(client.search).toHaveBeenCalledOnce());
    await publishFast();expect(progress).toHaveBeenCalledOnce();expect(progress.mock.calls[0][0].outputAmount).toBe(quote.amountOut.toString());
    release();expect((await pending).outputAmount).toBe(improved.amountOut.toString());expect(client.requote).not.toHaveBeenCalled();
  });
  it.each(['exactIn', 'exactOut'] as const)('evaluates full depth ranking even when fast identities have the same pools (%s)', async (quoteSide) => {
    const { client } = fixture();
    const fast = { ...emptyCandidates, kind: 'known-pools' as const };
    client.search.mockResolvedValueOnce(result).mockResolvedValueOnce({ ...result, quote: { ...quote,
      ...(quoteSide === 'exactIn' ? { amountOut: quote.amountOut + 10n } : { amountIn: quote.amountIn - 10n }) } });
    const source = new AggregatorQuoteSource({ candidateStages: async function* () { yield fast;yield emptyCandidates; },
      deployment: () => deployment, client: () => client as unknown as AggregatorClient, selectCandidates: selectAggregatorCandidates });
    const progress = vi.fn(), final = await source.quote({ ...context, quoteSide, receiveAmount: '2' }, { requestKey: 'full-depth', onProgress: progress });
    expect(client.search).toHaveBeenCalledTimes(2);expect(progress).toHaveBeenCalledTimes(2);
    expect(quoteSide === 'exactIn' ? BigInt(final.outputAmount!) : BigInt(final.inputAmount!))
      .toBe(quoteSide === 'exactIn' ? quote.amountOut + 10n : quote.amountIn - 10n);
  });
  it('reprices an expired light quote after full fails instead of presenting it as current', async () => {
    const { client } = fixture(), now = vi.spyOn(Date, 'now').mockReturnValue(1800000000000);
    const source = new AggregatorQuoteSource({ candidateStages: async function* () {
      yield emptyCandidates;now.mockReturnValue(Date.now() + getQuoteCacheTtlMs(4663) + 1);throw new Error('full failed');
    }, deployment: () => deployment, client: () => client as unknown as AggregatorClient, selectCandidates: selectAggregatorCandidates });
    try {
      const result = await source.quote(context, { requestKey: 'expired-light' });
      expect(client.search).toHaveBeenCalledOnce();expect(client.requote).toHaveBeenCalledOnce();
      expect((result.raw as RawAggregatorQuote).createdAt).toBe(Date.now());
    } finally { now.mockRestore(); }
  });
  it('samples optional evidence only on amount/path rediscovery, never on a fixed-route quantity refresh', async () => {
    const { client } = fixture(), snapshots: unknown[] = [];
    const riskKey = buildRiskCacheKey(4663, context.outputToken.address);
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    const discover = vi.fn(async () => { snapshots.push(getCachedRisk(riskKey));return emptyCandidates; });
    const source = new AggregatorQuoteSource({ discover, deployment: () => deployment, client: () => client as unknown as AggregatorClient,
      selectCandidates: selectAggregatorCandidates });
    try {
      await source.quote(context, { requestKey: 'cold' });
      expect(snapshots).toEqual([undefined]);
      setCachedRisk(riskKey, { token_symbol: 'late-evidence' });
      now.mockReturnValue(Date.now() + getSwapRefreshIntervalMs(4663, 'quote'));
      await source.quote(context, { requestKey: 'fixed' });
      expect(discover).toHaveBeenCalledOnce();
      const changed = { ...context, payAmount: '2' };
      await source.quote(changed, { requestKey: 'amount-change' });
      expect(snapshots).toEqual([undefined, { token_symbol: 'late-evidence' }]);
      now.mockReturnValue(Date.now() + SWAP_REFRESH_POLICY.routeRediscoveryMs);
      await source.quote(changed, { requestKey: 'periodic-path' });
      expect(discover).toHaveBeenCalledTimes(3);
      expect(client.requote).toHaveBeenCalledTimes(3);
    } finally { now.mockRestore(); }
  });
  it('passes mode tax capability through presentation without running it during a quote', async () => {
    const { client } = fixture(), probeTransferTax = vi.fn(async () => 125);
    const measure = vi.fn(async () => ({ source: 'path-simulation' as const, bps: 250 }));
    const pathTaxProbe = vi.fn((raw: RawAggregatorQuote) => ({ key: raw.routeHash, measure }));
    const source = new AggregatorQuoteSource({ deployment: () => deployment, client: () => client as unknown as AggregatorClient,
      selectCandidates: selectAggregatorCandidates, prepare: async () => ({ context: { recipient: address(8), finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 },
        pathTaxProbe, presentation: { market: 'ordinary', revision: 'tax-v1', probeTransferTax } }) });
    const result = await source.quote(context, { requestKey: 'tax-capability' });
    expect(probeTransferTax).not.toHaveBeenCalled();
    expect(measure).not.toHaveBeenCalled();
    expect(pathTaxProbe).toHaveBeenCalledWith(result.raw);
    expect(result.presentation?.pathTaxProbe?.key).toBe((result.raw as RawAggregatorQuote).routeHash);
    expect(await result.presentation?.pathTaxProbe?.measure(new AbortController().signal)).toEqual({ source: 'path-simulation', bps: 250 });
    expect(result.presentation?.revision).toContain('tax-v1');
    expect(await result.presentation?.probeTransferTax?.(context.outputToken, address(8))).toBe(125);
    expect(probeTransferTax).toHaveBeenCalledOnce();
  });
  it('restores independent cached price sources before fixed-route RPC or background discovery completes', async () => {
    const { source, client } = fixture();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    const key = { currency0: address(0), currency1: address(9), fee: 500, tickSpacing: 10, hooks: address(0) };
    const pricePool:Pool = { protocol: 2, key, source: address(200), reader: address(201), pool: address(0), sourceIndex: 0n };
    try {
      await saveAggregatorRoute({ id: `${aggregatorRouteKey(context, deployment)}:templates-v1:`, plan: quote.plan, pricePools: [pricePool],
        lastUsedAt: Date.now(), searchedAt: Date.now(), selectedAmount: (10n ** 18n).toString(), diagnostics: result }, () => true);
      const scope = pricePoolScope(deployment);
      expect(pricePath(scope, address(9), [address(10)], address(10))).toBeUndefined();
      let finish!:(value:RouteQuote) => void;
      client.requote.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
      const waiting = source.quote(context, { requestKey: 'cached-price-route' });
      await vi.waitFor(() => expect(client.requote).toHaveBeenCalledOnce());
      expect(pricePath(scope, address(9), [address(10)], address(10))?.[0].key).toEqual(key);
      expect(client.discover).not.toHaveBeenCalled();
      finish(quote);await waiting;
    } finally { now.mockRestore(); }
  });
  it('persists independently selected price pools alongside the execution plan', async () => {
    const { source, client } = fixture(), scope = pricePoolScope(deployment);
    const wrapped = ROBINHOOD_AGGREGATOR_PROFILE.wrappedNative;
    const pool:Pool = { protocol: 1, source: address(203), reader: address(0), pool: address(202), sourceIndex: 0n,
      key: { currency0: wrapped, currency1: address(9), fee: 500, tickSpacing: 0, hooks: address(0) } };
    client.discover.mockImplementation(async () => {
      rememberPricePools(scope, { ...emptyCandidates, pools: [pool], depths: [10n] });return emptyCandidates;
    });
    await source.quote(context, { requestKey: 'price-pool-cache' });
    const cached = await getAggregatorRoute(`${aggregatorRouteKey(context, deployment)}:templates-v1:`);
    expect(cached?.pricePools).toEqual([pool]);
    expect(cached?.plan).toEqual(planStructure(quote.plan));
  });
  it('does not let an aborted slow preparation supersede the new quote after switching back to the same pair', async () => {
    const { client } = fixture();
    let release!:() => void, finishSearch!:(value:SearchResult) => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const prepare = vi.fn(async () => ({ context: { recipient: address(8), finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } }));
    prepare.mockImplementationOnce(async () => { await waiting;return { context: { recipient: address(8), finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } }; });
    const source = new AggregatorQuoteSource({ prepare, deployment: () => deployment, client: () => client as unknown as AggregatorClient, selectCandidates: selectAggregatorCandidates });
    const obsolete = new AbortController();
    const old = source.quote(context, { requestKey: 'old', signal: obsolete.signal }).catch((error) => error);
    obsolete.abort();
    client.search.mockImplementationOnce(() => new Promise((resolve) => { finishSearch = resolve; }));
    const latest = source.quote(context, { requestKey: 'latest' });
    await vi.waitFor(() => expect(client.search).toHaveBeenCalledOnce());
    release();expect(await old).toMatchObject({ name: 'AbortError' });
    finishSearch(result);
    expect((await latest).requestKey).toBe('latest');
    expect(client.search).toHaveBeenCalledOnce();
  });
  it.each([false, true])('publishes current amounts while a new %s path quote is pending, without top-three continuation', async (eo) => {
    const { source, client } = fixture();
    const firstContext = { ...context, quoteSide: eo ? 'exactOut' as const : 'exactIn' as const, receiveAmount: '2' };
    await source.quote(firstContext, { requestKey: 'first' });
    let finish!: (value: SearchResult) => void;
    client.search.mockImplementationOnce(() => new Promise<SearchResult>((resolve) => { finish = resolve; }));
    const progress = vi.fn();
    const pending = source.quote({ ...firstContext, payAmount: '2', receiveAmount: '4' }, { requestKey: 'amount', onProgress: progress });
    await vi.waitFor(() => expect(client.search).toHaveBeenCalledTimes(2));
    expect(progress).toHaveBeenCalledWith(expect.objectContaining({ requestKey: 'amount', amountQuoteConfirmed: true, inputAmount: (2n * 10n ** 18n).toString(), outputAmount: (4n * 10n ** 18n).toString() }));
    expect(client.searchBatch).not.toHaveBeenCalled();
    finish({ ...result, quote: { ...quote, amountIn: 2n * 10n ** 18n, amountOut: 4n * 10n ** 18n } });
    const final = await pending;
    expect(final.requestKey).toBe('amount');
    await source.quote({ ...firstContext, payAmount: '2', receiveAmount: '4' }, { requestKey: 'same-amount' });
    expect(client.search).toHaveBeenCalledTimes(2);
  });
  it('refreshes the path on the shared interval while keeping normal quantity refreshes separate', async () => {
    const { source, client } = fixture();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    try {
      await source.quote(context, { requestKey: 'first' });
      now.mockReturnValue(1_800_000_000_000 + SWAP_REFRESH_POLICY.routeRediscoveryMs - 1);
      await source.quote(context, { requestKey: 'quantity-only' });
      expect(client.search).toHaveBeenCalledTimes(1);
      now.mockReturnValue(1_800_000_000_000 + SWAP_REFRESH_POLICY.routeRediscoveryMs);
      await source.quote(context, { requestKey: 'path-due' });
      expect(client.search).toHaveBeenCalledTimes(2); expect(client.requote).toHaveBeenCalledTimes(1);
      await source.quote(context, { requestKey: 'no-repeat' });
      expect(client.search).toHaveBeenCalledTimes(2);
    } finally { now.mockRestore(); }
  });
  it('retains a usable current-amount quote on background failure and throttles same-amount retries', async () => {
    const { source, client, expandCandidates } = fixture();
    await source.quote(context, { requestKey: 'first' });
    client.search.mockRejectedValueOnce(Error('RPC unavailable'));
    const request = { ...context, payAmount: '2' };
    expect((await source.quote(request, { requestKey: 'failed-enhancement' })).inputAmount).toBe((2n * 10n ** 18n).toString());
    await source.quote(request, { requestKey: 'quantity-only' });
    expect(client.search).toHaveBeenCalledTimes(2); expect(expandCandidates).not.toHaveBeenCalled();
  });
  it.each([false, true])('compares refreshed routes before replacing the cached %s winner', async (eo) => {
    const { source, client } = fixture();
    const initial = { ...context, quoteSide: eo ? 'exactOut' as const : 'exactIn' as const, receiveAmount: '2' };
    await source.quote(initial, { requestKey: 'first' });
    const original = { ...quote, amountIn: 2n * 10n ** 18n, amountOut: 4n * 10n ** 18n };
    const alternate = { ...original, plan: { ...quote.plan, segments: quote.plan.segments.map((s) => ({ ...s,
      segment: { ...s.segment, params: { ...s.segment.params, hopData: ['0x5678'] as const } } })) } };
    const worse = { ...alternate, ...(eo ? { amountIn: original.amountIn + 1n } : { amountOut: original.amountOut - 1n }) };
    client.search.mockResolvedValue({ ...result, quote: worse });
    client.requote.mockResolvedValue(original);
    const request = { ...initial, payAmount: '2', receiveAmount: '4' };
    const kept = await source.quote(request, { requestKey: 'worse' });
    expect((kept.raw as RawAggregatorQuote).quote).toEqual(original);
    const better = { ...alternate, ...(eo ? { amountIn: original.amountIn - 1n } : { amountOut: original.amountOut + 1n }) };
    expect(client.requote).toHaveBeenCalledTimes(1);
    client.search.mockResolvedValue({ ...result, quote: better });
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + SWAP_REFRESH_POLICY.routeRediscoveryMs + 1);
    try {
      const replaced = await source.quote(request, { requestKey: 'better' });
      expect((replaced.raw as RawAggregatorQuote).quote).toEqual(better);
      expect(client.requote).toHaveBeenCalledTimes(2);
    } finally { now.mockRestore(); }
  });
  it('rejects late path results after amount changes and does not let them overwrite the cache', async () => {
    const { source, client } = fixture(); await source.quote(context, { requestKey: 'first' });
    let finish!: (value: SearchResult) => void;
    client.search.mockImplementationOnce(() => new Promise<SearchResult>((resolve) => { finish = resolve; }));
    const progress = vi.fn();
    const old = source.quote({ ...context, payAmount: '2' }, { requestKey: 'old', onProgress: progress });
    const rejected = expect(old).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(client.search).toHaveBeenCalledTimes(2));
    const count = progress.mock.calls.length;
    await source.quote({ ...context, payAmount: '3' }, { requestKey: 'new' });
    finish(result); await rejected;
    expect(progress).toHaveBeenCalledTimes(count);
    const final = await source.quote({ ...context, payAmount: '3' }, { requestKey: 'cached-new' });
    expect(final.inputAmount).toBe((3n * 10n ** 18n).toString()); expect(client.search).toHaveBeenCalledTimes(3);
  });
  it('reprices only the aged cached alternative after a slow search', async () => {
    const { source, client } = fixture();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    try {
      await source.quote(context, { requestKey: 'initial' });
      const alternate = { ...quote, amountIn: 2n * quote.amountIn, amountOut: 3n * quote.amountOut,
        plan: { ...quote.plan, segments: quote.plan.segments.map((s) => ({ ...s, segment: { ...s.segment,
          params: { ...s.segment.params, hopData: ['0x5678'] as const } } })) } };
      client.search.mockImplementationOnce(async () => {
        now.mockReturnValue(Date.now() + getQuoteCacheSoftTtlMs(context.chainId));
        return { ...result, quote: alternate };
      });
      const found = await source.quote({ ...context, payAmount: '2' }, { requestKey: 'slow' });
      expect((found.raw as RawAggregatorQuote).quote).toEqual(alternate);
      expect(client.requote).toHaveBeenCalledTimes(2);
      expect(client.requote.mock.calls.every(([plan]) => stableHash(planStructure(plan as RouteQuote['plan'])) === stableHash(planStructure(quote.plan)))).toBe(true);
    } finally { now.mockRestore(); }
  });
  it('publishes corrected transfer contexts before changing routes in a later refresh', async () => {
    const { source, client } = fixture(); await source.quote(context, { requestKey: 'first' });
    const corrected = { ...quote, plan: { ...quote.plan, segments: quote.plan.segments.map((s) => ({ ...s,
      segment: { ...s.segment, params: { ...s.segment.params, context: '0x1234' as const } } })) } };
    client.requote.mockResolvedValue(corrected);
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + SWAP_REFRESH_POLICY.routeRediscoveryMs + 1);
    try {
      expect((await source.quote(context, { requestKey: 'corrected' })).raw).toMatchObject({ quote: corrected });
      expect(client.search).toHaveBeenCalledTimes(1);
      await source.quote(context, { requestKey: 'next-tick' });
      expect(client.search).toHaveBeenCalledTimes(2);
    } finally { now.mockRestore(); }
  });
});

describe('aggregator quote and simulation contracts', () => {
  it.each(['0xf40e58b64b0982571ab67976e731d71bacca90c0', '0xced7aa50727f3cd251985b09a2080db056a8c0cc'] as const)(
    'binds custom hook %s to the configured adapter with empty data in both directions', (hooks) => {
      const source = ROBINHOOD_AGGREGATOR_SOURCES.v4Sources[0];
      const pool: Pool = { protocol: 2, source: source.manager, reader: source.stateView, pool: address(0), sourceIndex: 0n,
        key: { currency0: address(0), currency1: address(9), fee: 8388608, tickSpacing: 60, hooks } };
      const prepare = { context: { recipient: context.account!, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } };
      expect(bindCandidatePools([pool], deployment, prepare)).toEqual([{
        adapter: deployment.contracts.UniswapV4Adapter, forwardHookData: '0x', reverseHookData: '0x', forwardContext: '0x', reverseContext: '0x',
      }]);
      expect(() => bindCandidatePools([{ ...pool, source: address(90) }], deployment, prepare)).toThrow('AGGREGATOR_SOURCE_UNSUPPORTED');
      expect(() => bindCandidatePools([{ ...pool, reader: address(91) }], deployment, prepare)).toThrow('AGGREGATOR_SOURCE_UNSUPPORTED');
    });
  it.each([1, 2])('retries immediately after no-quote status %i instead of caching a liquidity error', async (status) => {
    const { source, client } = fixture();
    client.search.mockResolvedValueOnce({ ...result, status });
    await expect(source.quote(context, { requestKey: 'none' })).rejects.toThrow('NO_ROUTE');
    const recovered = await source.quote(context, { requestKey: 'retry' });
    expect(recovered.outputAmount).toBe(quote.amountOut.toString());
    expect(client.discover).toHaveBeenCalledTimes(2);
    expect(client.search).toHaveBeenCalledTimes(2);
    expect(client.requote).not.toHaveBeenCalled();
  });
  it.each(['exactIn', 'exactOut'] as const)('does not expand directories after a successful %s quote or cached refresh', async (quoteSide) => {
    const { source, client, expandCandidates } = fixture();
    const request = { ...context, quoteSide, receiveAmount: '2' };
    await source.quote(request, { requestKey: 'first' });
    await source.quote(request, { requestKey: 'refresh' });
    expect(client.discover).toHaveBeenCalledTimes(1);
    expect(client.search).toHaveBeenCalledTimes(1);
    expect(client.requote).not.toHaveBeenCalled();
    expect(expandCandidates).not.toHaveBeenCalled();
    expect(client.searchBatch).not.toHaveBeenCalled();
  });
  it.each([1, 2])('expands once only after completed search status %i, then quotes and caches the expanded route', async (status) => {
    const { source, client, expandCandidates } = fixture();
    const expanded = { ...emptyCandidates, discoveryComplete: true };
    client.search.mockResolvedValueOnce({ ...result, status });
    expandCandidates.mockResolvedValue(expanded);
    const eo = status === 2;
    const request = { ...context, quoteSide: eo ? 'exactOut' as const : 'exactIn' as const, receiveAmount: '2' };
    const found = await source.quote(request, { requestKey: 'fallback' });
    expect(found.outputAmount).toBe(quote.amountOut.toString());
    expect(expandCandidates).toHaveBeenCalledTimes(1);
    expect(client.search).toHaveBeenCalledTimes(2);
    expect(client.search.mock.invocationCallOrder[0]).toBeLessThan(expandCandidates.mock.invocationCallOrder[0]);
    expect(expandCandidates.mock.invocationCallOrder[0]).toBeLessThan(client.search.mock.invocationCallOrder[1]);
    expect(client.search.mock.calls[1]).toEqual([expect.objectContaining({ candidates: expanded }),
      eo ? 2n * 10n ** 18n : 10n ** 18n, eo, expect.anything(), expect.any(Function), expect.any(Function)]);
    await source.quote(request, { requestKey: 'cached' });
    expect(expandCandidates).toHaveBeenCalledTimes(1);
    expect(client.search).toHaveBeenCalledTimes(2);
    expect(client.requote).not.toHaveBeenCalled();
  });
  it('does not loop expansion or start background search when both rounds have no quote', async () => {
    const { source, client, expandCandidates } = fixture();
    client.search.mockResolvedValue({ ...result, status: 2 });
    expandCandidates.mockResolvedValue(emptyCandidates);
    await expect(source.quote(context, { requestKey: 'none' })).rejects.toThrow('NO_ROUTE');
    expect(expandCandidates).toHaveBeenCalledTimes(1);
    expect(client.search).toHaveBeenCalledTimes(2);
    expect(client.searchBatch).not.toHaveBeenCalled();
  });
  it.each(['rpc', 'oog', 'incomplete', 'partial', 'discovery'] as const)('does not expand after %s failure or incomplete evaluation', async (failure) => {
    const { source, client, expandCandidates } = fixture();
    if (failure === 'rpc' || failure === 'oog') client.search.mockRejectedValue(new Error(failure));
    else if (failure === 'discovery') client.discover.mockRejectedValue(new Error('directory timeout'));
    else client.search.mockResolvedValue({ ...result, status: failure === 'incomplete' ? 3 : 2, evaluationComplete: false });
    await expect(source.quote(context, { requestKey: failure })).rejects.toThrow('NO_ROUTE');
    expect(expandCandidates).not.toHaveBeenCalled();
  });
  it('discards a late expansion when a newer amount request has already succeeded', async () => {
    const { source, client, expandCandidates } = fixture();
    let finish!: (value: Candidates) => void;
    client.search.mockResolvedValueOnce({ ...result, status: 1 });
    expandCandidates.mockImplementationOnce(() => new Promise<Candidates>((resolve) => { finish = resolve; }));
    const old = expect(source.quote(context, { requestKey: 'old' })).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(expandCandidates).toHaveBeenCalledTimes(1));
    await source.quote({ ...context, payAmount: '2' }, { requestKey: 'new' });
    finish(emptyCandidates); await old;
    expect(client.search).toHaveBeenCalledTimes(2);
  });
  it('does not expand a search cancelled while the first quote was in flight', async () => {
    const { source, client, expandCandidates } = fixture();
    const controller = new AbortController();
    let finish!: (value: SearchResult) => void;
    client.search.mockImplementationOnce(() => new Promise<SearchResult>((resolve) => { finish = resolve; }));
    const old = expect(source.quote(context, { requestKey: 'cancelled', signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(client.search).toHaveBeenCalledTimes(1));
    controller.abort(); finish({ ...result, status: 1 }); await old;
    expect(expandCandidates).not.toHaveBeenCalled();
  });
  it('shares directory HTTP across three amount requests and only prices the latest, then uses the cached route', async () => {
    let finish!: (value: Response) => void;
    const request = vi.fn<typeof fetch>().mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const directory = new V4PoolDirectory({ chainId: 4663, endpoint: 'https://directory.example/pools', pageSize: 500,
      cacheMs: 30_000, timeoutMs: 1000 }, request);
    const { client } = fixture();
    const discover = vi.fn(async (discoveryRequest, _client, options) => {
      await directory.loadTokens([discoveryRequest.tokenOut], options);
      return client.discover(discoveryRequest);
    });
    const source = new AggregatorQuoteSource({ discover,
      selectCandidates: selectAggregatorCandidates, deployment: () => deployment, client: () => client as unknown as AggregatorClient });
    const firstController = new AbortController(), secondController = new AbortController();
    const first = expect(source.quote(context, { requestKey: 'amount-1', signal: firstController.signal })).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    firstController.abort(); await first;
    const second = expect(source.quote({ ...context, payAmount: '2' }, { requestKey: 'amount-2', signal: secondController.signal })).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(discover).toHaveBeenCalledTimes(2));
    secondController.abort(); await second;
    const latest = source.quote({ ...context, payAmount: '3' }, { requestKey: 'amount-3' });
    await vi.waitFor(() => expect(discover).toHaveBeenCalledTimes(3));
    finish(new Response(JSON.stringify({ schemaVersion: 4, chainId: 4663, tokens: [context.outputToken.address], status: 'READY',
      coverageStatus: 'COMPLETE', finalizedBlock: 100, finalizedBlockHash: `0x${'11'.repeat(32)}`, datasetRevision: 1, pools: [], nextCursor: null })));
    expect((await latest).requestKey).toBe('amount-3');
    expect(request).toHaveBeenCalledTimes(1);
    expect(client.discover).toHaveBeenCalledTimes(1);
    expect(client.search).toHaveBeenCalledTimes(1);
    expect(client.search.mock.calls[0][1]).toBe(3n * 10n ** 18n);
    await source.quote({ ...context, payAmount: '4' }, { requestKey: 'amount-4' });
    expect(discover).toHaveBeenCalledTimes(4); expect(request).toHaveBeenCalledTimes(1);
    expect(client.requote).toHaveBeenCalledTimes(1);
  });
  it('uses mode discovery for amount changes and isolates directory policy revisions', async () => {
    const { client } = fixture();
    const discover = vi.fn().mockResolvedValue(emptyCandidates);
    const create = (discoveryRevision: string) => new AggregatorQuoteSource({ discoveryRevision, discover,
      selectCandidates: selectAggregatorCandidates,
      deployment: () => deployment, client: () => client as unknown as AggregatorClient });
    const source = create('directory-a');
    await source.quote(context, { requestKey: 'directory-first' });
    await source.quote({ ...context, payAmount: '2' }, { requestKey: 'directory-cached' });
    expect(discover).toHaveBeenCalledTimes(2); expect(client.discover).not.toHaveBeenCalled();
    expect(client.requote).toHaveBeenCalledTimes(1);
    await create('directory-b').quote(context, { requestKey: 'directory-new-policy' });
    expect(discover).toHaveBeenCalledTimes(3);
  });
  it('applies the legacy UI offset without changing the quote, protection limits or execution request', async () => {
    const { source } = fixture();
    const ei = await source.quote(context, { requestKey: 'ei-offset' });
    const original = structuredClone(ei);
    expect(previewOutput(ei.preview, context.inputToken, context.outputToken)).toBe('2.016');
    expect(ei).toEqual(original);
    expect((ei.raw as RawAggregatorQuote).request.amount).toBe(quote.amountIn);
    expect((ei.raw as RawAggregatorQuote).request.limit).toBe(quote.amountOut * 99n / 100n);

    const eo = await source.quote({ ...context, quoteSide: 'exactOut', receiveAmount: '2' }, { requestKey: 'eo-offset' });
    const originalEo = structuredClone(eo);
    expect(previewInput(eo.preview, context.inputToken, context.outputToken)).toBe('1.00192');
    expect(eo).toEqual(originalEo);
    expect((eo.raw as RawAggregatorQuote).request.amount).toBe(quote.amountOut);
    expect((eo.raw as RawAggregatorQuote).request.limit).toBe(quote.amountIn * 101n / 100n);
  });

  it('uses raw token units for the shared UI and reports an EO maximum rather than fixed-payment compatibility', async () => {
    const { source } = fixture();
    const result = await source.quote({ ...context, quoteSide: 'exactOut', receiveAmount: '2' }, { requestKey: 'eo-ui' });
    expect(result.inputAmount).toBe(quote.amountIn.toString());
    expect(result.outputAmount).toBe(quote.amountOut.toString());
    expect(result.maxPayAmount).toBe((quote.amountIn * 101n / 100n).toString());
    expect(result.preview?.maxAmountIn).toBe(result.maxPayAmount);
    expect(result.preview?.requiredAmountIn).toBeUndefined();
    expect(result.fixedPayAmount).toBeUndefined();
  });
  it('keeps cache identity across amount changes, while isolating direction, deployment and account', () => {
    const key = aggregatorRouteKey(context, deployment);
    expect(aggregatorRouteKey({ ...context, payAmount: '2' }, deployment)).toBe(key);
    expect(aggregatorRouteKey({ ...context, quoteSide: 'exactOut' }, deployment)).not.toBe(key);
    expect(aggregatorRouteKey({ ...context, account: address(11) }, deployment)).not.toBe(key);
    expect(aggregatorRouteKey(context, { ...deployment, revision: 'test-2' })).not.toBe(key);
    const changed = { ...quote.plan, segments: quote.plan.segments.map((s) => ({ ...s, fundingAmount: 5n, amountInMax: 6n, amountOut: 7n })) };
    expect(stableHash(planStructure(changed))).toBe(stableHash(planStructure(quote.plan)));
    expect(planStructure(quote.plan).segments[0].segment.params.recipient).toBe(address(8));
  });
  it('publishes the cached route for a new amount before path refresh without losing filter diagnostics', async () => {
    const { client, source } = fixture();
    await source.quote(context, { requestKey: 'first' });
    const progress = vi.fn();
    const refreshed = await source.quote({ ...context, payAmount: '2' }, { requestKey: 'second', onProgress: progress });
    expect(client.discover).toHaveBeenCalledTimes(2);
    expect(client.search).toHaveBeenCalledTimes(2);
    expect(progress.mock.invocationCallOrder[0]).toBeLessThan(client.discover.mock.invocationCallOrder[1]);
    expect(client.requote).toHaveBeenCalledWith(planStructure(quote.plan), 2n * 10n ** 18n, false, expect.anything());
    expect(refreshed.inputAmount).toBe((2n * 10n ** 18n).toString());
    expect(refreshed.raw).toMatchObject({ depthFiltered: true, liquidityFiltered: true });
  });
  it.each(['exactIn', 'exactOut'] as const)('updates %s slippage locally but still reprices on the regular refresh', async (quoteSide) => {
    const { client, source } = fixture();
    const request = { ...context, quoteSide, receiveAmount: '2' };
    const first = await source.quote(request, { requestKey: 'first-limit' });
    const updatedContext = { ...request, slippageBps: 300 };
    const updated = await source.quote(updatedContext, { requestKey: 'updated-limit' });
    const raw = updated.raw as RawAggregatorQuote;
    expect(client.discover).toHaveBeenCalledTimes(1);
    expect(client.search).toHaveBeenCalledTimes(1);
    expect(client.requote).not.toHaveBeenCalled();
    expect(raw.quote).toEqual(quote);
    expect(raw.createdAt).toBe((first.raw as RawAggregatorQuote).createdAt);
    expect(raw.context.slippageBps).toBe(300);
    expect(raw.request).toEqual(aggregatorSwapRequest(updatedContext, quote, context.account!));
    expect(updated.requestKey).toBe('updated-limit');
    const now = vi.spyOn(Date, 'now').mockReturnValue(raw.createdAt + getSwapRefreshIntervalMs(context.chainId, 'quote'));
    try { await source.quote(updatedContext, { requestKey: 'periodic-refresh' }); } finally { now.mockRestore(); }
    expect(client.requote).toHaveBeenCalledTimes(1);
  });
  it.each(['exactIn', 'exactOut'] as const)('reuses a fresh confirmed %s quote without extending its timestamp', async (quoteSide) => {
    const f = fixture(), c = { ...context, quoteSide, receiveAmount: '2' };
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    try {
      const first = await f.source.quote(c, { requestKey: 'first' });
      const createdAt = (first.raw as RawAggregatorQuote).createdAt;
      for (const elapsed of [100, getSwapRefreshIntervalMs(4663, 'quote') - 1]) {
        now.mockReturnValue(createdAt + elapsed);
        const reused = await f.source.quote(c, { requestKey: `duplicate:${elapsed}` });
        expect(reused.requestKey).toBe(`duplicate:${elapsed}`);
        expect(reused.amountQuoteConfirmed).toBe(true);
        expect((reused.raw as RawAggregatorQuote).createdAt).toBe(createdAt);
        expect(reused.preview?.expiresAt).toBe(first.preview?.expiresAt);
        expect(reused.inputAmount).toBe(first.inputAmount);expect(reused.outputAmount).toBe(first.outputAmount);
      }
      expect(f.client.search).toHaveBeenCalledOnce();expect(f.client.requote).not.toHaveBeenCalled();
      now.mockReturnValue(createdAt + getSwapRefreshIntervalMs(4663, 'quote'));
      await f.source.quote(c, { requestKey: 'scheduled-refresh' });
      expect(f.client.requote).toHaveBeenCalledOnce();
    } finally { now.mockRestore(); }
  });
  it.each([
    { payAmount: '2' }, { quoteSide: 'exactOut' as const, receiveAmount: '2' },
    { account: address(45) }, { feeMode: 'FROM_OUTPUT' as const }, { feeConfigVersion: 'changed' },
    { outputToken: { ...context.outputToken, address: address(44) } },
  ])('does not reuse amounts after pricing identity changes: %j', async (change) => {
    const f = fixture();
    await f.source.quote(context, { requestKey: 'original' });
    await f.source.quote({ ...context, ...change }, { requestKey: 'changed' });
    expect(f.client.search.mock.calls.length + f.client.requote.mock.calls.length).toBeGreaterThan(1);
  });
  it('ignores the legacy RouteFi tax field without changing the aggregator EO target', async () => {
    const f = fixture(), eo = { ...context, quoteSide: 'exactOut' as const, receiveAmount: '2' };
    const first = await f.source.quote(eo, { requestKey: 'original' });
    const next = await f.source.quote({ ...eo, exactOutTaxBps: 300 }, { requestKey: 'legacy-tax' });
    expect(f.client.search).toHaveBeenCalledOnce();expect(f.client.requote).not.toHaveBeenCalled();
    expect(next.inputAmount).toBe(first.inputAmount);expect(next.outputAmount).toBe(first.outputAmount);
    expect((next.raw as RawAggregatorQuote).request.amount).toBe(2n * 10n ** 18n);
  });
  it.each(['recipient', 'tax', 'payer', 'revision', 'boundary'] as const)('rechecks prepared %s before reusing an amount', async (change) => {
    const f = fixture();
    let prepared = { account: context.account, revision: 'one', context: { recipient: context.account!, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 },
      boundaries: { first: { ...EMPTY_BOUNDARY } } };
    const source = new AggregatorQuoteSource({ deployment: () => deployment, client: () => f.client as unknown as AggregatorClient,
      selectCandidates: selectAggregatorCandidates, prepare: async () => prepared });
    await source.quote(context, { requestKey: 'original' });
    if (change === 'recipient') prepared = { ...prepared, context: { ...prepared.context, recipient: address(45) } };
    if (change === 'tax') prepared = { ...prepared, context: { ...prepared.context, finalTransferBps: 50 } };
    if (change === 'payer') prepared = { ...prepared, account: address(45) };
    if (change === 'revision') prepared = { ...prepared, revision: 'two' };
    if (change === 'boundary') prepared = { ...prepared, boundaries: { first: { ...prepared.boundaries.first, enabled: true, tokenIn: address(0), tokenOut: address(10) } } };
    await source.quote(context, { requestKey: 'changed' });
    expect(f.client.search.mock.calls.length + f.client.requote.mock.calls.length).toBeGreaterThan(1);
  });
  it('does not reuse expired amounts or another account when slippage changes', async () => {
    const { client, source } = fixture();
    const first = await source.quote(context, { requestKey: 'before-expiry' });
    const now = vi.spyOn(Date, 'now').mockReturnValue((first.raw as RawAggregatorQuote).createdAt + getSwapRefreshIntervalMs(context.chainId, 'quote'));
    try {
      await source.quote({ ...context, slippageBps: 200 }, { requestKey: 'expired' });
      expect(client.requote).toHaveBeenCalledTimes(1);
    } finally { now.mockRestore(); }
    await source.quote({ ...context, account: address(11), slippageBps: 300 }, { requestKey: 'other-account' });
    expect(client.discover).toHaveBeenCalledTimes(2);
  });
  it('does not reuse a confirmed amount after a different cached plan or a clock rollback', async () => {
    const f = fixture(), first = await f.source.quote(context, { requestKey: 'first' });
    const raw = first.raw as RawAggregatorQuote;
    await saveAggregatorRoute({ id: first.preview!.routeSnapshotKey!, plan: { ...quote.plan, feeNode: 1n },
      lastUsedAt: Date.now(), searchedAt: Date.now(), selectedAmount: quote.amountIn.toString(),
      diagnostics: { evaluationComplete: true, prunedByK: false, liquidityFiltered: false, depthFiltered: false } }, () => true);
    await f.source.quote(context, { requestKey: 'changed-plan' });
    expect(f.client.requote).toHaveBeenCalledOnce();
    const now = vi.spyOn(Date, 'now').mockReturnValue(raw.createdAt - 1);
    try { await f.source.quote(context, { requestKey: 'clock-rollback' }); } finally { now.mockRestore(); }
    expect(f.client.requote).toHaveBeenCalledTimes(2);
  });
  it('reprices new EO transfer evidence even within the refresh interval, then reuses the corrected amount', async () => {
    const { client, source } = fixture();
    const params = quote.plan.segments[0].segment.params;
    const plan = { ...quote.plan, segments: [{ ...quote.plan.segments[0], segment: { adapter: deployment.contracts.UniswapV2Adapter, params } }] };
    client.search.mockResolvedValue({ ...result, quote: { ...quote, plan } });
    const eo = { ...context, quoteSide: 'exactOut' as const, receiveAmount: '2' };
    await source.quote(eo, { requestKey: 'before-observation' });
    const id = keccak256(encodeAbiParameters(parseAbiParameters('address[],bytes[]'), [params.tokens, params.hopData]));
    const error = { data: encodeErrorResult({ abi: TRANSFER_OBSERVATION_ABI, errorName: 'TransferAmountMismatch',
      args: [deployment.contracts.UniswapV2Adapter, id, 1, 0n, params.tokens[1], 200n, 190n] }) };
    const refined = observeTransferMismatch(error, plan, { deployment, amount: quote.amountOut, account: context.account, recipient: context.account! })!;
    const corrected = { ...quote, plan: refined };
    client.requote.mockResolvedValue(corrected);
    const repriced = await source.quote(eo, { requestKey: 'observed' });
    expect(client.requote).toHaveBeenCalledTimes(1);
    expect((repriced.raw as RawAggregatorQuote).quote).toEqual(corrected);
    await source.quote({ ...eo, slippageBps: 300 }, { requestKey: 'corrected-limit' });
    expect(client.requote).toHaveBeenCalledTimes(1);
  });
  it('does not let late discovery supersede a newer amount request', async () => {
    const { client, source } = fixture();
    let finish!: (value: Candidates) => void;
    client.discover.mockImplementationOnce(() => new Promise<Candidates>((resolve) => { finish = resolve; }));
    const old = source.quote(context, { requestKey: 'old' });
    const rejection = expect(old).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(client.discover).toHaveBeenCalledTimes(1));
    await source.quote({ ...context, payAmount: '2' }, { requestKey: 'new' });
    finish(emptyCandidates);
    await rejection;
    expect(client.search).toHaveBeenCalledTimes(1);
  });
  it('corrects an observed EO route once across continuation progress and its final result', async () => {
    const { client, source } = fixture(), params = quote.plan.segments[0].segment.params;
    const plan = { ...quote.plan, segments: [{ ...quote.plan.segments[0], segment: { adapter: deployment.contracts.UniswapV2Adapter, params } }] };
    const scope = { deployment, amount: quote.amountOut, account: context.account, recipient: context.account! };
    const id = keccak256(encodeAbiParameters(parseAbiParameters('address[],bytes[]'), [params.tokens, params.hopData]));
    const refined = observeTransferMismatch({ data: encodeErrorResult({ abi: TRANSFER_OBSERVATION_ABI, errorName: 'TransferAmountMismatch',
      args: [deployment.contracts.UniswapV2Adapter, id, 1, 0n, params.tokens[1], 200n, 190n] }) }, plan, scope)!;
    expect(applyTransferObservations(refined, scope)).toBe(refined);
    const corrected = { ...quote, plan: refined, amountIn: quote.amountIn + 10n };
    client.requote.mockResolvedValue(corrected);
    const stamp = Date.now();
    client.search.mockImplementationOnce(async (...args) => {
      const publish = args[5] as (r: SearchResult & { quotedAt: number }) => Promise<void>;
      const partial = { ...result, quote: { ...quote, plan }, quotedAt: stamp, evaluationComplete: false };
      await publish(partial);
      // Each continuation decodes a new object, but its pinned block and selected route are identical.
      const final = { ...partial, quote: structuredClone(partial.quote), evaluationComplete: true };
      await publish(final);return final;
    });
    const found = await source.quote({ ...context, quoteSide: 'exactOut', receiveAmount: '2' }, { requestKey: 'eo-continuation' });
    expect(client.requote).toHaveBeenCalledOnce();expect((found.raw as RawAggregatorQuote).quote).toEqual(corrected);
    expect((found.raw as RawAggregatorQuote).evaluationComplete).toBe(true);
  });
  it('runs real EO with the original net goal and msg.value ceiling, never converts it to EI', async () => {
    const eo = { ...context, quoteSide: 'exactOut' as const, receiveAmount: '2' };
    const request = aggregatorSwapRequest(eo, quote, address(8));
    const actual = { inputDebited: request.limit, inputRefundReceived: request.limit - quote.amountIn, amountInSpent: quote.amountIn,
      amountOutReceived: request.amount, feeToken: quote.feeToken, feeReceived: quote.feeAmount, refunds: [{ token: address(0), amount: request.limit - quote.amountIn }] };
    const call = vi.fn().mockResolvedValue({ data: encodeFunctionResult({ abi: EXECUTOR_ABI, functionName: 'swapExactOutput', result: actual }) });
    const client = new AggregatorClient(deployment, { call } as unknown as AggregatorRpc);
    expect(await client.simulate(request, true, address(8))).toEqual(actual);
    const sent = call.mock.calls[0][0];
    expect(sent).toMatchObject({ account: address(8), to: deployment.contracts.SwapExecutor, value: request.limit, blockTag: 'latest', batch: false });
    const decoded = decodeFunctionData({ abi: EXECUTOR_ABI, data: sent.data });
    expect(decoded.functionName).toBe('swapExactOutput');
    expect(decoded.args?.[0]).toEqual(request);
  });
  it('EO measures extra net input cost and does not subtract intermediate refunds or infer zero tax from a met target', () => {
    const request = { ...aggregatorSwapRequest({ ...context, quoteSide: 'exactOut' }, quote, address(8)), amount: 200n, limit: 150n };
    const reference = { ...quote, amountIn: 100n, amountOut: 200n };
    const actual = { inputDebited: 130n, inputRefundReceived: 20n, amountInSpent: 110n, amountOutReceived: 200n,
      feeToken: quote.feeToken, feeReceived: 1n, refunds: [{ token: address(0), amount: 20n }, { token: address(11), amount: 50000n }] };
    expect(analyzeAggregatorSimulation(request, reference, actual, true)).toEqual({ additionalInputBps: 1000 });
    expect(() => analyzeAggregatorSimulation(request, reference, { ...actual, amountInSpent: 0n }, true)).toThrow('ACCOUNTING_INVALID');
    expect(() => analyzeAggregatorSimulation(request, reference, { ...actual, amountOutReceived: 199n }, true)).toThrow('NET_TARGET_MISSED');
  });
  it('EO account measurement executes the supplied quote once without a redundant requote or EI fallback', async () => {
    const { source } = fixture();
    const result = await source.quote({ ...context, quoteSide: 'exactOut', receiveAmount: '2' }, { requestKey: 'eo' });
    const raw = result.raw as RawAggregatorQuote;
    const original = structuredClone(raw.request);
    const simulated = { inputDebited: raw.request.limit, inputRefundReceived: raw.request.limit - quote.amountIn,
      amountInSpent: quote.amountIn, amountOutReceived: quote.amountOut, feeToken: quote.feeToken, feeReceived: quote.feeAmount,
      refunds: [{ token: address(0), amount: raw.request.limit - quote.amountIn }] };
    const client = { requote: vi.fn().mockResolvedValue(quote), simulate: vi.fn().mockResolvedValue(simulated) };
    const request = { raw, account: address(8), recipient: address(8), diagnosticLimit: raw.request.limit, client: client as unknown as AggregatorClient };
    const evidence = await measureAggregatorTax(request);
    expect(evidence.additionalInputBps).toBe(0);
    expect(evidence.outputDeductionBps).toBeUndefined();
    expect(client.requote).not.toHaveBeenCalled();
    expect(client.simulate).toHaveBeenCalledWith(expect.objectContaining({ amount: raw.request.amount, plan: quote.plan }), true, address(8));
    expect(raw.request).toEqual(original);
    await expect(measureAggregatorTax({ ...request, recipient: address(10) })).rejects.toThrow('RECIPIENT_CHANGED');
    expect(client.simulate).toHaveBeenCalledTimes(1);
    client.simulate.mockRejectedValue(new Error('HOOK_REJECTED'));
    await expect(measureAggregatorTax(request)).rejects.toThrow('HOOK_REJECTED');
    expect(client.simulate).toHaveBeenCalledTimes(2);
    expect(client.simulate.mock.calls.every((call) => call[1] === true)).toBe(true);
  });

  it('refines EO from a real transfer observation, retaining target and budget; never caches a token-wide rate', async () => {
    const plan = structuredClone(quote.plan);
    plan.segments[0].segment.adapter = deployment.contracts.UniswapV2Adapter;
    const params = plan.segments[0].segment.params;
    const id = keccak256(encodeAbiParameters(parseAbiParameters('address[],bytes[]'), [params.tokens, params.hopData]));
    const error = { cause: { data: encodeErrorResult({ abi: TRANSFER_OBSERVATION_ABI, errorName: 'TransferAmountMismatch',
      args: [deployment.contracts.UniswapV2Adapter, id, 1, 0n, params.tokens[1], 200n, 190n] }) } };
    const scope = { deployment, amount: 200n, account: address(8), recipient: address(8) };
    const refined = observeTransferMismatch(error, plan, scope)!;
    expect(decodeAbiParameters(parseAbiParameters('(uint16 fundingBps,uint16[] outputBps,uint16[] paymentBps)'), refined.segments[0].segment.params.context)[0].outputBps).toEqual([500]);
    expect(applyTransferObservations(plan, { ...scope, amount: 201n })).toBe(plan);
    expect(applyTransferObservations(plan, { ...scope, recipient: address(10) })).toBe(plan);
    expect(applyTransferObservations(plan, { ...scope, account: address(10) })).toBe(plan);
    expect(observeTransferMismatch(error, refined, scope)).toBeUndefined();
    clearTransferObservationsForTests();
    const eo = { ...context, quoteSide: 'exactOut' as const, receiveAmount: '2' };
    const initial = { ...quote, plan, amountIn: 100n, amountOut: 200n };
    const repriced = { ...initial, plan: refined, amountIn: 106n };
    const raw: RawAggregatorQuote = { kind: 'swap-aggregator-v1', deployment, context: eo,
      quoteContext: { recipient: address(8), finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 }, quote: initial,
      createdAt: Date.now(), routeHash: stableHash(plan), request: { ...aggregatorSwapRequest(eo, initial, address(8)), limit: 110n },
      evaluationComplete: true, depthFiltered: false, liquidityFiltered: false, prunedByK: false };
    const actual = { inputDebited: 106n, inputRefundReceived: 0n, amountInSpent: 106n, amountOutReceived: 200n, feeToken: quote.feeToken, feeReceived: 0n, refunds: [] };
    const client = { requote: vi.fn().mockResolvedValue(repriced),
      simulate: vi.fn().mockRejectedValueOnce(error).mockResolvedValue(actual) };
    const measured = await measureAggregatorTax({ raw, account: address(8), recipient: address(8), diagnosticLimit: 110n, client: client as unknown as AggregatorClient });
    expect(measured.additionalInputBps).toBe(600);
    expect(client.simulate).toHaveBeenCalledTimes(2);
    for (const [request, mode, account] of client.simulate.mock.calls) {
      expect(request).toMatchObject({ amount: 200n, limit: 110n, recipient: address(8) });
      expect(mode).toBe(true); expect(account).toBe(address(8));
    }
    expect(raw.request.plan).toEqual(plan);
    clearTransferObservationsForTests();
    client.requote.mockReset().mockResolvedValue({ ...repriced, amountIn: 111n });
    client.simulate.mockReset().mockRejectedValueOnce(error);
    await expect(measureAggregatorTax({ raw, account: address(8), recipient: address(8), diagnosticLimit: 110n, client: client as unknown as AggregatorClient })).rejects.toThrow('BUDGET_INVALID');
    expect(client.simulate).toHaveBeenCalledTimes(1);
    expect(applyTransferObservations(plan, scope)).not.toBe(plan);
  });
});

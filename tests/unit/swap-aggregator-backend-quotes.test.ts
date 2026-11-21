import { beforeEach, expect, it, vi } from 'vitest';
import { backendQuotes, readQuoteStream, validateServerPlan } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/backend-quotes';
import { encodeQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-wire';
import { AggregatorClient, stableHash, planStructure } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { createDiscoveryRequest, EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { getAggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/config';
import { parseCandidates } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { RouteQuote, RoutesRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { AggregatorQuoteSource } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-source';
import { clearAggregatorRouteMemoryForTests } from '../../src/ecosystems/evm/domains/swap-aggregator/route-cache';
import { withSelectionQuote } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/selection-quote';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { CandidateStreamRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { QuoteStreamEvent } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-wire';
import { historyLegs, historyRouteId, HISTORY_ROUTE_MS } from '../../src/ecosystems/evm/domains/swap-aggregator/history-route';
import { assertAdapterConfig, resetQuoteConfigForTests, ADAPTER_CONFIG_CHANGED } from '../../src/ecosystems/evm/domains/swap-aggregator/adapter-config';
const a = '0x55d398326f99059ff775485246999027b3197955', b = '0x46f2564e0fa8248d15125e7e54173cfbdef91be7';
const deployment = getAggregatorDeployment(56)!, client = new AggregatorClient(deployment), request = createDiscoveryRequest(56, a, b);
const q:RouteQuote = { amountIn: 10n, amountOut: 20n, feeToken: a, feeAmount: 0n, plan: { feeNode: 0n, segments: [
 { segment: { adapter: deployment.contracts.PancakeV2Adapter!, params: { tokens: [a, b], hopData: ['0x'], recipient: a, context: '0x' } },
 fundingAmount: 10n, amountInMax: 10n, amountOut: 20n }] } };
const context = { recipient: a, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } as const;
beforeEach(() => { clearAggregatorRouteMemoryForTests();resetQuoteConfigForTests(); });

it('accepts Metric only after its chain deployment is enabled', () => {
 const adapter = '0x1111111111111111111111111111111111111111';
 const input:CandidateStreamRequest = { version: 1, requestId: 'metric', chainId: 56, tokenIn: a, tokenOut: b, amount: '10', exactOutput: false, maxHops: 4,
  context, first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY, knownPools: [], children: [], tokenDecimals: {} };
 const quote = { ...q, plan: { ...q.plan, segments: q.plan.segments.map((s) => ({ ...s, segment: { ...s.segment, adapter } })) } } as RouteQuote;
 expect(() => validateServerPlan(quote, input, client)).toThrow(ADAPTER_CONFIG_CHANGED);
 const enabled = new AggregatorClient({ ...deployment, metric: { factory: '0x2a53833cc95548cf52c7b159110e22d3a9018f32', adapter } });
 expect(() => validateServerPlan(quote, input, enabled)).not.toThrow();
});

function streamFixture(exactOutput = false) {
 const quoteContext: QuoteRequestContext = { chainId: 56, account: a,
  inputToken: { address: a, chainId: 56, decimals: 0, symbol: 'USDT' }, outputToken: { address: b, chainId: 56, decimals: 0, symbol: 'TOKEN' },
  payAmount: exactOutput ? '' : '10', receiveAmount: exactOutput ? '10' : '', quoteSide: exactOutput ? 'exactOut' : 'exactIn', slippageBps: 100, feeMode: 'FROM_INPUT' };
 const streams: { input: CandidateStreamRequest; signal: AbortSignal; emitQuote: (unknownAdapter?: boolean) => void; emitHistory: (ageMs?: number) => void; end: (hasQuote?: boolean) => void }[] = [];
 const fetcher = vi.fn(async (_url, init) => {
  const input = parseCandidates(String(init?.body)) as CandidateStreamRequest;
  return new Response(new ReadableStream<Uint8Array>({
   start(controller) {
    let sequence = 0;
    const emit = (event: Omit<QuoteStreamEvent, 'version' | 'requestId' | 'sequence'>) =>
     controller.enqueue(new TextEncoder().encode(JSON.stringify({ ...event, version: 1, requestId: input.requestId, sequence: ++sequence }) + '\n'));
    streams.push({ input, signal: init!.signal as AbortSignal,
     emitHistory(ageMs = 1000) {
      const legs = historyLegs(q.plan, deployment), observedAt = Date.now() - ageMs;
      emit({ type: 'history', routeId: historyRouteId(legs), route: { legs, observedAt, expiresAt: observedAt + HISTORY_ROUTE_MS } } as QuoteStreamEvent);
     },
     emitQuote(unknownAdapter = false) {
      const at = Date.now(), amount = BigInt(input.amount), quote = { ...q,
       amountIn: input.exactOutput ? amount / 2n : amount, amountOut: input.exactOutput ? amount : amount * 2n };
      if (unknownAdapter) quote.plan = { ...quote.plan, segments: quote.plan.segments.map((s) => ({ ...s, segment: { ...s.segment, adapter: '0x1111111111111111111111111111111111111111' } })) };
      emit({ type: 'quote', quote: encodeQuote(quote), routeId: stableHash(planStructure(quote.plan)), quotedAt: at, expiresAt: at + 5000 } as QuoteStreamEvent);
     },
     end(hasQuote = true) { emit({ type: 'end', complete: true, sourcesComplete: true, evaluationComplete: true, hasQuote } as QuoteStreamEvent);controller.close(); },
    });
   },
  }));
 }) as typeof fetch;
 const client = new AggregatorClient(deployment);
 const rpc = vi.spyOn(client, 'call').mockRejectedValue(Error('NO_FRONTEND_RPC'));
 const scope = (c: QuoteRequestContext) => stableHash([c.chainId, c.account, c.recipient, c.inputToken, c.outputToken, c.quoteSide]);
 const source = withSelectionQuote(new AggregatorQuoteSource({
  deployment: () => deployment, client: () => client, serverQuotes: () => true, selectCandidates: vi.fn(),
  candidateStages: (req, cli, options) => backendQuotes(req, cli, options, 'https://example.test/v3/quote', [], fetcher),
 }), scope, () => true);
 return { source, quoteContext, streams, fetcher, rpc, client };
}

it('an adapter update after a displayed quote rejects the round instead of returning the old winner, and blocks further HTTP/RPC', async () => {
 const f = streamFixture(), progress = vi.fn(), running = f.source.quote(f.quoteContext, { requestKey: 'update', onProgress: progress });
 const rejected = expect(running).rejects.toThrow(ADAPTER_CONFIG_CHANGED);
 await vi.waitFor(() => expect(f.streams).toHaveLength(1));f.streams[0].emitQuote();
 await vi.waitFor(() => expect(progress).toHaveBeenCalledOnce());f.streams[0].emitQuote(true);
 await rejected;
 await expect(f.source.quote({ ...f.quoteContext, payAmount: '11' }, { requestKey: 'next' })).rejects.toThrow(ADAPTER_CONFIG_CHANGED);
 expect(f.fetcher).toHaveBeenCalledOnce();expect(f.rpc).not.toHaveBeenCalled();
});

it.each([false, true])('prices one historical path with the current amount, in parallel with the stream (EO=%s)', async (eo) => {
 const f = streamFixture(eo), progress = vi.fn();let release!:(r:unknown) => void;
 f.rpc.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
 const running = f.source.quote(f.quoteContext, { requestKey: 'history', onProgress: progress });
 await vi.waitFor(() => expect(f.streams).toHaveLength(1));
 expect(f.streams[0].input.history).toBe(true);f.streams[0].emitHistory();
 expect(f.streams[0].input.metric).toBe(deployment.metric ? true : undefined);
 await vi.waitFor(() => expect(f.rpc).toHaveBeenCalledOnce());
 const [, , method, args] = f.rpc.mock.calls[0];
 expect(method).toBe(eo ? 'quoteRoutesExactOutput' : 'quoteRoutesExactInput');
 const [payload] = args as [RoutesRequest];expect(payload.routes).toHaveLength(1);expect(payload.amount).toBe(10n);
 expect(payload.routes[0][0].context).toBe('0x');expect(payload.context.recipient).toBe(a);
 // The slow historical RPC does not delay the live stream's first quote.
 f.streams[0].emitQuote();await vi.waitFor(() => expect(progress).toHaveBeenCalled());
 f.streams[0].end();
 release({ result: { status: 0, quote: { ...q, amountIn: eo ? 6n : 10n, amountOut: eo ? 10n : 19n } }, evaluated: 1n, done: true, retryRequired: false });
 const result = await running;
 expect(result.inputAmount).toBe(eo ? '5' : '10');expect(result.outputAmount).toBe(eo ? '10' : '20');
 expect(f.fetcher).toHaveBeenCalledOnce();expect(f.rpc).toHaveBeenCalledOnce();
});

it.each([false, true])('publishes an executable quote from six-day history before any live quote or end, without cached pools (EO=%s)', async (eo) => {
 const f = streamFixture(eo), progress = vi.fn();let release!:(r:unknown) => void, settled = false;
 f.rpc.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
 const running = f.source.quote(f.quoteContext, { requestKey: 'aged-history', onProgress: progress }).then((r) => { settled = true;return r; });
 await vi.waitFor(() => expect(f.streams).toHaveLength(1));
 expect(f.streams[0].input.knownPools).toEqual([]);
 f.streams[0].emitHistory(6 * 24 * 60 * 60 * 1000);
 await vi.waitFor(() => expect(f.rpc).toHaveBeenCalledOnce());
 const [, , method, args, account] = f.rpc.mock.calls[0], [payload] = args as [RoutesRequest];
 expect(method).toBe(eo ? 'quoteRoutesExactOutput' : 'quoteRoutesExactInput');
 expect(payload.routes).toHaveLength(1);expect(payload.amount).toBe(10n);expect(account).toBe(a);
 expect(progress).not.toHaveBeenCalled();
 const quote = { ...q, amountIn: eo ? 5n : 10n, amountOut: eo ? 10n : 20n };
 release({ result: { status: 0, quote }, evaluated: 1n, done: true, retryRequired: false });
 await vi.waitFor(() => expect(progress).toHaveBeenCalledOnce());
 const first = progress.mock.calls[0][0];
 expect(first.amountQuoteConfirmed).toBe(true);
 expect(first.raw.request.plan).toEqual(quote.plan);
 expect(first.raw.request.amount).toBe(10n);
 expect(first.raw.request.limit).toBe(eo ? 6n : 19n);
 expect(first.raw.evaluationComplete).toBe(false);
 expect(settled).toBe(false);expect(f.streams[0].signal.aborted).toBe(false);
 // Empty live discovery must not erase a successful historical-route quote.
 f.streams[0].end(false);
 expect((await running).outputAmount).toBe(eo ? '10' : '20');
 expect(f.rpc).toHaveBeenCalledOnce();expect(f.fetcher).toHaveBeenCalledOnce();
});

it('cancelling while historical pricing is pending prevents a late quote from becoming executable', async () => {
 const f = streamFixture(), progress = vi.fn(), controller = new AbortController();let release!:(r:unknown) => void;
 f.rpc.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
 const running = f.source.quote(f.quoteContext, { requestKey: 'cancel-history', onProgress: progress, signal: controller.signal });
 const cancelled = expect(running).rejects.toMatchObject({ name: 'AbortError' });
 await vi.waitFor(() => expect(f.streams).toHaveLength(1));f.streams[0].emitHistory();
 await vi.waitFor(() => expect(f.rpc).toHaveBeenCalledOnce());controller.abort();
 release({ result: { status: 0, quote: q }, evaluated: 1n, done: true, retryRequired: false });
 await cancelled;
 // The shared stream stays available briefly for a replacement subscriber.
 await vi.waitFor(() => expect(f.streams[0].signal.aborted).toBe(true));
 expect(progress).not.toHaveBeenCalled();
});

it('a failed historical route leaves live quotes available; later history of an already priced path adds no RPC', async () => {
 const f = streamFixture(), progress = vi.fn(), running = f.source.quote(f.quoteContext, { requestKey: 'failed-history', onProgress: progress });
 await vi.waitFor(() => expect(f.streams).toHaveLength(1));f.streams[0].emitHistory();
 await vi.waitFor(() => expect(f.rpc).toHaveBeenCalledOnce());f.streams[0].emitQuote();f.streams[0].end();
 expect((await running).outputAmount).toBe('20');
 clearAggregatorRouteMemoryForTests();
 const other = streamFixture(), next = other.source.quote(other.quoteContext, { requestKey: 'live-first', onProgress: progress });
 await vi.waitFor(() => expect(other.streams).toHaveLength(1));other.streams[0].emitQuote();
 await vi.waitFor(() => expect(progress).toHaveBeenCalledTimes(2));other.streams[0].emitHistory();other.streams[0].end();
 await next;expect(other.rpc).not.toHaveBeenCalled();
});

it('does not mark a pending historical RPC as source-only waiting after a live quote', async () => {
 const waiting = vi.fn();let finish!:() => void;
 const at = Date.now() - 1000, legs = historyLegs(q.plan, deployment);
 const fetcher = vi.fn(async (_url, init) => {
  const { requestId } = parseCandidates(String(init?.body)) as CandidateStreamRequest;
  const events = [{ type: 'history', routeId: historyRouteId(legs), route: { legs, observedAt: at, expiresAt: at + HISTORY_ROUTE_MS } },
   { type: 'quote', routeId: stableHash(planStructure(q.plan)), quote: encodeQuote(q), quotedAt: at, expiresAt: at + 5000 },
   { type: 'end', complete: true, sourcesComplete: true, evaluationComplete: true, hasQuote: true }];
  return new Response(events.map((e, i) => JSON.stringify({ ...e, version: 1, requestId, sequence: i + 1 }) + '\n').join(''));
 }) as typeof fetch;
 const stream = backendQuotes(request, client, { amount: 10n, exactOutput: false, context, tokens: [], current: () => true, onSourceWait: waiting,
  onHistoryRoute: () => new Promise<void>((resolve) => { finish = resolve; }) }, 'https://example.test/v3/quote', [], fetcher);
 expect((await stream.next()).value?.result.quote).toEqual(q);
 const done = stream.next();await Promise.resolve();
 expect(waiting).toHaveBeenLastCalledWith(false);
 finish();expect((await done).done).toBe(true);
});

it.each([false, true])('joins a pending selection stream for the same amount (EO=%s) without a second POST', async (eo) => {
 const f = streamFixture(eo), selection = new AbortController(), onRate = vi.fn(), onProgress = vi.fn();
 const seed = f.source.selection!.warmup(f.quoteContext, { signal: selection.signal, onRate });
 const cancelled = expect(seed).rejects.toMatchObject({ name: 'AbortError' });
 await vi.waitFor(() => expect(f.streams).toHaveLength(1));
 selection.abort();await cancelled;
 const pending = f.source.quote({ ...f.quoteContext, slippageBps: 200 }, { requestKey: 'actual', onProgress });
 f.streams[0].emitQuote();
 await vi.waitFor(() => expect(onProgress).toHaveBeenCalled());
 expect(f.streams[0].signal.aborted).toBe(false);
 f.streams[0].end();
 expect((await pending).requestKey).toBe('actual');
 expect(onRate).not.toHaveBeenCalled();expect(f.fetcher).toHaveBeenCalledOnce();expect(f.rpc).not.toHaveBeenCalled();
});

it('shows the prequote before full completion and joins its stream when the user enters the same amount', async () => {
 const f = streamFixture(), onRate = vi.fn();
 const seed = f.source.selection!.warmup(f.quoteContext, { signal: new AbortController().signal, onRate });
 await vi.waitFor(() => expect(f.streams).toHaveLength(1));f.streams[0].emitQuote();
 await vi.waitFor(() => expect(onRate).toHaveBeenCalled());
 const progress = vi.fn(), pending = f.source.quote(f.quoteContext, { requestKey: 'after-first', onProgress: progress });
 await vi.waitFor(() => expect(progress).toHaveBeenCalled());
 f.streams[0].end();await seed;await pending;
 // A completed round already compared all sources, so an immediate same-amount request uses its current result.
 await f.source.quote(f.quoteContext, { requestKey: 'after-full' });
 expect(f.fetcher).toHaveBeenCalledOnce();expect(f.rpc).not.toHaveBeenCalled();
});

it.each([false, true])('cancels the seed for a different amount, then shares formal request replacements (EO=%s)', async (eo) => {
 const f = streamFixture(eo), seed = f.source.selection!.warmup(f.quoteContext, { signal: new AbortController().signal, onRate: vi.fn() });
 await vi.waitFor(() => expect(f.streams).toHaveLength(1));
 const actual = { ...f.quoteContext, ...(eo ? { receiveAmount: '20' } : { payAmount: '20' }) }, controller = new AbortController();
 const first = f.source.quote(actual, { requestKey: 'first', signal: controller.signal });
 const cancelledFirst = expect(first).rejects.toMatchObject({ name: 'AbortError' });
 await seed;await vi.waitFor(() => expect(f.streams).toHaveLength(2));
 expect(f.streams[0].signal.aborted).toBe(true);
 controller.abort();await cancelledFirst;
 const latest = f.source.quote({ ...actual, slippageBps: 300 }, { requestKey: 'replacement' });
 f.streams[1].emitQuote();f.streams[1].end();
 expect((await latest)[eo ? 'outputAmount' : 'inputAmount']).toBe('20');
 expect(f.streams.map((s) => s.input.amount)).toEqual(['10', '20']);
 expect(f.fetcher).toHaveBeenCalledTimes(2);expect(f.rpc).not.toHaveBeenCalled();
});

it.each([false, true])('skips an undispatched seed when a quick amount takes over immediately (EO=%s)', async (eo) => {
 const f = streamFixture(eo), onRate = vi.fn();
 const seed = f.source.selection!.warmup(f.quoteContext, { signal: new AbortController().signal, onRate });
 const actual = { ...f.quoteContext, ...(eo ? { receiveAmount: '20' } : { payAmount: '20' }) };
 const pending = f.source.quote(actual, { requestKey: 'quick-amount' });
 await seed;await vi.waitFor(() => expect(f.streams).toHaveLength(1));
 expect(f.streams[0].input.amount).toBe('20');
 f.streams[0].emitQuote();f.streams[0].end();
 expect((await pending)[eo ? 'outputAmount' : 'inputAmount']).toBe('20');
 expect(onRate).not.toHaveBeenCalled();expect(f.fetcher).toHaveBeenCalledOnce();expect(f.rpc).not.toHaveBeenCalled();
});

it('consumes a winning quote without frontend path RPC and retains the original timestamp and end coverage', async () => {
 const at = Date.now() - 500, onCoverage = vi.fn(), rpc = vi.spyOn(client, 'search').mockRejectedValue(Error('NO_PATH_RPC'));
 const fetcher = vi.fn(async (_url, init) => {
  const input = parseCandidates(String(init?.body)) as { requestId: string };
  return new Response(JSON.stringify({ version: 1, requestId: input.requestId, sequence: 1, type: 'quote', quote: encodeQuote(q),
    routeId: stableHash(planStructure(q.plan)), quotedAt: at, expiresAt: at + 5000 }) + '\n' +
    JSON.stringify({ version: 1, requestId: input.requestId, sequence: 2, type: 'end', sourcesComplete: true, evaluationComplete: true, complete: true, hasQuote: true }) + '\n');
 }) as typeof fetch;
 const stages = [];
 for await (const s of backendQuotes(request, client, { amount: 10n, exactOutput: false, context, tokens: [], current: () => true, onCoverage },
  'https://example.test/v3/quote', [], fetcher))stages.push(s);
 expect(stages).toHaveLength(1);expect(stages[0].quotedAt).toBe(at);expect(stages[0].result.quote).toEqual(q);
 expect(onCoverage).toHaveBeenLastCalledWith(true);expect(rpc).not.toHaveBeenCalled();rpc.mockRestore();
});
it.each([
 [400, ADAPTER_CONFIG_CHANGED, true], [400, 'INVALID_REQUEST_OR_CHAIN', false], [503, 'CANDIDATE_SERVICE_UNAVAILABLE', false],
] as const)('only an explicit fixed-boundary mismatch blocks the chain (%s/%s)', async (status, error, changed) => {
 const fetcher = vi.fn(async () => Response.json({ error }, { status }));
 const stream = backendQuotes(request, client, { amount: 10n, exactOutput: false, context, tokens: [], current: () => true }, 'https://example.test/v3/quote', [], fetcher);
 await expect(stream.next()).rejects.toThrow(changed ? ADAPTER_CONFIG_CHANGED : `QUOTE_HTTP_${status}`);
 if (changed) expect(() => assertAdapterConfig(56)).toThrow(ADAPTER_CONFIG_CHANGED);
 else expect(() => assertAdapterConfig(56)).not.toThrow();
 expect(fetcher).toHaveBeenCalledOnce();
});
it('delivers a quote before end and cancels the unfinished stream when the consumer stops', async () => {
 const cancelled = vi.fn(), at = Date.now();
 const fetcher = vi.fn(async (_url, init) => {
  const input = parseCandidates(String(init?.body)) as { requestId: string };
  return new Response(new ReadableStream({
   start(c) {
 c.enqueue(new TextEncoder().encode(JSON.stringify({ version: 1, requestId: input.requestId, sequence: 1, type: 'quote',
    quote: encodeQuote(q), routeId: stableHash(planStructure(q.plan)), quotedAt: at, expiresAt: at + 5000 }) + '\n'));
},
   cancel: cancelled,
  }));
 }) as typeof fetch;
 const stream = backendQuotes(request, client, { amount: 10n, exactOutput: false, context, tokens: [], current: () => true },
  'https://example.test/v3/quote', [], fetcher);
 expect((await stream.next()).value?.result.quote).toEqual(q);
 await stream.return(undefined);expect(cancelled).toHaveBeenCalledOnce();
});
it('rejects duplicate sequences, mixed request ids, truncated streams and renewed expiry', async () => {
 const base = { version: 1, requestId: 'one', sequence: 1, type: 'quote', quote: encodeQuote(q), routeId: stableHash(planStructure(q.plan)), quotedAt: Date.now(), expiresAt: Date.now() + 5000 };
 for (const lines of [[base], [{ ...base, requestId: 'other' }], [base, base], [{ ...base, expiresAt: base.quotedAt + 5001 }]]) {
  const read = async () => { for await (const _e of readQuoteStream(new Response(lines.map((e) => JSON.stringify(e) + '\n').join('')), 'one', new AbortController().signal)) { /* consume until the invalid event rejects */ } };
  await expect(read()).rejects.toThrow();
 }
});
it('validates the execution adapter and request amount even when some optional chain adapters are absent', () => {
 const input = { version: 1, requestId: 'test', chainId: 56, tokenIn: a, tokenOut: b, amount: '10', exactOutput: false, maxHops: 4, context,
  first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY, knownPools: [], tokenDecimals: {}, children: [] } as const;
 expect(() => validateServerPlan(q, input, client)).not.toThrow();
 expect(() => validateServerPlan({ ...q, amountIn: 11n }, input, client)).toThrow('QUOTE_STREAM_AMOUNT');
 expect(() => validateServerPlan({ ...q, plan: { ...q.plan, segments: q.plan.segments.map((s) => ({ ...s, segment: { ...s.segment, adapter: b } })) } }, input, client)).toThrow(ADAPTER_CONFIG_CHANGED);
});

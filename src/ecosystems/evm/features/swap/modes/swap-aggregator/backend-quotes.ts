import { stableHash, planStructure, bindCandidatePools, type AggregatorClient } from '../../../../domains/swap-aggregator/client';
import { createRouteEdges, matchesBoundary } from '../../../../domains/swap-aggregator/route-enumeration';
import { getAggregatorProfile } from '../../../../domains/swap-aggregator/config/profiles';
import { EMPTY_BOUNDARY } from '../../../../domains/swap-aggregator/candidate-request';
import { stringifyCandidates, type CandidateStreamRequest } from '../../../../domains/swap-aggregator/layered-types';
import { decodeQuote, type QuoteStreamEvent } from '../../../../domains/swap-aggregator/quote-wire';
import type { AggregatorCandidateOptions } from '../../../../domains/swap-aggregator/quote-source';
import type { DiscoveryRequest, FastQuoteStage, Pool, RouteQuote } from '../../../../domains/swap-aggregator/types';
import { parseRetryAfter, wait } from '../../../../../../shared/http/source-transport';
import { historyRouteId, validateHistoryRoute } from '../../../../domains/swap-aggregator/history-route';
import { adapterRoles, ADAPTER_CONFIG_CHANGED, assertAdapterConfig, rejectAdapterConfig } from '../../../../domains/swap-aggregator/adapter-config';

export async function* readQuoteStream(response: Response, requestId: string, signal: AbortSignal): AsyncGenerator<QuoteStreamEvent> {
  if (!response.ok || !response.body) throw Error(`QUOTE_HTTP_${response.status}`);
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = '', bytes = 0, sequence = 0, ended = false;
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    for (;;) {
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      const chunk = await reader.read();
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      bytes += chunk.value?.byteLength ?? 0;
      if (bytes > 16 * 1024 * 1024) throw Error('QUOTE_STREAM_TOO_LARGE');
      buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
      let split: number;
      while ((split = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, split);buffer = buffer.slice(split + 1);if (!line.trim()) continue;
        const e = JSON.parse(line) as QuoteStreamEvent;
        if (ended || e.version !== 1 || e.requestId !== requestId || e.sequence !== sequence + 1
          || !['quote', 'history', 'end', 'error'].includes(e.type)) throw Error('QUOTE_STREAM_SEQUENCE');
        if (e.type === 'quote' && (!Number.isSafeInteger(e.quotedAt) || !Number.isSafeInteger(e.expiresAt)
          || e.quotedAt <= 0 || e.expiresAt <= e.quotedAt || e.expiresAt > e.quotedAt + 5000)) throw Error('QUOTE_STREAM_LIFETIME');
        if (e.type === 'end' && (![e.complete, e.sourcesComplete, e.evaluationComplete, e.hasQuote].every((v) => typeof v === 'boolean')
          || e.complete !== (e.sourcesComplete && e.evaluationComplete))) throw Error('QUOTE_STREAM_COMPLETION');
        sequence = e.sequence;ended = e.type === 'end';yield e;
      }
      if (chunk.done) { if (!ended || buffer.trim()) throw Error('QUOTE_STREAM_TRUNCATED');return; }
    }
  } finally { signal.removeEventListener('abort', cancel);await reader.cancel();reader.releaseLock(); }
}

export function validateServerPlan(q: RouteQuote, input: CandidateStreamRequest, client: AggregatorClient) {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const allowed = new Set([...Object.values(client.deployment.sourceAdapters ?? {}),
    ...(client.deployment.metric ? [client.deployment.metric.adapter] : []),
    ...Object.entries(client.deployment.contracts).flatMap(([name, value]) => name.endsWith('Adapter') && value ? [value] : []),
    ...(client.deployment.routerMarkets ?? []).map((m) => m.adapter), input.first.adapter, input.last.adapter,
    '0x0000000000000000000000000000000000000000'].map((a) => a.toLowerCase()));
  let token = input.tokenIn;
  const zero = '0x0000000000000000000000000000000000000000', wrapped = getAggregatorProfile(input.chainId).wrappedNative;
  const hops:{ adapter: string;tokenIn: string;tokenOut: string;data: string }[] = [];
  for (const step of q.plan.segments) {
    if (!allowed.has(step.segment.adapter.toLowerCase())) rejectAdapterConfig(input.chainId);
    if (!same(step.segment.params.tokens[0], token)) throw Error('QUOTE_STREAM_ROUTE');
    const p = step.segment.params;
    if (same(step.segment.adapter, zero) && !(p.tokens.length === 2 && p.context === '0x' && p.hopData[0] === '0x'
      && (same(p.tokens[0], zero) && same(p.tokens[1], wrapped) || same(p.tokens[1], zero) && same(p.tokens[0], wrapped)))) throw Error('QUOTE_STREAM_WRAP');
    for (let i = 0;i < p.hopData.length;i++) if (!same(step.segment.adapter, zero))hops.push({ adapter: step.segment.adapter, tokenIn: p.tokens[i], tokenOut: p.tokens[i + 1], data: p.hopData[i] });
    token = step.segment.params.tokens[step.segment.params.tokens.length - 1];
  }
  if (hops.length > input.maxHops || q.plan.feeNode !== ((1n << 256n) - 1n) && q.plan.feeNode > BigInt(q.plan.segments.length)) throw Error('QUOTE_STREAM_ROUTE');
  for (const [boundary, actual] of [[input.first, hops[0]], [input.last, hops[hops.length - 1]]] as const) {
    if (!boundary.enabled) continue;
    const expected = boundary.internalMarket ? boundary : createRouteEdges({ candidates: { tokenIn: input.tokenIn, tokenOut: input.tokenOut, wrappedNative: wrapped,
      maxHops: BigInt(input.maxHops), first: input.first, last: input.last, pools: [boundary.pool] },
      bindings: bindCandidatePools([boundary.pool], client.deployment, { context: input.context }), amount: BigInt(input.amount),
      largestPoolIds: [], depthFiltered: false, context: input.context }).find((e) => matchesBoundary(e, boundary))?.leg;
    if (!expected || !actual || !same(expected.adapter, actual.adapter) || !same(expected.tokenIn, actual.tokenIn)
      || !same(expected.tokenOut, actual.tokenOut) || !same(expected.data, actual.data)) throw Error('QUOTE_STREAM_BOUNDARY');
  }
  if (!same(token, input.tokenOut) || q.amountIn <= 0n || q.amountOut <= 0n
    || (input.exactOutput ? q.amountOut !== BigInt(input.amount) : q.amountIn !== BigInt(input.amount))) throw Error('QUOTE_STREAM_AMOUNT');
}

/** A private quote round: no browser-wide replay of execution-probe conclusions. */
export async function* backendQuotes(request: DiscoveryRequest, client: AggregatorClient, options: AggregatorCandidateOptions,
  endpoint: string, knownPools: readonly Pool[], fetcher: typeof fetch = fetch): AsyncGenerator<FastQuoteStage> {
  assertAdapterConfig(client.deployment.chainId);
  const controller = new AbortController(), cancel = () => controller.abort();
  options.signal?.addEventListener('abort', cancel, { once: true });if (options.signal?.aborted) cancel();
  const first = options.boundaries?.first ?? EMPTY_BOUNDARY, last = options.boundaries?.last ?? EMPTY_BOUNDARY;
  const children = options.tokens.filter((t) => t.v2Routing).flatMap((t) => {
    const pool = knownPools.find((p) => p.protocol === 0 && [p.key.currency0, p.key.currency1].some((a) => a.toLowerCase() === t.address.toLowerCase()));
    return pool ? [{ token: t.address, factory: pool.source, parents: t.v2Routing!.additionalBaseAddresses, router: t.v2Routing!.routerAddress }] : [];
  });
  const input: CandidateStreamRequest = { version: 1, requestId: stableHash([request, options.amount, options.context, options.account, Date.now(), Math.random()]),
    chainId: client.deployment.chainId, tokenIn: request.tokenIn, tokenOut: request.tokenOut, amount: options.amount.toString(),
    exactOutput: options.exactOutput, maxHops: Number(request.maxHops), context: options.context, account: options.account,
    first, last, knownPools, tokenDecimals: options.tokenDecimals ?? {}, children, ...(options.onHistoryRoute ? { history: true } : {}),
    ...(client.deployment.metric ? { metric: true } : {}) };
  options.onCoverage?.(false);
  try {
    // Let an actual amount cancel a selection-only request while its remote
    // quote is pending, using the existing selection handoff mechanism.
    options.onSourceWait?.(true);
    const init = { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/x-ndjson' },
      body: stringifyCandidates(input), signal: controller.signal };
    let response = await fetcher(endpoint, init);
    if (response.status === 429) {
      const delay = (parseRetryAfter(response.headers.get('retry-after')) ?? 1000) + 50 + Math.floor(Math.random() * 200);
      if (delay <= 3000 && options.current()) {
        await response.body?.cancel();await wait(delay, controller.signal);
        if (!options.current()) throw new DOMException('Quote superseded', 'AbortError');
        response = await fetcher(endpoint, init);
      }
    }
    let failed = false, history: Promise<void> | undefined, historyPending = false, publishingQuote = false;
    if (response.status === 400) {
      const error = await response.json().catch(() => undefined) as { error?: string } | undefined;
      if (error?.error === ADAPTER_CONFIG_CHANGED) rejectAdapterConfig(input.chainId);
      throw Error('QUOTE_HTTP_400');
    }
    for await (const event of readQuoteStream(response, input.requestId, controller.signal)) {
      assertAdapterConfig(input.chainId);
      if (!options.current()) throw new DOMException('Quote superseded', 'AbortError');
      if (event.type === 'error') { failed = true;continue; }
      if (event.type === 'end') { options.onCoverage?.(event.complete && !failed);continue; }
      if (event.type === 'history') {
        if (!input.history || history) throw Error('QUOTE_STREAM_HISTORY');
        const allowed = new Set([...Object.values(adapterRoles(client.deployment)), '0x0000000000000000000000000000000000000000'].map((a) => a.toLowerCase()));
        if (event.route.legs.some((leg) => !allowed.has(leg.adapter.toLowerCase()))) rejectAdapterConfig(input.chainId);
        validateHistoryRoute(event.route, input, client.deployment);
        if (historyRouteId(event.route.legs) !== event.routeId) throw Error('QUOTE_STREAM_ROUTE_ID');
        // Keep reading live quotes while the browser prices history. A failed
        // historical route is optional and must not cancel either live producer.
        historyPending = true;options.onSourceWait?.(false);
        history = options.onHistoryRoute!(event.route).catch((error) => {
          if (controller.signal.aborted || !options.current()) throw error;
        }).finally(() => {
          historyPending = false;
          if (!publishingQuote && !controller.signal.aborted && options.current()) options.onSourceWait?.(true);
        });
        // Observe cancellation immediately even while the stream is still pending.
        void history.catch(() => undefined);
        continue;
      }
      const quote = decodeQuote(event.quote);validateServerPlan(quote, input, client);
      if (stableHash(planStructure(quote.plan)) !== event.routeId) throw Error('QUOTE_STREAM_ROUTE_ID');
      publishingQuote = true;options.onSourceWait?.(false);
      yield { kind: 'fast-quote', serverQuote: true, tokenIn: request.tokenIn, tokenOut: request.tokenOut, wrappedNative: request.wrappedNative,
        maxHops: request.maxHops, first, last, pools: [], quotedAt: event.quotedAt,
        result: { status: 0, quote, evaluationComplete: false, prunedByK: false, liquidityFiltered: false, depthFiltered: true, failures: [] } };
      publishingQuote = false;options.onSourceWait?.(!historyPending);
    }
    await history;
  } finally { controller.abort();options.onSourceWait?.(false);options.signal?.removeEventListener('abort', cancel); }
}

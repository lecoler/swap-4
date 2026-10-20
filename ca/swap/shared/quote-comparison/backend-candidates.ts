import { stableHash, type AggregatorClient } from '../../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { EMPTY_BOUNDARY } from '../../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { parseCandidates, stringifyCandidates, type CandidateQuoteGroup, type CandidateServiceConfig, type CandidateStreamEvent, type CandidateStreamRequest, type LayeredCandidates } from '../../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { AggregatorCandidateOptions } from '../../../../src/ecosystems/evm/domains/swap-aggregator/quote-source';
import type { CandidateStage, DiscoveryRequest, Pool, KnownPoolRoutes, FastQuoteStage } from '../../../../src/ecosystems/evm/domains/swap-aggregator/types';
import { poolIdentity } from '../../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { candidateGroupIdentity, uniqueCandidateGroups } from '../../../../src/ecosystems/evm/domains/swap-aggregator/candidate-group-identity';
import { pricePoolScope, rememberCandidatePricePools } from '../../../../src/ecosystems/evm/domains/swap-aggregator/price-pools';
import { parseRetryAfter, wait as waitForRetry } from '../../../../src/shared/http/source-transport';
import { CANDIDATE_COMPACT_MEDIA, candidateWireDecoder, type CompactCandidateEvent } from '../../../../src/ecosystems/evm/domains/swap-aggregator/candidate-wire';
import { COLD_QUOTE_BURST_WINDOW_MS } from '../../../../src/ecosystems/evm/features/swap/quote/quote-request-policy';

export async function* readCandidateStream(response:Response, requestId:string, signal:AbortSignal):AsyncGenerator<CandidateStreamEvent> {
  if (!response.ok || !response.body) throw Error(`CANDIDATE_HTTP_${response.status}`);
  const reader = response.body.getReader(), decoder = new TextDecoder(), expand = candidateWireDecoder();
  let buffer = '', sequence = 0, ended = false, version: number | undefined, bytes = 0;
  try {
 for (;;) {
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    const chunk = await reader.read();bytes += chunk.value?.byteLength ?? 0;
    buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
    if (bytes > 16 * 1024 * 1024) throw Error('CANDIDATE_STREAM_TOO_LARGE');
    let split;
    while ((split = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, split);buffer = buffer.slice(split + 1);if (!line.trim()) continue;
      const wire = parseCandidates(line) as CandidateStreamEvent | CompactCandidateEvent;
      if (ended || ![1, 2].includes(wire.version) || version !== undefined && version !== wire.version
        || wire.requestId !== requestId || wire.sequence !== sequence + 1 || !['candidates', 'end'].includes(wire.type)) throw Error('CANDIDATE_STREAM_SEQUENCE');
      version = wire.version;
      const event = wire.version === 2 ? expand(wire) : wire;
      sequence = event.sequence;ended = event.type === 'end';yield event;
    }
    if (chunk.done) { if (buffer.trim() || !ended) throw Error('CANDIDATE_STREAM_TRUNCATED');break; }
  }
} finally { await reader.cancel();reader.releaseLock(); }
}

type StreamConsumer = { current: () => boolean; wake: () => void };
type StreamFlight = {
  controller: AbortController; consumers: Set<StreamConsumer>; events: CandidateStreamEvent[];
  done: boolean; error?: unknown; release?: ReturnType<typeof setTimeout>;
};
const streamFlights = new WeakMap<typeof fetch, Map<string, StreamFlight>>();

/** Share the actual POST identity, including account, boundaries and known pools.
 * A short handoff keeps source work alive across selection/amount controller replacement. */
async function* sharedCandidateStream(endpoint: string, input: CandidateStreamRequest, fetcher: typeof fetch,
  signal: AbortSignal, current: () => boolean): AsyncGenerator<CandidateStreamEvent> {
  let flights = streamFlights.get(fetcher);
  if (!flights) { flights = new Map();streamFlights.set(fetcher, flights); }
  const key = stableHash([endpoint, { ...input, requestId: '' }]);
  let flight = flights.get(key);
  if (!flight || flight.controller.signal.aborted) {
    const created: StreamFlight = { controller: new AbortController(), consumers: new Set(), events: [], done: false };
    flights.set(key, created);flight = created;
    void Promise.resolve().then(async () => {
      const init = { method: 'POST', headers: { 'content-type': 'application/json', accept: CANDIDATE_COMPACT_MEDIA },
        body: stringifyCandidates(input), signal: created.controller.signal };
      let response = await fetcher(endpoint, init);
      if (response.status === 429) {
        const delay = (parseRetryAfter(response.headers.get('retry-after')) ?? 1000) + 50 + Math.floor(Math.random() * 200);
        if (delay <= 3000 && [...created.consumers].some((c) => c.current())) {
          await response.body?.cancel();await waitForRetry(delay, created.controller.signal);
          if (![...created.consumers].some((c) => c.current())) throw new DOMException('Quote superseded', 'AbortError');
          response = await fetcher(endpoint, init);
        }
      }
      for await (const event of readCandidateStream(response, input.requestId, created.controller.signal)) {
        created.events.push(event);for (const c of created.consumers)c.wake();
      }
    }).catch((error) => { created.error = error; }).finally(() => {
      created.done = true;for (const c of created.consumers)c.wake();
    });
  }
  if (flight.release) { clearTimeout(flight.release);flight.release = undefined; }
  let wake: (() => void) | undefined, cursor = 0;
  const consumer: StreamConsumer = { current: () => !signal.aborted && current(), wake: () => { wake?.();wake = undefined; } };
  flight.consumers.add(consumer);signal.addEventListener('abort', consumer.wake, { once: true });
  try {
    for (;;) {
      if (!consumer.current()) throw new DOMException('Quote superseded', 'AbortError');
      if (cursor < flight.events.length) { yield flight.events[cursor++];continue; }
      if (flight.done) { if (flight.error) throw flight.error;return; }
      await new Promise<void>((resolve) => { wake = resolve; });
    }
  } finally {
    signal.removeEventListener('abort', consumer.wake);flight.consumers.delete(consumer);
    if (!flight.consumers.size) {
      const released = flight;
      const dispose = () => {
        released.controller.abort();if (flights.get(key) === released)flights.delete(key);
      };
      // Normal completion has no result cache; cancellation may be a same-POST handoff.
      if (signal.aborted || !current()) flight.release = setTimeout(dispose, COLD_QUOTE_BURST_WINDOW_MS);
      else dispose();
    }
  }
}

/** The reader keeps running while quoting; every distinct unquoted route is retained. */
export async function* backendCandidates(request:DiscoveryRequest, client:AggregatorClient, options:AggregatorCandidateOptions,
  config:CandidateServiceConfig, fast?:Promise<KnownPoolRoutes | FastQuoteStage | undefined>, fetcher:typeof fetch = fetch,
  knownPools?:Promise<readonly Pool[]>):AsyncGenerator<CandidateStage> {
  const controller = new AbortController(), cancel = () => { controller.abort();wake?.(); };options.signal?.addEventListener('abort', cancel, { once: true });
  if (options.signal?.aborted)controller.abort();
  const first = options.boundaries?.first ?? EMPTY_BOUNDARY, last = options.boundaries?.last ?? EMPTY_BOUNDARY;
  const pending = new Map<string, CandidateQuoteGroup>(), pools = new Map<string, Pool>(), delivered = new Set<string>();
  options.onCoverage?.(false);
  let wake:(() => void) | undefined, done = false, fastDone = !fast, fastValue:KnownPoolRoutes | FastQuoteStage | undefined, error:unknown, complete = false;
  const notify = () => { wake?.();wake = undefined; };
  const reading = (async () => {
 try {
    const known = knownPools ? await knownPools : options.discoveryPools ?? [];
    if (controller.signal.aborted || !options.current()) throw new DOMException('Quote superseded', 'AbortError');
    const children = options.tokens.filter((t) => t.v2Routing).flatMap((t) => {
      const pools = known.filter((p) => p.protocol === 0 && [p.key.currency0.toLowerCase(), p.key.currency1.toLowerCase()].includes(t.address.toLowerCase()));
      return pools.length ? [{ token: t.address, factory: pools[0].source, parents: t.v2Routing!.additionalBaseAddresses }] : [];
    });
    const input:CandidateStreamRequest = { version: 1, requestId: stableHash([request, options.amount, options.exactOutput, options.context, options.account, Date.now()]),
      chainId: client.deployment.chainId, tokenIn: request.tokenIn, tokenOut: request.tokenOut, amount: options.amount.toString(), exactOutput: options.exactOutput,
      maxHops: Number(request.maxHops), context: options.context, account: options.account, first, last, knownPools: known,
      tokenDecimals: options.tokenDecimals ?? {}, children };
    for await (const event of sharedCandidateStream(config.endpoint, input, fetcher, controller.signal, options.current)) {
      if (event.type === 'candidates') {
        if (!Array.isArray(event.groups) || !Array.isArray(event.pools)) throw Error('CANDIDATE_STREAM_SHAPE');
        if (event.poolStates)rememberCandidatePricePools(pricePoolScope(client.deployment), event.pools, event.poolStates);
        for (const pool of event.pools)pools.set(`${pool.source}:${poolIdentity(pool)}`, pool);
        for (const group of event.groups) {
 if (typeof group.id !== 'string' || typeof group.revision !== 'string' || !Array.isArray(group.legs) || !Array.isArray(group.group?.nodes)) throw Error('CANDIDATE_GROUP_SHAPE');
          const identity = candidateGroupIdentity(group);
          if (!delivered.has(identity))pending.set(identity, group);
}
      } else if (event.type === 'end') { complete = event.complete;options.onCoverage?.(complete); }
      notify();
    }
  } catch (e) { error = e; } finally { done = true;notify(); }
})();
  const quick = fast?.then(async (v) => {
    if (v?.kind === 'fast-quote' && options.onFastQuote) {
      await options.onFastQuote(v);
      // Wake the iterator too: it schedules fixed-route maintenance from the
      // newly published quote and can finish selection-only prequotes.
      fastValue = v;
    } else fastValue = v;
  }).catch(() => undefined).finally(() => { fastDone = true;notify(); });
  try {
 for (;;) {
    if (controller.signal.aborted || !options.current()) throw new DOMException('Quote superseded', 'AbortError');
    if (fastValue) { const value = fastValue;fastValue = undefined;yield value;continue; }
    if (pending.size) {
      // Source/group IDs are not route identities: replacing an unquoted
      // revision could discard a valid branch before PathQuoter ever sees it.
      const groups = uniqueCandidateGroups([...pending.values()], delivered);pending.clear();
      if (!groups.length) continue;
      const stage:LayeredCandidates = { kind: 'layered', tokenIn: request.tokenIn, tokenOut: request.tokenOut, wrappedNative: request.wrappedNative,
        maxHops: request.maxHops, first, last, pools: [...pools.values()], groups, sourcesComplete: complete };yield stage;continue;
    }
    if (done && fastDone) { if (error) throw error;break; }
    options.onSourceWait?.(true);
    try { await new Promise<void>((resolve) => { wake = resolve;if (controller.signal.aborted)resolve(); }); } finally { options.onSourceWait?.(false); }
  }
} finally { controller.abort();notify();options.signal?.removeEventListener('abort', cancel);void reading;void quick; }
}

import { stableHash, type AggregatorClient } from '../../../../domains/swap-aggregator/client';
import { EMPTY_BOUNDARY } from '../../../../domains/swap-aggregator/candidate-request';
import { parseCandidates, stringifyCandidates, type CandidateQuoteGroup, type CandidateServiceConfig, type CandidateStreamEvent, type CandidateStreamRequest, type LayeredCandidates } from '../../../../domains/swap-aggregator/layered-types';
import type { AggregatorCandidateOptions } from '../../../../domains/swap-aggregator/quote-source';
import type { CandidateStage, DiscoveryRequest, Pool, KnownPoolRoutes, FastQuoteStage } from '../../../../domains/swap-aggregator/types';
import { poolIdentity } from '../../../../domains/swap-aggregator/pool-address';
import { candidateGroupIdentity, uniqueCandidateGroups } from '../../../../domains/swap-aggregator/candidate-group-identity';
import { pricePoolScope, rememberCandidatePricePools } from '../../../../domains/swap-aggregator/price-pools';
import { parseRetryAfter, wait as waitForRetry } from '../../../../../../shared/http/source-transport';

export async function* readCandidateStream(response:Response, requestId:string, signal:AbortSignal):AsyncGenerator<CandidateStreamEvent> {
  if (!response.ok || !response.body) throw Error(`CANDIDATE_HTTP_${response.status}`);
  const reader = response.body.getReader(), decoder = new TextDecoder();let buffer = '', sequence = 0, ended = false;
  try {
 for (;;) {
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    const chunk = await reader.read();buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
    if (buffer.length > 16 * 1024 * 1024) throw Error('CANDIDATE_STREAM_TOO_LARGE');
    let split;
    while ((split = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, split);buffer = buffer.slice(split + 1);if (!line.trim()) continue;
      const event = parseCandidates(line) as CandidateStreamEvent;
      if (ended || event.version !== 1 || event.requestId !== requestId || event.sequence !== sequence + 1 || !['candidates', 'end'].includes(event.type)) throw Error('CANDIDATE_STREAM_SEQUENCE');
      sequence = event.sequence;ended = event.type === 'end';yield event;
    }
    if (chunk.done) { if (buffer.trim() || !ended) throw Error('CANDIDATE_STREAM_TRUNCATED');break; }
  }
} finally { await reader.cancel();reader.releaseLock(); }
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
    const init = { method: 'POST', headers: { 'content-type': 'application/json' }, body: stringifyCandidates(input), signal: controller.signal };
    let response = await fetcher(config.endpoint, init);
    if (response.status === 429) {
      const delay = (parseRetryAfter(response.headers.get('retry-after')) ?? 1000) + 50 + Math.floor(Math.random() * 200);
      // Retry only an entry rejection, once, within a short preparation budget.
      // Never restart a partial stream or an obsolete amount/token session.
      if (delay <= 3000 && options.current() && !controller.signal.aborted) {
        await response.body?.cancel();await waitForRetry(delay, controller.signal);
        if (!options.current()) throw new DOMException('Quote superseded', 'AbortError');
        response = await fetcher(config.endpoint, init);
      }
    }
    for await (const event of readCandidateStream(response, input.requestId, controller.signal)) {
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

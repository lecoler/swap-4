import { AggregatorClient, betterRouteQuote, planStructure, stableHash, type TimedSearchResult } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { getAggregatorProfile } from '../../src/ecosystems/evm/domains/swap-aggregator/config/profiles';
import { candidateGroupIdentity, uniqueCandidateGroups } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-group-identity';
import type { CandidateQuoteGroup, CandidateStreamRequest, LayeredCandidates } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { encodeQuote, type QuoteStreamEvent } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-wire';
import { poolIdentity } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { Pool, RouteQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { CandidateService } from './service';
import { ProbeClient, type ProbeArtifacts } from './probe-client';
import { rpcPriority, WorkPriority } from './work';

/** Pool production continues during RPC. Only this request owns its quote/probe state. */
export class QuoteService {
  constructor(private candidates: Pick<CandidateService, 'stream'>, private client: AggregatorClient, private artifacts?: ProbeArtifacts) {}
  async stream(input: CandidateStreamRequest, send: (event: QuoteStreamEvent) => Promise<void>, signal: AbortSignal) {
    const client = this.createClient();
    let sequence = 0, done = false, sourcesComplete = false, evaluationComplete = true, sourceFailed = false, quoteFailed = false;
    let wake: (() => void) | undefined, winner: RouteQuote | undefined, winnerAt = 0;
    const pending = new Map<string, CandidateQuoteGroup>(), delivered = new Set<string>(), pools = new Map<string, Pool>();
    const controller = new AbortController(), cancel = () => { controller.abort();notify(); };
    const notify = () => { wake?.();wake = undefined; };
    const current = () => !signal.aborted && !controller.signal.aborted;
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
    const prepare = { context: input.context, account: input.account };
    const publish = async (result: TimedSearchResult) => {
      if (!current() || result.status !== 0) return;
      let quote = result.quote, at = result.quotedAt ?? Date.now(),blockNumber=result.blockNumber;
      if (Date.now() - at >= 5000) {
        at = Date.now();quote = await client.requote(quote.plan, BigInt(input.amount), input.exactOutput, prepare);
        blockNumber=undefined;
      }
      if (!current() || Date.now() - at >= 5000) { evaluationComplete = false;return; }
      if (winner && Date.now() - winnerAt >= 5000) {
        // Comparing different blocks is unavoidable across incremental batches;
        // do not let an expired incumbent suppress a newly usable quote.
        winner = undefined;
      }
      if (winner && !betterRouteQuote(quote, winner, input.exactOutput)) return;
      winner = quote;winnerAt = at;
      await send({ version: 1, requestId: input.requestId, sequence: ++sequence, type: 'quote',
        routeId: stableHash(planStructure(quote.plan)), quote: encodeQuote(quote), quotedAt: at, expiresAt: at + 5000,
        ...(blockNumber===undefined?{}:{blockNumber:blockNumber.toString()}) });
    };
    const reading = this.candidates.stream(input, event => {
      if (!current()) return;
      if (event.type === 'end') sourcesComplete = event.complete;
      else {
        for (const pool of event.pools) pools.set(`${pool.source.toLowerCase()}:${poolIdentity(pool)}`, pool);
        for (const group of event.groups) {
          const key = candidateGroupIdentity(group);
          if (!delivered.has(key)) pending.set(key, group);
        }
      }
      notify();
    }, controller.signal,true).catch(() => { sourceFailed = true; }).finally(() => { done = true;notify(); });
    try {
      while (current()) {
        if (pending.size) {
          const groups = uniqueCandidateGroups([...pending.values()], delivered);pending.clear();
          if (!groups.length) continue;
          const selection: LayeredCandidates = { kind: 'layered', tokenIn: input.tokenIn, tokenOut: input.tokenOut,
            wrappedNative: getAggregatorProfile(input.chainId).wrappedNative, maxHops: BigInt(input.maxHops), first: input.first, last: input.last,
            pools: [...pools.values()], groups, sourcesComplete };
          try {
            const result = await rpcPriority.run(new WorkPriority(!winner),() =>
              client.search(selection, BigInt(input.amount), input.exactOutput, prepare, current, publish));
            evaluationComplete &&= result.evaluationComplete;
            await publish(result);
          } catch {
            if (!current()) break;
            quoteFailed = true;evaluationComplete = false;
          }
          continue;
        }
        if (done) break;
        await new Promise<void>(resolve => { wake = resolve;if (!current()) notify(); });
      }
      if (!current()) return;
      if (sourceFailed || quoteFailed) await send({ version: 1, requestId: input.requestId, sequence: ++sequence, type: 'error',
        code: sourceFailed ? 'SOURCE_PREPARATION_FAILED' : 'QUOTE_FAILED' });
      sourcesComplete &&= !sourceFailed;
      await send({ version: 1, requestId: input.requestId, sequence: ++sequence, type: 'end',
        complete: sourcesComplete && evaluationComplete, sourcesComplete, evaluationComplete, hasQuote: !!winner });
    } finally {
      controller.abort();notify();signal.removeEventListener('abort', cancel);void reading;
    }
  }
  protected createClient() { return this.artifacts?new ProbeClient(this.client.deployment,this.client.rpc,this.artifacts):new AggregatorClient(this.client.deployment, this.client.rpc); }
}

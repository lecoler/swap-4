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
import { rpcSignal } from './rpc';
import { contractFastQuote, type FastQuote } from './fast-quote';
import { candidateTiming } from '../../src/ecosystems/evm/config/timing';
import { historyLegs, historyScope, historyPairKey, historyRouteId, historyWrites, validateHistoryRoute, type HistoryStore } from '../../src/ecosystems/evm/domains/swap-aggregator/history-route';
import { allowedSequence } from './routes';
import { candidateChain } from './chains';

/** Pool production continues during RPC. Only this request owns its quote/probe state. */
export class QuoteService {
  private writes=new Set<Promise<void>>();
  async flushHistory(){await Promise.all(this.writes);}
  constructor(private candidates: Pick<CandidateService, 'stream'>, private client: AggregatorClient, private artifacts?: ProbeArtifacts,
    private fast:FastQuote|false=contractFastQuote,private report:(code:string)=>void=()=>{},private history?:HistoryStore) {}
  async stream(input: CandidateStreamRequest, send: (event: QuoteStreamEvent) => Promise<void>, signal: AbortSignal) {
    const client = this.createClient();
    let sequence = 0, done = false, fastDone=!this.fast, sourcesComplete = false, evaluationComplete = true, sourceFailed = false, quoteFailed = false;
    let wake: (() => void) | undefined, winner: RouteQuote | undefined, winnerAt = 0;
    const pending = new Map<string, CandidateQuoteGroup>(), delivered = new Set<string>(), pools = new Map<string, Pool>();
    const controller = new AbortController(), cancel = () => { controller.abort();notify(); };
    const notify = () => { wake?.();wake = undefined; };
    const current = () => !signal.aborted && !controller.signal.aborted;
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
    const prepare = { context: input.context, account: input.account };
    const selection=(groups:CandidateQuoteGroup[]):LayeredCandidates=>({kind:'layered',tokenIn:input.tokenIn,tokenOut:input.tokenOut,
      wrappedNative:getAggregatorProfile(input.chainId).wrappedNative,maxHops:BigInt(input.maxHops),first:input.first,last:input.last,
      pools:[...pools.values()],groups,sourcesComplete});
    // Two producers may finish together. Serialize comparison and writes, not RPC.
    let publishing=Promise.resolve();
    const publish = (result: TimedSearchResult) => {
      const job=publishing.then(()=>publishResult(result));publishing=job.catch(()=>{});return job;
    };
    const publishResult = async (result: TimedSearchResult) => {
      if (!current() || result.status !== 0) return;
      let quote = result.quote, at = result.quotedAt ?? Date.now(),blockNumber=result.blockNumber;
      if (Date.now() - at >= 5000) {
        at = Date.now();quote = await rpcSignal.run(controller.signal,()=>client.requote(quote.plan, BigInt(input.amount), input.exactOutput, prepare));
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
    const scope=this.history?historyScope(client.deployment):'';
    // Redis is optional for this lane. It cannot hold up the two quote producers.
    let historyTimer:ReturnType<typeof setTimeout>|undefined;
    const historical=input.history&&this.history?Promise.race([
      this.history.historical(historyPairKey(scope,input.tokenIn,input.tokenOut)),
      new Promise<undefined>(resolve=>{historyTimer=setTimeout(()=>resolve(undefined),150);}),
    ]).then(rows=>{
      clearTimeout(historyTimer);
      if(!rows||!current())return;
      for(const route of rows){
        if(!route)continue;
        try{
          validateHistoryRoute(route,input,client.deployment);
          const chain=candidateChain(input.chainId);
          if(!allowedSequence([input.tokenIn,...route.legs.map(l=>l.tokenOut)],{...input,wrappedNative:chain.profile.wrappedNative,commonTokens:chain.source.common},true))continue;
        }catch{continue;} // A stale boundary/configuration is a history miss, not a quote failure.
        const job=publishing.then(async()=>{if(current()&&!winner)await send({version:1,requestId:input.requestId,sequence:++sequence,
          type:'history',routeId:historyRouteId(route.legs),route});});
        publishing=job.catch(()=>{});return job;
      }
    }).catch(()=>{clearTimeout(historyTimer);if(current())this.report('HISTORY_READ_UNAVAILABLE');}):Promise.resolve();
    const fastController=new AbortController(),fastSignal=AbortSignal.any([controller.signal,fastController.signal]);
    const fastBudget=setTimeout(()=>fastController.abort(),candidateTiming(input.chainId).roundMs);
    let stopFast:()=>void=()=>{};
    const expired=new Promise<undefined>(resolve=>{stopFast=()=>resolve(undefined);fastSignal.addEventListener('abort',stopFast,{once:true});});
    const fast=this.fast?rpcSignal.run(fastSignal,()=>rpcPriority.run(new WorkPriority(true),()=>this.fast&&this.fast(input,this.client,fastSignal))):Promise.resolve(undefined);
    const discovered=Promise.race([Promise.resolve(fast),expired]).catch(()=>{
      if(current()&&!fastSignal.aborted)this.report('FAST_QUOTE_UNAVAILABLE');return undefined;
    });
    const fastWork=discovered.then(async value=>{
      if(!value||!current()||fastSignal.aborted)return [];
      for(const pool of value.pools)pools.set(`${pool.source.toLowerCase()}:${poolIdentity(pool)}`,pool);
      if(value.result){
        // This plan was fully quoted inside FastPathQuoter. Do not send it to
        // PathQuoter again when the same route arrives from another source.
        const unquoted=value.groups.some(group=>!delivered.has(candidateGroupIdentity(group)));
        for(const group of value.groups){const key=candidateGroupIdentity(group);delivered.add(key);pending.delete(key);}
        if(unquoted)await publish(value.result);
      }else{
        const groups=uniqueCandidateGroups(value.groups,delivered);
        for(const group of groups)pending.delete(candidateGroupIdentity(group));
        if(groups.length){
          try{
            const result=await rpcSignal.run(fastSignal,()=>rpcPriority.run(new WorkPriority(!winner),()=>
              this.createClient().search(selection(groups),BigInt(input.amount),input.exactOutput,prepare,()=>current()&&!fastSignal.aborted,publish)));
            evaluationComplete&&=result.evaluationComplete;await publish(result);
          }catch{
            if(current()){
              this.report('FAST_ROUTE_QUOTE_UNAVAILABLE');
              // Failed transport is not evidence against a route. Let the
              // normal queue evaluate it instead of marking it delivered.
              for(const group of groups){const key=candidateGroupIdentity(group);delivered.delete(key);pending.set(key,group);}
            }
          }
        }
      }
      notify();return value.pools;
    }).catch(()=>{if(current()&&!fastSignal.aborted)this.report('FAST_QUOTE_UNAVAILABLE');return [];})
      .finally(()=>{clearTimeout(fastBudget);fastSignal.removeEventListener('abort',stopFast);fastDone=true;notify();});
    const supplement=discovered.then(value=>value&&current()&&!fastSignal.aborted?value.pools:[]);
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
    }, controller.signal,true,supplement).catch(() => { sourceFailed = true; }).finally(() => { done = true;notify(); });
    try {
      while (current()) {
        if (pending.size) {
          const groups = uniqueCandidateGroups([...pending.values()], delivered);pending.clear();
          if (!groups.length) continue;
          try {
            const result = await rpcSignal.run(controller.signal,()=>rpcPriority.run(new WorkPriority(!winner),() =>
              client.search(selection(groups), BigInt(input.amount), input.exactOutput, prepare, current, publish)));
            evaluationComplete &&= result.evaluationComplete;
            await publish(result);
          } catch (error) {
            if (!current()) break;
            const message=error instanceof Error?error.message:'';
            this.report(`QUOTE_SEARCH_FAILED:${input.chainId}:${/^[A-Z][A-Z_0-9]{1,80}$/.test(message)?message:'RPC_OR_ENCODING_ERROR'}`);
            quoteFailed = true;evaluationComplete = false;
          }
          continue;
        }
        if (done&&fastDone) break;
        await new Promise<void>(resolve => { wake = resolve;if (!current()) notify(); });
      }
      await historical;
      if (!current()) return;
      if (sourceFailed || quoteFailed) await send({ version: 1, requestId: input.requestId, sequence: ++sequence, type: 'error',
        code: sourceFailed ? 'SOURCE_PREPARATION_FAILED' : 'QUOTE_FAILED' });
      sourcesComplete &&= !sourceFailed;
      await send({ version: 1, requestId: input.requestId, sequence: ++sequence, type: 'end',
        complete: sourcesComplete && evaluationComplete, sourcesComplete, evaluationComplete, hasQuote: !!winner });
    } finally {
      controller.abort();clearTimeout(fastBudget);clearTimeout(historyTimer);notify();signal.removeEventListener('abort', cancel);void reading;void fastWork;
      // Keep the successfully priced winner even if another source/branch fails,
      // or the user changes amount. This is a route hint, not a coverage verdict.
      // Save once per round; never await Redis on the response path.
      if(this.history&&winner){
        try{
          const rows=historyWrites(scope,historyLegs(winner.plan,client.deployment),winnerAt);
          const write=this.history.saveHistorical(rows).catch(()=>this.report('HISTORY_WRITE_UNAVAILABLE'));
          this.writes.add(write);void write.finally(()=>this.writes.delete(write));
        }catch{this.report('HISTORY_ROUTE_NOT_SHAREABLE');}
      }
    }
  }
  protected createClient() { return this.artifacts?new ProbeClient(this.client.deployment,this.client.rpc,this.artifacts):new AggregatorClient(this.client.deployment, this.client.rpc); }
}

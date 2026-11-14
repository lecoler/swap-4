import { AggregatorClient, betterRouteQuote, planStructure, stableHash, type TimedSearchResult } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { getAggregatorProfile } from '../../src/ecosystems/evm/domains/swap-aggregator/config/profiles';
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
import { allowedSequence,fixedMarketsOnly } from './routes';
import { candidateChain } from './chains';
import { QuoteQueue, quoteCost,splitQuoteGroup } from './quote-queue';
import { reportFailure,failureDetails, type Reporter } from './diagnostics';
import { setImmediate as yieldToIO } from 'node:timers/promises';
import { LayeredGraphCache } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-preparation';
import type { LayeredPageProgress } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-client';
import type { QuoteJob } from './quote-queue';
import {createCandidateGroupIdentity} from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-group-identity';
import type {GroupIdentity} from './preparation';

/** Pool production continues during RPC. Only this request owns its quote/probe state. */
export class QuoteService {
  private writes=new Set<Promise<void>>();
  activity(){return {historyWrites:this.writes.size};}
  async flushHistory(){await Promise.all(this.writes);}
  constructor(private candidates: Pick<CandidateService, 'stream'> & Partial<Pick<CandidateService,'groupIdentity'>>, private client: AggregatorClient, private artifacts?: ProbeArtifacts,
    private fast:FastQuote|false=contractFastQuote,private report:Reporter=()=>{},private history?:HistoryStore) {}
  async stream(input: CandidateStreamRequest, send: (event: QuoteStreamEvent) => Promise<void>, signal: AbortSignal) {
    const client = this.createClient();
    const fastQuote=fixedMarketsOnly(input,getAggregatorProfile(input.chainId).wrappedNative)?false:this.fast;
    let sequence = 0, done = false, fastDone=!fastQuote, sourcesComplete = false, evaluationComplete = true, sourceFailed = false;
    let wake: (() => void) | undefined, winner: RouteQuote | undefined, winnerAt = 0;
    const identity:GroupIdentity=this.candidates.groupIdentity?.(input)??createCandidateGroupIdentity();
    const queue=new QuoteQueue(identity),pools = new Map<string, Pool>();
    let poolSnapshot:Pool[]|undefined;
    const addPools=(rows:readonly Pool[])=>{for(const pool of rows){
      const key=`${pool.source.toLowerCase()}:${poolIdentity(pool)}`;
      if(pools.get(key)!==pool){pools.set(key,pool);poolSnapshot=undefined;}
    }};
    const retryDeadline=Date.now()+candidateTiming(input.chainId).roundMs;
    const report=(code:string,error:unknown)=>reportFailure(this.report,code,error,{chainId:input.chainId,requestId:input.requestId});
    const controller = new AbortController(), cancel = () => { controller.abort();notify(); };
    const notify = () => { wake?.();wake = undefined; };
    const current = () => !signal.aborted && !controller.signal.aborted;
    const recover=async(job:QuoteJob,error:unknown)=>{
      let parts:CandidateQuoteGroup[]|undefined;
      if(identity.prepare&&job.groups.length===1&&!queue.completed.has(identity(job.groups[0]))&&failureDetails(error).split){
        parts=splitQuoteGroup(job.groups[0]);if(parts)try{await identity.prepare(parts,controller.signal);}catch(failure){
          if(current())report('QUOTE_HASH_PREPARATION_FAILED',failure);
          return queue.recover(job,Error('COMPUTE_WORKER_FAILED'),retryDeadline);
        }
      }
      return queue.recover(job,error,retryDeadline,identity.prepare?()=>parts:splitQuoteGroup);
    };
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
    let historyOpen=!!input.history&&!!this.history,historyReported=!historyOpen,quoteSent=false;
    const historyStarted=performance.now();
    const historyOutcome=(reason:string)=>{
      if(historyReported)return;
      historyReported=true;
      this.report('HISTORY_READ',{chainId:input.chainId,requestId:input.requestId,reason,elapsedMs:Math.round(performance.now()-historyStarted)});
    };
    const prepare = { context: input.context, account: input.account,layeredGraph:new LayeredGraphCache() };
    const selection=(groups:CandidateQuoteGroup[]):LayeredCandidates=>({kind:'layered',tokenIn:input.tokenIn,tokenOut:input.tokenOut,
      wrappedNative:getAggregatorProfile(input.chainId).wrappedNative,maxHops:BigInt(input.maxHops),first:input.first,last:input.last,
      pools:poolSnapshot??=([...pools.values()]),groups,sourcesComplete});
    const pageProgress=(job:Pick<QuoteJob,'id'|'parentId'|'attempt'>)=>(page:LayeredPageProgress)=>{
      queue.complete(page.completed);
      const {completed,...timing}=page;
      this.report('QUOTE_BATCH_PAGE',{reason:'PROGRESS',chainId:input.chainId,requestId:input.requestId,
        batchId:job.id,parentBatchId:job.parentId,attempt:job.attempt,completedGroups:completed.length,...timing});
    };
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
      quoteSent=true;historyOpen=false;historyOutcome('LIVE_QUOTE_FIRST');
    };
    const scope=this.history?historyScope(client.deployment):'';
    // Storage owns the read deadline. A late result remains useful until the
    // first live quote or stream closure; it never holds up either producer.
    if(input.history&&this.history)void this.history.historical(historyPairKey(scope,input.tokenIn,input.tokenOut)).then(rows=>{
      if(!historyOpen||!current())return;
      for(const route of rows){
        if(!route)continue;
        try{
          validateHistoryRoute(route,input,client.deployment);
          const chain=candidateChain(input.chainId);
          if(!allowedSequence([input.tokenIn,...route.legs.map(l=>l.tokenOut)],{...input,wrappedNative:chain.profile.wrappedNative,commonTokens:chain.source.common},true))continue;
        }catch{continue;} // A stale boundary/configuration is a history miss, not a quote failure.
        const job=publishing.then(async()=>{
          if(!current()||quoteSent)return;
          await send({version:1,requestId:input.requestId,sequence:++sequence,
            type:'history',routeId:historyRouteId(route.legs),route});
          historyOutcome('DELIVERED');
        });
        publishing=job.catch(()=>{});return job;
      }
      historyOutcome(rows.some(Boolean)?'INVALID_ROUTE':'MISS');
    },error=>{
      if(!historyOpen||!current())return;
      report('HISTORY_READ_UNAVAILABLE',error);historyOutcome('READ_FAILED');
    }).catch(error=>{if(current())report('HISTORY_DELIVERY_FAILED',error);});
    if(input.history&&this.history){
      // The store dispatches Redis work in a microtask. Let it enqueue first,
      // then give the socket an I/O turn before CPU-heavy candidate preparation.
      await Promise.resolve();await yieldToIO();
      if(!current()){
        historyOpen=false;historyOutcome('CANCELLED');signal.removeEventListener('abort',cancel);return;
      }
    }
    const fastController=new AbortController(),fastSignal=AbortSignal.any([controller.signal,fastController.signal]);
    const fastBudget=setTimeout(()=>fastController.abort(),candidateTiming(input.chainId).roundMs);
    let stopFast:()=>void=()=>{};
    const expired=new Promise<undefined>(resolve=>{stopFast=()=>resolve(undefined);fastSignal.addEventListener('abort',stopFast,{once:true});});
    const fast=fastQuote?rpcSignal.run(fastSignal,()=>rpcPriority.run(new WorkPriority(true),()=>fastQuote(input,this.client,fastSignal))):Promise.resolve(undefined);
    const discovered=Promise.race([Promise.resolve(fast),expired]).catch(error=>{
      if(current()&&!fastSignal.aborted)report('FAST_QUOTE_UNAVAILABLE',error);return undefined;
    });
    const fastWork=discovered.then(async value=>{
      if(!value||!current()||fastSignal.aborted)return [];
      await identity.prepare?.(value.groups,fastSignal);
      addPools(value.pools);
      if(value.result&&!this.artifacts){
        // Comparison tools without an execution overlay may reuse the quoted
        // result. Production must check execution before publishing or marking
        // this route complete; a mathematical quote is not execution evidence.
        const unquoted=value.groups.some(group=>!queue.completed.has(queue.identity(group)));
        queue.complete(value.groups);
        if(unquoted)await publish(value.result);
      }else{
        const groups=queue.claim(value.groups);
        if(groups.length){
          try{
            const result=await rpcSignal.run(fastSignal,()=>rpcPriority.run(new WorkPriority(!winner),()=>
              this.createClient().search(selection(groups),BigInt(input.amount),input.exactOutput,
                {...prepare,onLayeredPage:pageProgress({id:0,attempt:0})},()=>current()&&!fastSignal.aborted,publish)));
            await publish(result);
            if(result.evaluationComplete)queue.complete(groups);else queue.release(groups);
          }catch(error){
            if(current()){
              report('FAST_ROUTE_QUOTE_UNAVAILABLE',error);
              // Failed transport is not evidence against a route. Let the
              // normal queue evaluate it instead of marking it delivered.
              queue.release(groups);
            }
          }
        }
      }
      notify();return value.pools;
    }).catch(error=>{if(current()&&!fastSignal.aborted)report('FAST_QUOTE_UNAVAILABLE',error);return [];})
      .finally(()=>{clearTimeout(fastBudget);fastSignal.removeEventListener('abort',stopFast);fastDone=true;notify();});
    const supplement=discovered.then(value=>value&&current()&&!fastSignal.aborted?value.pools:[]);
    const reading = this.candidates.stream(input, async event => {
      if (!current()) return;
      if (event.type === 'end') sourcesComplete = event.complete;
      else {
        await identity.prepare?.(event.groups,controller.signal);
        if(!current())return;
        addPools(event.pools);
        queue.add(event.groups);
      }
      notify();
    }, controller.signal,true,supplement,identity).catch(error => { if(current()){sourceFailed = true;report('SOURCE_PREPARATION_FAILED',error);} }).finally(() => { done = true;notify(); });
    // Two independent clients overlap RPC without a new admission queue or
    // batching delay. Their funding/memo state must never be shared.
    const available=[client,this.createClient()],running=new Set<Promise<void>>();
    const launch=(job:QuoteJob,worker:AggregatorClient)=>{
      const started=performance.now();
      const task=(async()=>{
          const {groups}=job;
          try {
            const result = await rpcSignal.run(controller.signal,()=>rpcPriority.run(new WorkPriority(!winner),() =>
              worker.search(selection(groups), BigInt(input.amount), input.exactOutput,
                {...prepare,onLayeredPage:pageProgress(job)}, current, publish)));
            await publish(result);
            if(result.evaluationComplete)queue.complete(groups);
            else {
              // No-progress/return-budget exhaustion is not completed coverage.
              const error=Error('QUOTE_BATCH_INCOMPLETE');
              const recovery=await recover(job,error);
              reportFailure(this.report,'QUOTE_BATCH_INCOMPLETE',error,{chainId:input.chainId,requestId:input.requestId,
                batchId:job.id,parentBatchId:job.parentId,attempt:job.attempt,...quoteCost(groups),recovery});
            }
          } catch (error) {
            if (!current()) return;
            const recovery=await recover(job,error);
            reportFailure(this.report,'QUOTE_SEARCH_FAILED',error,{chainId:input.chainId,requestId:input.requestId,
              batchId:job.id,parentBatchId:job.parentId,attempt:job.attempt,...quoteCost(groups),recovery,
              completedGroups:groups.filter(g=>queue.completed.has(queue.identity(g))).length});
          }
      })().finally(()=>{
        available.push(worker);running.delete(task);
        if(current())this.report('QUOTE_BATCH_FINISHED',{reason:'SETTLED',chainId:input.chainId,requestId:input.requestId,
          batchId:job.id,parentBatchId:job.parentId,attempt:job.attempt,elapsedMs:Math.round(performance.now()-started),
          ...quoteCost(job.groups),completedGroups:job.groups.filter(g=>queue.completed.has(queue.identity(g))).length});
        notify();
      });
      running.add(task);
    };
    try {
      while (current()) {
        while(available.length&&current()){
          const job=queue.take();if(!job)break;
          launch(job,available.shift()!);
        }
        if (done&&fastDone&&!queue.waiting&&!running.size) break;
        await new Promise<void>(resolve => {
          const delay=available.length?queue.delay:undefined;
          const timer=delay===undefined?undefined:setTimeout(()=>notify(),delay);
          wake=()=>{clearTimeout(timer);resolve();};if (!current()) notify();
        });
      }
      // Stop accepting new history, then drain only already queued writes.
      // An unanswered Redis read cannot extend a finished/empty quote stream.
      historyOpen=false;
      if(!current())return;
      await publishing;
      if (!current()) return;
      historyOutcome(quoteSent?'LIVE_QUOTE_FIRST':'STREAM_FINISHED');
      const quoteFailed=queue.failed.size>0;evaluationComplete&&=!quoteFailed;
      if (sourceFailed || quoteFailed) await send({ version: 1, requestId: input.requestId, sequence: ++sequence, type: 'error',
        code: sourceFailed ? 'SOURCE_PREPARATION_FAILED' : 'QUOTE_FAILED' });
      sourcesComplete &&= !sourceFailed;
      await send({ version: 1, requestId: input.requestId, sequence: ++sequence, type: 'end',
        complete: sourcesComplete && evaluationComplete, sourcesComplete, evaluationComplete, hasQuote: !!winner });
    } finally {
      historyOpen=false;historyOutcome(signal.aborted?'CANCELLED':'STREAM_FINISHED');
      controller.abort();clearTimeout(fastBudget);notify();signal.removeEventListener('abort', cancel);void reading;void fastWork;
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

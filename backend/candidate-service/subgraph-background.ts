import { stableHash } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import type { CandidateStreamRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { PoolSourceRequest } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import { subgraphRequest,parseSubgraphPools } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/subgraph/provider';
import type { CandidateChain } from './chains';
import type { PoolState } from './pool-state';
import type { PoolRecord } from './storage';
import { CANDIDATE_CACHE_MS } from '../../src/ecosystems/evm/config/timing';
import { failureDetails,reportFailure,type Reporter } from './diagnostics';

export type GraphRead=(id:string,authorization:undefined,body:string,signal:AbortSignal)=>Promise<unknown>;
type Job={key:string;chainId:number;requestId:string;run:(signal:AbortSignal)=>Promise<void>};
/** Independent background queue. No RPC, no stream emission, no amount/account cache key. */
export class SubgraphBackground {
  private queue:Job[]=[];
  private pending=new Set<string>();
  private next=new Map<string,number>();
  private active=new Map<AbortController,Promise<void>>();
  private stopped=false;
  activity(){return {queued:this.queue.length,running:this.active.size,pending:this.pending.size,cooldownKeys:this.next.size};}
  prune(now=Date.now()){for(const [key,until] of this.next)if(until<=now)this.next.delete(key);}
  constructor(private ids:ReadonlyMap<string,string>,private read:GraphRead,
    private report:Reporter,private refreshMs=CANDIDATE_CACHE_MS,private timeoutMs=10000){}
  trigger(input:CandidateStreamRequest,chain:CandidateChain,state:{identify:(...args:Parameters<PoolState['identify']>)=>ReturnType<PoolState['identify']>|Promise<ReturnType<PoolState['identify']>>},
    save:(rows:PoolRecord[])=>Promise<void>){
    if(this.stopped)return;
    const a=input.first.enabled?input.first.tokenOut:input.tokenIn,b=input.last.enabled?input.last.tokenIn:input.tokenOut;
    const [tokenIn,tokenOut]=[a,b].sort();
    if(tokenIn===tokenOut)return;
    const blocked=[...(input.first.internalMarket&&input.first.enabled?[input.tokenIn]:[]),
      ...(input.last.internalMarket&&input.last.enabled?[input.tokenOut]:[])].sort();
    const fundraising=[...(input.first.internalMarket&&input.first.enabled?[a]:[]),
      ...(input.last.internalMarket&&input.last.enabled?[b]:[])].sort();
    const request:PoolSourceRequest={chainId:input.chainId,tokenIn,tokenOut,
      marketContext:{input:tokenIn,output:tokenOut,blocked,fundraising,fixedHops:Number(input.first.enabled)+Number(input.last.enabled)}};
    for(const source of chain.source.subgraphs??[]){
      const id=this.ids.get(new URL(source.endpoint).pathname);if(!id)continue;
      const body=JSON.stringify(subgraphRequest(request,chain.source,source)),key=stableHash([input.chainId,id,body]);
      if(this.pending.has(key)||(this.next.get(key)??0)>Date.now())continue;
      if(this.queue.length>=256){this.report('SUBGRAPH_QUEUE_FULL');break;}
      this.pending.add(key);
      this.queue.push({key,chainId:input.chainId,requestId:input.requestId,run:async signal=>{
        const data=await this.read(id,undefined,body,signal);
        const hints=parseSubgraphPools(JSON.stringify(data),request,chain.source,source,Date.now());
        // TVL/index timestamp is not a fresh price snapshot. No depth RPC here.
        const rows=(await state.identify(hints)).map(pool=>({pool,observedAt:0}));
        if(rows.length){await save(rows);this.report('SUBGRAPH_BACKGROUND_SAVED');}
      }});
    }
    this.pump();
  }
  private pump(){
    while(!this.stopped&&this.active.size<2&&this.queue.length){
      const job=this.queue.shift()!,controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(),this.timeoutMs);
      const running=Promise.resolve().then(()=>job.run(controller.signal)).then(()=>{
        this.next.set(job.key,Date.now()+this.refreshMs);
      },error=>{
        if(this.stopped&&controller.signal.aborted)return;
        const seconds=Number((error as {retryAfter?:string})?.retryAfter);
        this.next.set(job.key,Date.now()+Math.max(30000,Number.isFinite(seconds)?seconds*1000:0));
        reportFailure(this.report,controller.signal.aborted||failureDetails(error).timeout?'SUBGRAPH_BACKGROUND_TIMEOUT':'SUBGRAPH_BACKGROUND_FAILED',
          controller.signal.aborted?Error('SUBGRAPH_TIMEOUT'):error,{chainId:job.chainId,requestId:job.requestId});
      }).finally(()=>{
        clearTimeout(timer);this.active.delete(controller);this.pending.delete(job.key);
        while(this.next.size>10000)this.next.delete(this.next.keys().next().value!);
        this.pump();
      });
      this.active.set(controller,running);
    }
  }
  async close(){this.stopped=true;this.queue=[];for(const controller of this.active.keys())controller.abort();await Promise.all(this.active.values());}
}

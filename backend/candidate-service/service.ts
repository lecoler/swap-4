import { bindCandidatePools,stableHash } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { candidateTiming } from '../../src/ecosystems/evm/config/timing';
import { poolIdentity } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { mergePools } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/identity';
import type { SourcePool } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import type { Candidates,Pool } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { CandidateGroup,CandidateStreamEvent,CandidateStreamRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { candidateSources,type Source,type SourceResult } from './sources';
import type { CandidateChain } from './chains';
import { buildGroups } from './routes';
import { upstreamGroups } from './upstream-routes';
import { connectionScope } from './connection-scope';
import { type PoolStore,type PoolRecord,recordId,mergeRecord,MemoryPoolStore,CANDIDATE_CACHE_REVISION } from './storage';
import { PoolState } from './pool-state';
import { uniqueCandidateGroups } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-group-identity';
import { SharedWork } from './work';
const GROUP_FILTER_REVISION='nonzero-liquidity-first-1';
type Message=CandidateStreamEvent extends infer E?E extends CandidateStreamEvent?Omit<E,'version'|'requestId'|'sequence'>:never:never;

export class CandidateService {
  private memory=new MemoryPoolStore();
  private savedSources=new Map<string,{at:number;result:SourceResult}>();
  private persisted=new Map<string,number>();
  private pendingWrites=new Map<string,PoolRecord>();
  private inFlightWrites=new Map<string,PoolRecord>();
  private retryWriteAt=0;
  private writing?:Promise<void>;
  constructor(private chain:CandidateChain,private state:PoolState,private store:PoolStore,private work:SharedWork,
    private sources:(r:CandidateStreamRequest,c:CandidateChain)=>Source[]=candidateSources,private report:(code:string)=>void=()=>{},
    private background?:(input:CandidateStreamRequest)=>void){}
  async stream(input:CandidateStreamRequest,send:(event:CandidateStreamEvent)=>void,signal:AbortSignal){
    this.background?.(input);
    const timing=candidateTiming(input.chainId),deadline=Date.now()+timing.roundMs-timing.prepareReserveMs;
    let sequence=0,complete=true,hints:SourcePool[]=[],tail=Promise.resolve();
    const known=new Map<string,PoolRecord>(),sent=new Map<string,string>(),delivered=new Set<string>();
    const emit=(message:Message)=>{if(!signal.aborted){
      const payload=message.type==='candidates'?{...message,groups:uniqueCandidateGroups(message.groups,delivered).map(({id,revision,legs,group})=>({id,revision,legs,group}))}:message;
      // Depth updates still feed prices even when the route was already sent by
      // an upstream source. They do not trigger another path quote.
      if(payload.type==='candidates'&&!payload.groups.length&&!payload.poolStates)return;
      send({...payload,version:1,requestId:input.requestId,sequence:++sequence});
    }};
    const endpoints=[input.first.enabled?input.first.tokenOut:input.tokenIn,input.last.enabled?input.last.tokenIn:input.tokenOut];
    const integrate=async(result:SourceResult,records:PoolRecord[]=[])=>{
      const upstream=upstreamGroups(input,result.routes,this.state);
      const routeUpdates=upstream.groups.filter(g=>sent.get(g.id)!==g.revision);
      for(const g of routeUpdates)sent.set(g.id,g.revision);
      if(routeUpdates.length)emit({type:'candidates',groups:routeUpdates,pools:upstream.pools});
      this.persist(upstream.pools.map(pool=>({pool,observedAt:0})));
      hints=mergePools([hints,result.pools]);
      // Keep locally verified pool identities even when this request does not
      // use them. Learning identity does not add an RPC or renew its depth.
      const discovered=this.state.identify(result.pools,input.knownPools).map(pool=>({pool,observedAt:0}));
      await this.memory.put(input.chainId,discovered);this.persist(discovered);
      for(const r of records)known.set(recordId(r.pool),mergeRecord(known.get(recordId(r.pool)),r));this.state.seed(records);
      const identities=this.state.identify(hints,[...input.knownPools,...[...known.values()].map(r=>r.pool)]);
      const scoped=connectionScope(input,hints,identities,this.chain);
      let prepared:PoolRecord[];
      try{prepared=await this.state.read(scoped.hints,scoped.known);}
      catch{complete=false;this.report('POOL_STATE_UNAVAILABLE');
        prepared=[];}
      for(const r of prepared)known.set(recordId(r.pool),mergeRecord(known.get(recordId(r.pool)),r));
      await this.memory.put(input.chainId,prepared);
      this.persist(prepared);
      await publishGroups(false);
    };
    const publishGroups=async(allowZeroLiquidityFallback:boolean)=>{
      const rows=[...known.values()].map(r=>Date.now()-r.observedAt>=timing.depthMs?{...r,snapshot:undefined}:r);const active=rows.filter(r=>eligible(r,input));
      const c:Candidates={tokenIn:input.tokenIn,tokenOut:input.tokenOut,wrappedNative:this.chain.profile.wrappedNative,maxHops:BigInt(input.maxHops),
        first:input.first,last:input.last,pools:active.map(r=>r.pool),snapshots:active.map(r=>r.snapshot!),depths:active.map(r=>r.snapshot?.depth??0n),depthStates:active.map(r=>r.snapshot?.state??3),
        currencies:[],commonTokens:this.chain.source.common,liquidityFiltered:active.length!==rows.length,hasRoute:true,discoveryComplete:true,failures:[]};
      const request={candidates:c,bindings:bindCandidatePools(c.pools,this.chain.deployment,{context:input.context}),amount:BigInt(input.amount),largestPoolIds:[],depthFiltered:true,context:input.context};
      if(!active.length&&!input.first.enabled&&!input.last.enabled)return;
      const at=Math.min(Date.now(),...active.map(r=>r.observedAt));
      // Cache a filtered graph only for this exact amount, context, deployment and state.
      // Missing/expired ordinary state does not trigger a second lookup.
      const ttl=at+timing.depthMs-Date.now(),key=stableHash([CANDIDATE_CACHE_REVISION,GROUP_FILTER_REVISION,allowZeroLiquidityFallback,input.chainId,c,input.amount,input.exactOutput,input.context,input.children,this.chain.deployment,this.chain.profile.v2FeePips,this.chain.hookFormulaRules]);
      let groups:CandidateGroup[]|undefined;
      if(ttl>0){groups=await this.memory.candidates(key);if(!groups)try{groups=await this.store.candidates(key);}catch{this.report('CANDIDATE_CACHE_READ_FAILED');}}
      if(!groups){groups=buildGroups(request,c,input,this.chain.profile.v2FeePips,at,at+timing.depthMs,this.chain.hookFormulaRules,allowZeroLiquidityFallback);
        const remaining=at+timing.depthMs-Date.now();
        if(remaining>0){await this.memory.saveCandidates(key,groups,remaining);void this.store.saveCandidates(key,groups,remaining).catch(()=>this.report('CANDIDATE_CACHE_WRITE_FAILED'));}}
      const changed=groups.filter(g=>sent.get(g.id)!==g.revision);for(const g of changed)sent.set(g.id,g.revision);
      if(changed.length)emit({type:'candidates',groups:changed,pools:c.pools as Pool[],
        poolStates:active.map(r=>({snapshot:r.snapshot!,observedAt:r.observedAt}))});
    };
    const schedule=(run:()=>Promise<void>)=>{const task=tail.then(run);tail=task.catch(()=>undefined);return task;};
    const sources=this.sources(input,this.chain);
    const jobs=sources.map(async source=>{
      try{
        const key=`${source.id}:${source.key}`,saved=this.savedSources.get(key);
        const result=saved&&saved.result.complete!==false&&Date.now()-saved.at<timing.roundMs?saved.result:await this.work.run(key,()=>this.work.quota(source.quota,Math.min(deadline,Date.now()+source.timeoutMs),async signal=>{
          const result=await source.run(signal);
          // Register partial-page limits before the quota queue releases its next job.
          if(result.rateLimit)this.work.rateLimited(source.quota,result.rateLimit.retryAfter);
          return result;
        }));
        this.savedSources.set(key,{at:saved?.result===result?saved.at:Date.now(),result});
        if(result.complete===false)complete=false;
        const immediate=upstreamGroups(input,result.routes,this.state),changed=immediate.groups.filter(g=>sent.get(g.id)!==g.revision);
        for(const g of changed)sent.set(g.id,g.revision);
        if(changed.length)emit({type:'candidates',groups:changed,pools:immediate.pools});
        while(this.savedSources.size>256)this.savedSources.delete(this.savedSources.keys().next().value!);
        await schedule(()=>integrate(result));
        if(result.rateLimit)this.report(`SOURCE_RATE_LIMITED:${source.id}`);
      }catch(e){complete=false;const code=e instanceof Error?e.message:'';
        this.report(`${code==='SOURCE_COOLDOWN'?'SOURCE_COOLDOWN':/TIMEOUT|abort/i.test(code)?'SOURCE_TIMEOUT':'SOURCE_FAILED'}:${source.id}`);}
    });
    jobs.push((async()=>{try{
      const tokens=[...endpoints,...this.chain.source.common],memory=await this.memory.adjacent(input.chainId,tokens);
      if(memory.length)await schedule(()=>integrate({pools:[],routes:[]},memory));
      const persisted=await this.store.adjacent(input.chainId,tokens),ages=new Map(memory.map(r=>[recordId(r.pool),r.observedAt]));
      const added=persisted.filter(r=>r.observedAt>(ages.get(recordId(r.pool))??-1));
      if(added.length||!memory.length)await schedule(()=>integrate({pools:[],routes:[]},added));
    }catch{complete=false;this.report('CACHE_READ_FAILED');}})());
    await Promise.all(jobs);await tail;
    // Do not quote temporary zero-L fallbacks while a later source can still
    // provide a liquid route. Reuse this round's state without another RPC.
    if(!sent.size)await publishGroups(true);
    emit({type:'end',complete});
  }
  private persist(rows:PoolRecord[]){
    for(const incoming of rows){const row=mergeRecord(undefined,incoming),id=recordId(row.pool),at=Math.max(this.persisted.get(id)??-1,this.inFlightWrites.get(id)?.observedAt??-1);
      if(row.observedAt>at)this.pendingWrites.set(id,mergeRecord(this.pendingWrites.get(id),row));}
    this.trimPending();
    this.writePending();
  }
  async learnIdentities(rows:PoolRecord[]){
    // Identity-only updates do not replace an existing depth or give it a new timestamp.
    await this.memory.put(this.chain.profile.chainId,rows);
    this.persist(rows);
  }
  private trimPending(){
    if(this.pendingWrites.size<=20000)return;
    while(this.pendingWrites.size>20000)this.pendingWrites.delete(this.pendingWrites.keys().next().value!);
    this.report('POOL_WRITE_QUEUE_FULL');
  }
  private writePending(){
    if(this.writing||!this.pendingWrites.size||Date.now()<this.retryWriteAt)return;
    this.writing=(async()=>{
      while(this.pendingWrites.size){
        const batch=[...this.pendingWrites.values()];this.pendingWrites.clear();
        this.inFlightWrites=new Map(batch.map(r=>[recordId(r.pool),r]));
        try{
          await this.store.put(this.chain.profile.chainId,batch);
          for(const row of batch){const id=recordId(row.pool);this.persisted.delete(id);this.persisted.set(id,row.observedAt);}
        }catch{
          for(const row of batch){const id=recordId(row.pool);this.pendingWrites.set(id,mergeRecord(this.pendingWrites.get(id),row));}
          this.trimPending();this.retryWriteAt=Date.now()+3000;this.report('POOL_WRITE_FAILED');return;
        }finally{this.inFlightWrites.clear();}
      }
    })().finally(()=>{this.writing=undefined;while(this.persisted.size>20000)this.persisted.delete(this.persisted.keys().next().value!);});
  }
  async flush(){
    await this.writing;
    this.retryWriteAt=0;this.writePending();await this.writing;
    return this.pendingWrites.size===0;
  }
}
export function eligible(r:PoolRecord,input:CandidateStreamRequest){
  const p=r.pool,s=r.snapshot;
  if(!s||s.state===3)return false;
  if([input.first,input.last].some(b=>b.enabled&&!b.internalMarket&&poolIdentity(b.pool)===poolIdentity(p)))return true;
  if(s?.state===0)return false; // Successfully read, but absent/uninitialized; distinct from unknown or L=0.
  if(p.protocol===0)return s.reserve0>0n&&s.reserve1>0n;
  // Initialized concentrated/bin pools remain available only for the
  // route-level fallback. Their zero-L options are filtered in buildGroups.
  return true;
}

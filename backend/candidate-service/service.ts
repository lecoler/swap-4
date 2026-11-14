import { bindCandidatePools,stableHash } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { candidateTiming } from '../../src/ecosystems/evm/config/timing';
import { poolIdentity } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { mergePools } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/identity';
import type { SourcePool } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import type { Candidates,Pool } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { CandidateGroup,CandidateQuoteGroup,CandidateStreamEvent,CandidateStreamRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { candidateSources,type Source,type SourceResult } from './sources';
import type { CandidateChain } from './chains';
import { computeGroups,type CandidateComputer } from './compute';
import { upstreamGroups } from './upstream-routes';
import { fixedMarketsOnly,directoryPoolFilter } from './routes';
import { connectionScope } from './connection-scope';
import { type PoolStore,type PoolRecord,recordId,mergeRecord,MemoryPoolStore,CANDIDATE_CACHE_REVISION } from './storage';
import { PoolState } from './pool-state';
import { uniqueCandidateGroups } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-group-identity';
import { SharedWork } from './work';
import { sourceDiscovery,type SourceDiscovery } from './discovery';
import { createHash } from 'node:crypto';
import { setImmediate as yieldToIO } from 'node:timers/promises';
import { stringifyCandidates } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { ScopeResult,ScopeTask } from './compute';
import { failureDetails,reportFailure,type Reporter } from './diagnostics';
import { forEachSlice } from './cpu-slices';
import {prepareTask,workerGroupIdentity,type GroupIdentity} from './preparation';
const GROUP_FILTER_REVISION='nonzero-liquidity-first-1';
const computationKey=(value:unknown)=>createHash('sha256').update(stringifyCandidates(value)).digest('hex');
type Message=CandidateStreamEvent extends infer E?E extends CandidateStreamEvent?Omit<E,'version'|'requestId'|'sequence'>:never:never;

export class CandidateService {
  private memory=new MemoryPoolStore();
  private discovery:SourceDiscovery;
  private persisted=new Map<string,number>();
  private pendingWrites=new Map<string,PoolRecord>();
  private inFlightWrites=new Map<string,PoolRecord>();
  private retryWriteAt=0;
  private writing?:Promise<void>;
  private scopes=new Map<string,{at:number;value:ScopeResult}>();
  private cpuStages=new Map<string,{calls:number;totalMs:number;maxMs:number}>();
  private measure<T>(stage:'scope-key'|'candidate-key'|'state-keys',run:()=>T):T{
    const start=performance.now();
    try{return run();}finally{
      const elapsed=performance.now()-start,stats=this.cpuStages.get(stage)??{calls:0,totalMs:0,maxMs:0};
      stats.calls++;stats.totalMs+=elapsed;stats.maxMs=Math.max(stats.maxMs,elapsed);this.cpuStages.set(stage,stats);
    }
  }
  private async scopeKey(task:ScopeTask,signal:AbortSignal){
    const input=task.input,hash=createHash('sha256');let cpuMs=0;
    const work=(run:()=>void)=>{const start=performance.now();try{run();}finally{cpuMs+=performance.now()-start;}};
    try{
      work(()=>hash.update(stringifyCandidates([input.chainId,input.tokenIn,input.tokenOut,input.amount,input.exactOutput,input.maxHops,
        input.first,input.last,input.context,input.children]).slice(0,-1)));
      for(const rows of [task.hints,task.known] as readonly (readonly unknown[])[]){
        work(()=>hash.update(',['));let first=true;
        await forEachSlice(rows,batch=>work(()=>{for(const row of batch){if(!first)hash.update(',');first=false;hash.update(stringifyCandidates(row));}}),signal);
        work(()=>hash.update(']'));
      }
      work(()=>hash.update(']'));return hash.digest('hex');
    }finally{
      const stats=this.cpuStages.get('scope-key')??{calls:0,totalMs:0,maxMs:0};
      stats.calls++;stats.totalMs+=cpuMs;stats.maxMs=Math.max(stats.maxMs,cpuMs);this.cpuStages.set('scope-key',stats);
    }
  }
  prune(now=Date.now()){
    this.memory.prune(now);
    for(const [key,row] of this.scopes)if(now-row.at>=candidateTiming(this.chain.profile.chainId).cacheMs)this.scopes.delete(key);
  }
  activity(){return {...this.memory.activity(),scopes:this.scopes.size,persisted:this.persisted.size,
    pendingWrites:this.pendingWrites.size,inFlightWrites:this.inFlightWrites.size,writing:Number(!!this.writing),cpuStages:Object.fromEntries(this.cpuStages)};}
  constructor(private chain:CandidateChain,private state:PoolState,private store:PoolStore,private work:SharedWork,
    private sources:(r:CandidateStreamRequest,c:CandidateChain,computer?:CandidateComputer)=>Source[]=candidateSources,private report:Reporter=()=>{},
    private background?:(input:CandidateStreamRequest)=>void,private computer?:CandidateComputer){this.discovery=sourceDiscovery(work);if(computer?.prepare)this.state.computer=computer;}
  private retainSource=async(result:SourceResult)=>{
    // Validate all identities, without new depth RPCs or fabricated fresh snapshots.
    const pools=await this.identify(result.pools,[],AbortSignal.timeout(5000));
    await forEachSlice(pools,async batch=>this.learnIdentities(batch.map(pool=>({pool,observedAt:0}))));
  };
  groupIdentity(input:CandidateStreamRequest){return workerGroupIdentity(this.computer,{chainId:input.chainId,metric:!!this.chain.deployment.metric});}
  private async identify(hints:readonly SourcePool[],known:readonly Pool[],signal:AbortSignal){
    if(!this.computer?.prepare)return this.state.identify(hints,known);
    return this.state.identifyAsync(hints,known,signal);
  }
  async stream(input:CandidateStreamRequest,send:((event:CandidateStreamEvent)=>void)|((event:CandidateStreamEvent)=>Promise<void>),signal:AbortSignal,retainAlternatives=false,supplement?:Promise<readonly Pool[]>,identifyGroup:GroupIdentity=this.groupIdentity(input)){
    if(signal.aborted)return;
    if(fixedMarketsOnly(input,this.chain.profile.wrappedNative)){
      // Fixed curves and optional native wrapping fully determine this graph.
      // The normal quote/probe client still checks amounts and execution.
      const at=Date.now(),c:Candidates={tokenIn:input.tokenIn,tokenOut:input.tokenOut,wrappedNative:this.chain.profile.wrappedNative,
        maxHops:BigInt(input.maxHops),first:input.first,last:input.last,pools:[],currencies:[],commonTokens:this.chain.source.common,
        depths:[],depthStates:[],liquidityFiltered:false,hasRoute:true,discoveryComplete:true,failures:[]};
      const request={candidates:c,bindings:[],amount:BigInt(input.amount),largestPoolIds:[],depthFiltered:false,context:input.context};
      const groups=computeGroups({input,request,candidates:c,v2Fees:this.chain.profile.v2FeePips,observedAt:at,
        expiresAt:at+candidateTiming(input.chainId).depthMs,hookRules:this.chain.hookFormulaRules,allowZeroLiquidityFallback:false,retainAlternatives});
      let sequence=0;
      if(groups.length)await send({version:1,requestId:input.requestId,sequence:++sequence,type:'candidates',groups,pools:[]});
      if(!signal.aborted)await send({version:1,requestId:input.requestId,sequence:++sequence,type:'end',complete:true});
      return;
    }
    this.background?.(input);
    const directoryFilter=directoryPoolFilter(input,this.chain.profile.wrappedNative,this.chain.source.common);
    const timing=candidateTiming(input.chainId),deadline=Date.now()+timing.roundMs-timing.prepareReserveMs;
    let sequence=0,complete=true,hints:SourcePool[]=[],version=0,dirty=false,publishing:Promise<void>|undefined,ended=false,sending=Promise.resolve();
    let allowZeroLiquidityFallback=false;
    const known=new Map<string,PoolRecord>(),sent=new Map<string,string>(),delivered=new Set<string>();
    const sentStates=new Map<string,string>();
    const identities=new Map<string,Pool>(),hintBatches=new Set<string>();
    let initializedIdentities=false,scopeDirty=false,scopeUrgent=false,rpcAllowed=false,urgentRpc=false,scoping:Promise<void>|undefined;
    let sortedDirectory:Pool[]=[];
    const lifetime=new AbortController(),budget=setTimeout(()=>lifetime.abort(),Math.max(1,deadline-Date.now()));
    const current=AbortSignal.any([signal,lifetime.signal]),live=()=>!ended&&!current.aborted;
    const problem=(code:string,error:unknown,source?:string)=>{
      if(current.aborted&&failureDetails(error).cancelled)return;
      complete=false;reportFailure(this.report,code,error,{chainId:input.chainId,requestId:input.requestId,...(source?{source}:{})});
    };
    let stop:(()=>void)|undefined;
    try{
    // Route hints and computed graphs publish independently. Serialize only
    // actual stream writes so backpressure, deduplication and sequence stay shared.
    const emit=(message:Message)=>sending=sending.then(async()=>{if(!signal.aborted&&!ended){
      let payload:Message=message;
      if(message.type==='candidates'){
        await identifyGroup.prepare?.(message.groups,current);
        const groups:CandidateQuoteGroup[]=[];
        await forEachSlice(message.groups,batch=>{groups.push(...uniqueCandidateGroups(batch,delivered,identifyGroup));},current,8);
        payload={...message,groups:groups.map(({id,revision,legs,group})=>({id,revision,legs,group}))};
      }
      // Depth updates still feed prices even when the route was already sent by
      // an upstream source. They do not trigger another path quote.
      if(payload.type==='candidates'&&!payload.groups.length&&!payload.poolStates)return;
      await send({...payload,version:1,requestId:input.requestId,sequence:++sequence});
    }});
    const endpoints=[input.first.enabled?input.first.tokenOut:input.tokenIn,input.last.enabled?input.last.tokenIn:input.tokenOut];
    const accept=async(records:PoolRecord[])=>{
      if(!live())return;
      await forEachSlice(records,async batch=>{
        const changed:PoolRecord[]=[];
        for(const r of batch){
          // Identities already live in the structural directory. Only actual
          // states can change candidate pricing or invalidate its computation.
          if(!r.snapshot)continue;
          const id=recordId(r.pool),old=known.get(id),merged=mergeRecord(old,r);
          if(merged!==old){known.set(id,merged);version++;dirty=true;changed.push(merged);}
        }
        if(!changed.length)return;
        this.state.seed(changed);
        await this.memory.put(input.chainId,changed);this.persist(changed);
      },current);
      requestPublish();
    };
    const rememberIdentities=async(pools:Pool[])=>{
      let changed=false;
      await forEachSlice(pools,async batch=>{
        const added:PoolRecord[]=[];
        for(const pool of batch){if(directoryFilter&&!directoryFilter(pool))continue;const id=recordId(pool);if(!identities.has(id)){identities.set(id,pool);changed=true;added.push({pool,observedAt:0});}}
        await this.memory.put(input.chainId,added);
      },current);
      return changed;
    };
    const identify=async(hints:readonly SourcePool[],pools:readonly Pool[]=[])=>{
      return this.identify(hints,pools,current);
    };
    const requestScope=(urgent:boolean):Promise<void>=>{
      scopeDirty=true;scopeUrgent ||= urgent;
      if(scoping)return scoping;
      scoping=(async()=>{
        // Coalesce results already ready in this turn, without a time window.
        // Cached routes and HTTP writes get an I/O turn before enrichment.
        await yieldToIO();
        while(scopeDirty&&live()){
          scopeDirty=false;
          const urgent=scopeUrgent,cachedOnly=!rpcAllowed;scopeUrgent=false;
          if(this.computer?.prepare&&!identities.size&&!hints.length)continue;
          // Keys are already owned by the directory; comparator calls must not
          // repeatedly hash or mutate the identity memo's LRU ordering.
          if(sortedDirectory.length!==identities.size)sortedDirectory=this.computer?.prepare?[...identities.values()]:[...identities].sort(([a],[b])=>a.localeCompare(b)).map(([,pool])=>pool);
          const task:ScopeTask={input,hints,known:sortedDirectory};
          let scoped:ScopeResult;
          if(this.computer?.prepare){
            // ComputePool owns the shared five-second directory cache. There
            // is no second service cache or second directory digest here.
            scoped=(await prepareTask(this.computer,{kind:'directory',input:{...input,metric:!!this.chain.deployment.metric},hints,known:task.known},current)).value;
          }else{
            const key=await this.scopeKey(task,current),saved=this.scopes.get(key);
            scoped=saved&&Date.now()-saved.at<timing.cacheMs?saved.value:
              this.computer?.scope?await this.computer.scope(key,task,current):connectionScope(input,task.hints,task.known,this.chain);
            if(!saved||scoped!==saved.value){
              this.scopes.set(key,{at:Date.now(),value:scoped});
              while(this.scopes.size>128)this.scopes.delete(this.scopes.keys().next().value!);
            }
          }
          if(!live())return;
          // Depth I/O never holds the structural merge loop. PoolState merges
          // in-flight reads, while ready individual states publish immediately.
          const readDepth=(pools:readonly Pool[],sourceHints:SourcePool[]=[])=>{
            const reading=this.state.read(sourceHints,pools,{urgent,cachedOnly,onReady:accept,signal:current})
              .then(accept).catch(error=>problem('POOL_STATE_UNAVAILABLE',error))
              .finally(()=>progress.delete(reading));
            progress.add(reading);return reading;
          };
          // Deliver fresh memory/source states immediately. Redis/SQL only
          // reads identities proven to participate in a legal connection.
          const immediate=this.state.read(scoped.hints,scoped.known,{urgent,cachedOnly:true,onReady:accept,signal:current})
            .then(accept).catch(error=>problem('POOL_STATE_UNAVAILABLE',error)).finally(()=>progress.delete(immediate));
          progress.add(immediate);
          // Fresh source hints own their existing independent depth work. A
          // slow catalog cannot hold a new pool's first RPC (or vice versa).
          if(!cachedOnly&&scoped.hints.length)void readDepth([],scoped.hints);
          const reading=(async()=>{
            try{
              const rows=scoped.known.length?await this.store.byIdentity(input.chainId,scoped.known,async batch=>{
                await accept(batch);if(live())void readDepth(batch.map(r=>r.pool));
              }):[];
              await accept(rows);
            }catch(error){problem('POOL_STORE_READ_FAILED',error);}
            if(live())await readDepth(scoped.known,scoped.hints);
          })().finally(()=>progress.delete(reading));
          progress.add(reading);
        }
      })().finally(()=>{
        scoping=undefined;
        // A producer can arrive after the loop's last check but before this
        // Promise settles. Its update must remain part of the awaited tail.
        if(scopeDirty&&live())return requestScope(scopeUrgent);
      });
      return scoping;
    };
    const integrate=async(result:SourceResult,records:PoolRecord[]=[],urgent=false,cachedOnly=false)=>{
      if(!live())return;
      // Shared storage can already contain Metric pools from newer clients.
      // An older client must not receive a route using an unknown adapter.
      records=records.filter(r=>(r.pool.protocol!==3||!!this.chain.deployment.metric)&&(!directoryFilter||directoryFilter(r.pool)));
      const upstream=result.routes.length?await prepareTask(this.computer,{kind:'upstream',input:{...input,metric:!!this.chain.deployment.metric},routes:result.routes},current):{groups:[],pools:[]};
      const routeUpdates=upstream.groups.filter(g=>sent.get(g.id)!==g.revision);
      if(routeUpdates.length){
        for(const g of routeUpdates)sent.set(g.id,g.revision);
        // These routes are already locally validated. An unrelated directory
        // calculation must not delay their first delivery.
        await emit({type:'candidates',groups:routeUpdates,pools:upstream.pools});
      }
      this.persist(upstream.pools.map(pool=>({pool,observedAt:0})));
      let changed=false;
      if(!initializedIdentities){initializedIdentities=true;changed=await rememberIdentities(await identify([],input.knownPools));}
      const hintKey=result.pools.length?computationKey(result.pools):undefined;
      const newHints=hintKey!==undefined&&!hintBatches.has(hintKey);
      if(newHints){hintBatches.add(hintKey!);hints=mergePools([hints,result.pools]);changed=true;}
      // Keep locally verified pool identities even when this request does not
      // use them. Learning identity does not add an RPC or renew its depth.
      const discovered=(newHints?await identify(result.pools):[]).map(pool=>({pool,observedAt:0}));
      changed=await rememberIdentities(discovered.map(r=>r.pool))||changed;
      await forEachSlice(discovered,batch=>{this.persist([...batch]);},current);
      const added=records.filter(r=>!identities.has(recordId(r.pool))).map(r=>r.pool);
      if(added.length)changed=await rememberIdentities(await identify([],added))||changed;
      await accept(records);
      requestPublish();
      if(!cachedOnly&&!rpcAllowed){rpcAllowed=true;changed=true;}
      if(urgent&&!cachedOnly&&!urgentRpc){urgentRpc=true;changed=true;}
      if(changed)await requestScope(urgent);
    };
    const publishGroups=async()=>{
      const revision=version;
      const ordered=this.computer?.prepare?await prepareTask(this.computer,{kind:'records',input:{chainId:input.chainId},rows:[...known.values()]},current):[...known].sort(([a],[b])=>a.localeCompare(b)).map(([,r])=>r);
      // Retain original row references for the later stale-state guard.
      const rows=ordered.map(r=>known.get(recordId(r.pool))!)
        .map(r=>Date.now()<r.observedAt||Date.now()-r.observedAt>=timing.depthMs?{...r,snapshot:undefined}:r);const active=rows.filter(r=>eligible(r,input));
      const c:Candidates={tokenIn:input.tokenIn,tokenOut:input.tokenOut,wrappedNative:this.chain.profile.wrappedNative,maxHops:BigInt(input.maxHops),
        first:input.first,last:input.last,pools:active.map(r=>r.pool),snapshots:active.map(r=>r.snapshot!),depths:active.map(r=>r.snapshot?.depth??0n),depthStates:active.map(r=>r.snapshot?.state??3),
        currencies:[],commonTokens:this.chain.source.common,liquidityFiltered:active.length!==rows.length,hasRoute:true,discoveryComplete:true,failures:[]};
      const request={candidates:c,bindings:bindCandidatePools(c.pools,this.chain.deployment,{context:input.context}),amount:BigInt(input.amount),largestPoolIds:[],depthFiltered:true,context:input.context};
      if(!active.length&&!input.first.enabled&&!input.last.enabled)return;
      const at=Math.min(Date.now(),...active.map(r=>r.observedAt));
      // Cache a filtered graph only for this exact amount, context, deployment and state.
      // Missing/expired ordinary state does not trigger a second lookup.
      // These are internal cache keys, not pool/route identities or contract hashes.
      const ttl=at+timing.depthMs-Date.now(),key=this.measure('candidate-key',()=>computationKey([CANDIDATE_CACHE_REVISION,GROUP_FILTER_REVISION,allowZeroLiquidityFallback,retainAlternatives,input.chainId,c,input.amount,input.exactOutput,input.context,input.children,this.chain.deployment,this.chain.profile.v2FeePips,this.chain.hookFormulaRules]));
      let groups:CandidateGroup[]|undefined;
      if(ttl>0)groups=await this.memory.candidates(key);
      if(!groups){
        const task={request,candidates:c,input,v2Fees:this.chain.profile.v2FeePips,observedAt:at,expiresAt:at+timing.depthMs,hookRules:this.chain.hookFormulaRules,allowZeroLiquidityFallback,retainAlternatives};
        const cached=new AbortController(),computeSignal=AbortSignal.any([current,cached.signal]);
        const calculation=this.computer?this.computer.compute(key,task,computeSignal):this.work.run(`compute:${key}`,async()=>computeGroups(task));
        // A slow/missing Redis candidate entry must not hold a graph whose
        // complete depth is already available. Cancel only this CPU subscriber.
        const remote=ttl>0?this.store.candidates(key).catch(error=>{reportFailure(this.report,'CANDIDATE_CACHE_READ_FAILED',error,{chainId:input.chainId,requestId:input.requestId});return undefined;}):Promise.resolve(undefined);
        try{groups=await Promise.race([calculation,remote.then(value=>value??calculation)]);}
        finally{cached.abort();}
        const remaining=at+timing.depthMs-Date.now();
        if(remaining>0){await this.memory.saveCandidates(key,groups,remaining);void this.store.saveCandidates(key,groups,remaining).catch(()=>this.report('CANDIDATE_CACHE_WRITE_FAILED'));}}
      // Newly discovered identities do not invalidate a ready partial graph.
      // Only a changed/expired state used by this computation makes it stale.
      if(!live()||Date.now()>=at+timing.depthMs||
        revision!==version&&active.some(r=>known.get(recordId(r.pool))!==r))return;
      const changed=groups.filter(g=>sent.get(g.id)!==g.revision);for(const g of changed)sent.set(g.id,g.revision);
      const stateUpdates=this.measure('state-keys',()=>active.map(r=>[recordId(r.pool),computationKey([r.observedAt,r.snapshot])] as const));
      const depthChanged=stateUpdates.some(([id,state])=>sentStates.get(id)!==state);
      if(changed.length||depthChanged&&delivered.size){
        for(const [id,state] of stateUpdates)sentStates.set(id,state);
        await emit({type:'candidates',groups:changed,pools:c.pools as Pool[],
          poolStates:active.map(r=>({snapshot:r.snapshot!,observedAt:r.observedAt}))});
      }
    };
    const requestPublish=()=>{
      if(publishing||!dirty||!live())return;
      publishing=(async()=>{
        while(dirty&&live()){
          dirty=false;
          await publishGroups();
        }
      })().catch(error=>problem('CANDIDATE_PREPARATION_FAILED',error)).finally(()=>{
        publishing=undefined;if(dirty&&live())requestPublish();
      });
    };
    const empty={pools:[],routes:[]};
    const consume=async(records:PoolRecord[],cachedOnly=false)=>{await integrate(empty,records,true,cachedOnly);};
    const progress=new Set<Promise<void>>();
    const consumeReady=(records:PoolRecord[])=>{
      // Start missing depth as soon as a DB/Redis page arrives. Do not make
      // subsequent directory pages wait for that RPC to finish.
      const job=consume(records).catch(error=>problem('POOL_INTEGRATION_FAILED',error))
        .finally(()=>progress.delete(job));
      progress.add(job);
    };
    // Start local/known identities before external discovery, without waiting
    // for the whole SQL adjacency result or holding a shared I/O queue.
    const readStore=async(read:()=>Promise<PoolRecord[]>)=>{
      try{return await read();}catch(error){problem('POOL_STORE_READ_FAILED',error);return [];}
    };
    const jobs:Promise<void>[]=[(async()=>{
      const tokens=[...endpoints,...this.chain.source.common];
      try{
        const memory=await readStore(()=>this.memory.adjacent(input.chainId,tokens,undefined,directoryFilter));
        const first=consume(memory,true);
        const knownPools=(await identify([],input.knownPools)).filter(p=>!directoryFilter||directoryFilter(p));
        await Promise.all([first,
          knownPools.length?readStore(()=>this.store.byIdentity(input.chainId,knownPools,consumeReady)).then(rows=>consume(rows)):Promise.resolve(),
          readStore(()=>this.store.adjacent(input.chainId,tokens,consumeReady,directoryFilter,true)).then(rows=>consume(rows))]);
      }catch(error){problem('POOL_INTEGRATION_FAILED',error);}
    })()];
    // The fast producer belongs to this same round. Learn identities without
    // inventing a depth timestamp, then reuse PoolState's in-flight/fresh reads.
    if(supplement)jobs.push(supplement.then(pools=>consume(pools.map(pool=>({pool,observedAt:0})))).catch(error=>problem('POOL_INTEGRATION_FAILED',error)));
    const sources=this.sources(input,this.chain,this.computer);
    const pairKey=stableHash([input.chainId,endpoints.map(t=>t.toLowerCase()),this.chain.profile.sources,this.chain.deployment]);
    const pairSources=new Set(['pancake','transit','tokenpocket','uniswap','metric-route']);
    for(const id of pairSources){
      const saved=this.discovery.pair(`${id}:${pairKey}`,timing.cacheMs);
      if(saved.pools.length||saved.routes.length)jobs.push(integrate(saved).catch(error=>problem('SOURCE_INTEGRATION_FAILED',error,id)));
    }
    const partial=(result:SourceResult)=>{
      const job=integrate(result).catch(error=>problem('SOURCE_PROGRESS_FAILED',error)).finally(()=>progress.delete(job));
      progress.add(job);
    };
    jobs.push(...sources.map(async source=>{
      let result:SourceResult;
      try{
        result=await this.discovery.read(source,timing.cacheMs,deadline,pairSources.has(source.id)?pairKey:undefined,partial,{signal:current,retain:this.retainSource});
      }catch(error){const code=error instanceof Error?error.message:'';
        if(code==='SOURCE_DEFERRED'){complete=false;this.report(`SOURCE_DEFERRED:${source.id}`,{reason:'BACKGROUND_PENDING',chainId:input.chainId,requestId:input.requestId,source:source.id});return;}
        const kind=code==='SOURCE_KEY_COOLDOWN'||code==='SOURCE_COOLDOWN'?code:
          failureDetails(error).timeout?'SOURCE_TIMEOUT':'SOURCE_FAILED';
        problem(`${kind}:${source.id}`,error,source.id);return;}
      if(result.complete===false)complete=false;
      try{await integrate(result);}catch(error){problem('SOURCE_INTEGRATION_FAILED',error,source.id);}
      if(result.rateLimit)this.report(`SOURCE_RATE_LIMITED:${source.id}`);
      else if(result.failure)this.report(`${result.failure}:${source.id}`);
    }));
    const stopped=new Promise<void>(resolve=>{stop=()=>resolve();if(current.aborted)resolve();else current.addEventListener('abort',stop,{once:true});});
    await Promise.race([(async()=>{await Promise.all(jobs);while(progress.size)await Promise.all(progress);})(),stopped]);
    current.removeEventListener('abort',stop!);
    if(current.aborted)complete=false;
    while(publishing)await publishing;
    // Do not quote temporary zero-L fallbacks while a later source can still
    // provide a liquid route. Reuse this round's state without another RPC.
    if(!sent.size&&live()){allowZeroLiquidityFallback=true;dirty=true;requestPublish();while(publishing)await publishing;}
    clearTimeout(budget);
    await emit({type:'end',complete});ended=true;
    }finally{
      clearTimeout(budget);ended=true;if(stop)current.removeEventListener('abort',stop);lifetime.abort();
    }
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
          while(this.persisted.size>20000)this.persisted.delete(this.persisted.keys().next().value!);
        }catch{
          for(const row of batch){const id=recordId(row.pool);this.pendingWrites.set(id,mergeRecord(this.pendingWrites.get(id),row));}
          this.trimPending();this.retryWriteAt=Date.now()+3000;this.report('POOL_WRITE_FAILED');return;
        }finally{this.inFlightWrites.clear();}
      }
    })().finally(()=>{this.writing=undefined;});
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

import { stableHash } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { mergePools } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/identity';
import type { SourcePool } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import type { Source,SourceResult,SourceRoute } from './sources';
import { SharedWork } from './work';
import { createHash } from 'node:crypto';
import { CANDIDATE_CACHE_MS } from '../../src/ecosystems/evm/config/timing';
import { failureDetails } from './diagnostics';
import type { FailureDetails } from './diagnostics';

type Timed<T>={at:number;value:T};
interface Pair { at:number;pools:Map<string,Timed<SourcePool>>;routes:Map<string,Timed<SourceRoute>> }
type Retain=(result:SourceResult)=>Promise<void>;
interface Listener { send:(result:SourceResult)=>void;deferred:boolean }
interface Job { at:number;promise:Promise<Timed<SourceResult>>;listeners:Set<Listener>;pairs:Set<string>;retain:Set<Retain> }
const shared=new WeakMap<SharedWork,SourceDiscovery>();
/** All chain/Metric services using one scheduler share completed queries too. */
export function sourceDiscovery(work:SharedWork){
  let value=shared.get(work);if(!value){value=new SourceDiscovery(work);shared.set(work,value);}return value;
}
const requestHash=(key:string)=>createHash('sha256').update(key).digest('hex').slice(0,24);

function rememberFresh<T extends {at:number}>(cache:Map<string,T>,key:string,entry:T,capacity:number,ttl:number){
  // Map.set alone leaves a refreshed key in its original eviction position.
  cache.delete(key);
  cache.set(key,entry);
  if(cache.size<=capacity)return;
  const now=Date.now();
  for(const [id,item] of cache)if(now-item.at>=ttl)cache.delete(id);
  if(cache.size>capacity)cache.delete(cache.keys().next().value!);
}
/** Public discoveries and completed actual queries have deliberately different keys. */
export class SourceDiscovery {
  private results=new Map<string,Timed<SourceResult>>();
  private pages=new Map<string,Timed<any>>();
  private pairs=new Map<string,Pair>();
  private goPlusMissingUntil=new Map<string,number>();
  private jobs=new Map<string,Job>();
  private closed=false;
  constructor(private work:SharedWork){}
  prune(now=Date.now(),ttl=CANDIDATE_CACHE_MS){
    for(const cache of [this.results,this.pages])for(const [key,row] of cache)if(now-row.at>=ttl)cache.delete(key);
    for(const [key,pair] of this.pairs){
      if(now-pair.at>=ttl){this.pairs.delete(key);continue;}
      for(const rows of [pair.pools,pair.routes])for(const [id,row] of rows)if(now-row.at>=ttl)rows.delete(id);
      if(!pair.pools.size&&!pair.routes.size)this.pairs.delete(key);
    }
    for(const [key,until] of this.goPlusMissingUntil)if(until<=now)this.goPlusMissingUntil.delete(key);
  }
  activity(now=Date.now()){
    let oldestJobMs=0;for(const job of this.jobs.values())oldestJobMs=Math.max(oldestJobMs,now-job.at);
    return {results:this.results.size,pages:this.pages.size,pairs:this.pairs.size,missingKeys:this.goPlusMissingUntil.size,
      jobs:this.jobs.size,listeners:[...this.jobs.values()].reduce((n,job)=>n+job.listeners.size,0),
      oldestJobMs};
  }
  pair(key:string,ttl:number):SourceResult{
    const pair=this.pairs.get(key),now=Date.now();
    if(!pair)return {pools:[],routes:[]};
    for(const rows of [pair.pools,pair.routes])for(const [id,row] of rows)if(now-row.at>=ttl)rows.delete(id);
    return {pools:[...pair.pools.values()].map(r=>r.value),routes:[...pair.routes.values()].map(r=>r.value)};
  }
  private remember(key:string,result:SourceResult,at:number,ttl:number){
    if(!result.pools.length&&!result.routes.length)return;
    const pair=this.pairs.get(key)??{at:-Infinity,pools:new Map(),routes:new Map()};
    for(const pool of result.pools){
      const id=`${pool.protocol}:${pool.manager??''}:${pool.id}`.toLowerCase(),old=pair.pools.get(id);
      if(!old||at>old.at)pair.pools.set(id,{at,value:mergePools([old?[old.value]:[],[pool]])[0]});
    }
    for(const route of result.routes){
      const id=stableHash([route.tokens,route.factories,route.directions,route.pools.map(p=>[p.protocol,p.manager,p.id])]);
      if(at>(pair.routes.get(id)?.at??-1))pair.routes.set(id,{at,value:route});
    }
    // Bound pair buckets, never silently truncate a returned list or route set.
    if(at>pair.at){
      pair.at=at;
      rememberFresh(this.pairs,key,pair,256,ttl);
    }
  }
  async read(source:Source,ttl:number,deadline:number,pairKey:string|undefined,onProgress:(result:SourceResult)=>void,
    options:{signal?:AbortSignal;retain?:Retain}={}){
    if(this.closed)throw Error('SOURCE_CLOSED');
    if(options.signal?.aborted)throw Error('SOURCE_CANCELLED');
    const key=`source:${source.id}:${source.key}`,requestKey=requestHash(key),saved=this.results.get(key),pair=pairKey?`${source.id}:${pairKey}`:undefined;
    if(saved&&Date.now()-saved.at<ttl){
      if(pair)this.remember(pair,saved.value,saved.at,ttl);
      this.work.observe('SOURCE_DISCOVERY',{source:source.id,requestKey,reason:'CACHE_HIT'});return saved.value;
    }
    if(source.id==='goplus' && (this.goPlusMissingUntil.get(key)??0)>Date.now()){
      this.work.observe('SOURCE_DISCOVERY',{source:source.id,requestKey,reason:'KEY_COOLDOWN'});
      throw Error('SOURCE_KEY_COOLDOWN');
    }
    const foregroundEnd=Math.min(deadline,Date.now()+source.timeoutMs);
    let job=this.jobs.get(key);
    this.work.observe('SOURCE_DISCOVERY',{source:source.id,requestKey,reason:job?'INFLIGHT_JOIN':'START'});
    if(!job){
      const current:Job={at:Date.now(),promise:undefined!,listeners:new Set(),pairs:new Set(),retain:new Set()};job=current;
      const end=source.backgroundTimeoutMs?Date.now()+source.backgroundTimeoutMs:foregroundEnd;
      current.promise=this.work.run(key,async()=>{
      const diagnostic:Omit<FailureDetails,'reason'>={requestKey};
      const publish=(result:SourceResult)=>{for(const listener of current.listeners)listener.send(result);};
      const run=async(signal:AbortSignal)=>{
        let oldestPageAt=Infinity;
        const result=await source.run(signal,{
          progress:publish,
          observe:details=>Object.assign(diagnostic,details),
          page:async(url,load)=>{
            const pageKey=`page:${source.id}:${url}`,cached=this.pages.get(pageKey);
            if(cached&&Date.now()-cached.at<ttl){
              oldestPageAt=Math.min(oldestPageAt,cached.at);
              return {body:cached.value,at:cached.at};
            }
            const pageDiagnostic:Omit<FailureDetails,'reason'>={requestKey:requestHash(pageKey)};
            const page=await this.work.run(pageKey,()=>this.work.quota(source.quota,end,async pageSignal=>{
              const body=await load(pageSignal,details=>Object.assign(pageDiagnostic,details)),at=Date.now();
              rememberFresh(this.pages,pageKey,{value:body,at},1024,ttl);
              return {body,at};
            },undefined,{diagnostic:pageDiagnostic}));
            oldestPageAt=Math.min(oldestPageAt,page.at);
            return page;
          },
        });
        if(result.rateLimit&&!source.paged)this.work.rateLimited(source.quota,result.rateLimit.retryAfter);
        const at=Math.min(Date.now(),oldestPageAt);
        if(result.complete!==false)rememberFresh(this.results,key,{value:result,at},512,ttl);
        for(const pair of current.pairs)this.remember(pair,result,at,ttl);
        this.work.observe('SOURCE_RESULT_READY',{source:source.id,requestKey,reason:result.complete===false?'PARTIAL':'SUCCESS',pools:result.pools.length,routes:result.routes.length});
        await Promise.all([...current.retain].map(async retain=>{
          try{await retain(result);this.work.observe('SOURCE_RESULT_RETAINED',{source:source.id,requestKey,reason:'RETAINED',pools:result.pools.length});}
          catch(error){this.work.reportFailure('SOURCE_RETAIN_FAILED',error,{source:source.id,requestKey});}
        }));
        // A still-open stream may consume late pools; ended streams only retain identities.
        for(const listener of current.listeners)if(listener.deferred)listener.send(result);
        return {value:result,at};
      };
      // Each uncached page checks the source cooldown and starts immediately.
      // All pages share this query's deadline; fetchedAt survives cache hits.
      return source.paged?run(AbortSignal.timeout(Math.max(1,end-Date.now()))):this.work.quota(source.quota,end,run,undefined,{diagnostic});
      }).catch(error=>{
        if(source.id==='goplus' && failureDetails(error).details.reason==='TOKEN_DATA_UNAVAILABLE'){
          const now=Date.now();
          // Expiries are ordered. Keep only the last 5s of actual missing-data replies.
          for(const [id,until] of this.goPlusMissingUntil){
            if(until>now)break;
            this.goPlusMissingUntil.delete(id);
          }
          this.goPlusMissingUntil.set(key,now+CANDIDATE_CACHE_MS);
        }
        throw error;
      }).finally(()=>this.jobs.delete(key));
      this.jobs.set(key,current);
    }
    if(pair)job.pairs.add(pair);
    if(source.backgroundTimeoutMs&&options.retain)job.retain.add(options.retain);
    const listener:Listener={send:onProgress,deferred:false},current=job;
    current.listeners.add(listener);
    const remove=()=>{current.listeners.delete(listener);options.signal?.removeEventListener('abort',remove);};
    options.signal?.addEventListener('abort',remove,{once:true});
    let timer:ReturnType<typeof setTimeout>|undefined,cancel:(()=>void)|undefined;
    try{
      const waiting=new Promise<never>((_,reject)=>{
        if(source.backgroundTimeoutMs)timer=setTimeout(()=>{listener.deferred=true;reject(Error('SOURCE_DEFERRED'));},Math.max(1,foregroundEnd-Date.now()));
        cancel=()=>reject(Error('SOURCE_CANCELLED'));options.signal?.addEventListener('abort',cancel,{once:true});
      });
      return (await Promise.race([current.promise,waiting])).value;
    }finally{
      clearTimeout(timer);if(cancel)options.signal?.removeEventListener('abort',cancel);
      if(!listener.deferred||!options.signal||options.signal.aborted)remove();
      else void current.promise.then(remove,remove);
    }
  }
  async close(){
    this.closed=true;await Promise.allSettled([...this.jobs.values()].map(job=>job.promise));
  }
}

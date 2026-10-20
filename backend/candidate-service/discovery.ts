import { stableHash } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { mergePools } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/identity';
import type { SourcePool } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import type { Source,SourceResult,SourceRoute } from './sources';
import { SharedWork } from './work';

type Timed<T>={at:number;value:T};
interface Pair { pools:Map<string,Timed<SourcePool>>;routes:Map<string,Timed<SourceRoute>> }
/** Public discoveries and completed actual queries have deliberately different keys. */
export class SourceDiscovery {
  private results=new Map<string,Timed<SourceResult>>();
  private pages=new Map<string,Timed<any>>();
  private pairs=new Map<string,Pair>();
  private subscribers=new Map<string,Set<(result:SourceResult)=>void>>();
  constructor(private work:SharedWork){}
  pair(key:string,ttl:number):SourceResult{
    const pair=this.pairs.get(key),now=Date.now();
    if(!pair)return {pools:[],routes:[]};
    for(const rows of [pair.pools,pair.routes])for(const [id,row] of rows)if(now-row.at>=ttl)rows.delete(id);
    return {pools:[...pair.pools.values()].map(r=>r.value),routes:[...pair.routes.values()].map(r=>r.value)};
  }
  private remember(key:string,result:SourceResult,at:number){
    let pair=this.pairs.get(key);
    if(!pair){pair={pools:new Map(),routes:new Map()};this.pairs.set(key,pair);}
    for(const pool of result.pools){
      const id=`${pool.protocol}:${pool.manager??''}:${pool.id}`.toLowerCase(),old=pair.pools.get(id);
      if(!old||at>old.at)pair.pools.set(id,{at,value:mergePools([old?[old.value]:[],[pool]])[0]});
    }
    for(const route of result.routes){
      const id=stableHash([route.tokens,route.factories,route.directions,route.pools.map(p=>[p.protocol,p.manager,p.id])]);
      if(at>(pair.routes.get(id)?.at??-1))pair.routes.set(id,{at,value:route});
    }
    // Bound pair buckets, never silently truncate a returned list or route set.
    while(this.pairs.size>256)this.pairs.delete(this.pairs.keys().next().value!);
  }
  async read(source:Source,ttl:number,deadline:number,pairKey:string|undefined,onProgress:(result:SourceResult)=>void){
    const key=`source:${source.id}:${source.key}`,saved=this.results.get(key);
    if(saved&&Date.now()-saved.at<ttl)return saved.value;
    const subscribers=this.subscribers.get(key)??new Set();
    subscribers.add(onProgress);this.subscribers.set(key,subscribers);
    try{return await this.work.run(key,async()=>{
      const end=Math.min(deadline,Date.now()+source.timeoutMs);
      const publish=(result:SourceResult)=>{
        for(const listener of this.subscribers.get(key)??[])listener(result);
      };
      const run=async(signal:AbortSignal)=>{
        const result=await source.run(signal,{
          progress:publish,
          page:async(url,load)=>{
            const pageKey=`page:${source.id}:${url}`,cached=this.pages.get(pageKey);
            if(cached&&Date.now()-cached.at<ttl)return {body:cached.value,at:cached.at};
            return this.work.run(pageKey,()=>this.work.quota(source.quota,end,async pageSignal=>{
              const body=await load(pageSignal),at=Date.now();this.pages.set(pageKey,{value:body,at});
              while(this.pages.size>1024)this.pages.delete(this.pages.keys().next().value!);
              return {body,at};
            }));
          },
        });
        if(result.rateLimit)this.work.rateLimited(source.quota,result.rateLimit.retryAfter);
        const at=Date.now();
        if(result.complete!==false)this.results.set(key,{value:result,at});
        if(pairKey)this.remember(`${source.id}:${pairKey}`,result,at);
        while(this.results.size>512)this.results.delete(this.results.keys().next().value!);
        return result;
      };
      // Each uncached page checks the source cooldown and starts immediately.
      // All pages share this query's deadline; fetchedAt survives cache hits.
      return source.paged?run(AbortSignal.timeout(Math.max(1,end-Date.now()))):this.work.quota(source.quota,end,run);
    });}finally{
      subscribers.delete(onProgress);if(!subscribers.size)this.subscribers.delete(key);
    }
  }
}

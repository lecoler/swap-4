/** Shared jobs survive one subscriber leaving. Deadlines belong to the job, not each waiter. */
export class SharedWork {
  private active=new Map<string,Promise<unknown>>();
  private cooldown=new Map<string,number>();
  private tails=new Map<string,Promise<unknown>>();
  run<T>(key:string,run:()=>Promise<T>):Promise<T>{
    const previous=this.active.get(key);if(previous)return previous as Promise<T>;
    const value=run().finally(()=>this.active.delete(key));this.active.set(key,value);return value;
  }
  rateLimited(scope:string,retryAfter?:string){
    const seconds=Number(retryAfter),date=Date.parse(retryAfter??'');
    this.cooldown.set(scope,Number.isFinite(seconds)?Date.now()+Math.max(1,seconds)*1000:Number.isFinite(date)?Math.max(Date.now()+1000,date):Date.now()+5000);
  }
  async quota<T>(scope:string,deadline:number,run:(signal:AbortSignal)=>Promise<T>):Promise<T>{
    const previous=this.tails.get(scope)??Promise.resolve();
    const job=previous.catch(()=>undefined).then(async()=>{
      const now=Date.now();
      if((this.cooldown.get(scope)??0)>now)throw Error('SOURCE_COOLDOWN');
      if(now>=deadline)throw Error('SOURCE_TIMEOUT');
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),deadline-now);
      try{return await run(controller.signal);}catch(error){
        let e=error as {status?:number;retryAfter?:string;headers?:Headers;cause?:unknown};
        // viem wraps the HTTP 429 in a chain of call errors.
        for(let i=0;i<8&&e?.status===undefined&&e?.cause;i++)e=e.cause as typeof e;
        if(e?.status===429)this.rateLimited(scope,e.retryAfter??e.headers?.get('retry-after')??undefined);
        else if(!controller.signal.aborted)this.cooldown.set(scope,Date.now()+3000);
        throw error;
      }finally{clearTimeout(timer);}
    });
    this.tails.set(scope,job);void job.finally(()=>{if(this.tails.get(scope)===job)this.tails.delete(scope);}).catch(()=>undefined);
    return job;
  }
}

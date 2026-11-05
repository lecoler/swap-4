import { AsyncLocalStorage } from 'node:async_hooks';
import { failureDetails,reportFailure,type Reporter,type FailureDetails } from './diagnostics';

/** A queued pool read can be promoted without creating a second RPC. */
export class WorkPriority {
  private listeners = new Set<() => void>();
  constructor(public urgent = false) {}
  promote() {
    if (this.urgent) return;
    this.urgent = true;
    for (const listener of this.listeners) listener();
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
}
export const rpcPriority = new AsyncLocalStorage<WorkPriority>();
interface Job {
  deadline: number;
  priority: WorkPriority;
  start(): void;
  reject(error: Error): void;
}
interface Queue { running: number; background: number; jobs: Job[] }
export interface WorkLimit { concurrent: number; background: number; queued: number }
interface WorkOptions { signal?: AbortSignal; handleFailure?: (error: unknown) => void; diagnostic?:Omit<FailureDetails,'reason'> }
const limits = (scope: string): WorkLimit|undefined => scope.startsWith('rpc:')
  ? { concurrent: 4, background: 3, queued: 256 }
  : undefined;

/** Shared jobs survive a subscriber leaving. Register before acquiring capacity. */
export class SharedWork {
  private active = new Map<string, {promise:Promise<unknown>;at:number}>();
  private cooldown = new Map<string, number>();
  private rateLimits = new Map<string,{failures:number;until:number;generation:number}>();
  private failureGeneration=0;
  private queues = new Map<string, Queue>();
  constructor(private limit: (scope: string) => WorkLimit|undefined = limits,private report:Reporter=()=>{}) {}
  reportFailure(code:string,error:unknown,context:Omit<FailureDetails,'reason'>={}){reportFailure(this.report,code,error,context);}
  observe(code:string,details:FailureDetails){this.report(code,details);}
  activity(now=Date.now()){
    let oldestMs=0;for(const job of this.active.values())oldestMs=Math.max(oldestMs,now-job.at);
    return {sharedJobs:this.active.size,oldestMs,rpcRunning:[...this.queues.values()].reduce((n,q)=>n+q.running,0),
      rpcQueued:[...this.queues.values()].reduce((n,q)=>n+q.jobs.length,0)};
  }
  run<T>(key: string, run: () => Promise<T>): Promise<T> {
    const previous = this.active.get(key);
    if (previous) return previous.promise as Promise<T>;
    const value = Promise.resolve().then(run).finally(() => this.active.delete(key));
    this.active.set(key, {promise:value,at:Date.now()});
    return value;
  }
  rateLimited(scope: string, retryAfter?: string) {
    const now=Date.now(),old=this.rateLimits.get(scope);
    // Concurrent failures belong to one recovery attempt, not 40 backoff steps.
    const failures=old?old.failures+(now>=old.until?1:0):1;
    const seconds=retryAfter?.trim()&&/^\d+(?:\.\d+)?$/.test(retryAfter.trim())?Number(retryAfter):NaN;
    const date=retryAfter&&/^[A-Za-z]{3}, /.test(retryAfter)?Date.parse(retryAfter):NaN;
    const backoffMs=Math.min(30000,5000*2**Math.min(failures-1,3));
    const headerMs=Number.isFinite(seconds)?Math.max(1000,seconds*1000):
      Number.isFinite(date)?Math.max(1000,date-now):undefined;
    const delayMs=scope==='geckoterminal'&&failures>1
      ? Math.max(headerMs??0,backoffMs) : headerMs??backoffMs;
    const until=now+delayMs;
    this.rateLimits.set(scope,{failures,until:Math.max(old?.until??0,until),generation:++this.failureGeneration});
    this.cooldown.set(scope, Math.max(this.cooldown.get(scope) ?? 0, until));
    this.pump(scope);
    return this.cooldown.get(scope)!-now;
  }
  quota<T>(scope: string, deadline: number, run: (signal: AbortSignal) => Promise<T>,
    priority = new WorkPriority(), options: WorkOptions = {}): Promise<T> {
    if (options.signal?.aborted) return Promise.reject(options.signal.reason);
    if ((this.cooldown.get(scope) ?? 0) > Date.now()) return Promise.reject(Error('SOURCE_COOLDOWN'));
    if (Date.now() >= deadline) return Promise.reject(Error('SOURCE_TIMEOUT'));
    const limit=this.limit(scope);
    if(!limit)return this.direct(scope,deadline,run,options);
    let queue = this.queues.get(scope);
    if (!queue) { queue = { running: 0, background: 0, jobs: [] }; this.queues.set(scope, queue); }
    if (queue.jobs.length >= limit.queued) return Promise.reject(Error('SOURCE_QUEUE_FULL'));
    const q = queue;
    return new Promise<T>((resolve, reject) => {
      const controller = new AbortController();
      let started = false;
      const cleanup = () => { clearTimeout(timer); unsubscribe(); options.signal?.removeEventListener('abort',cancel); };
      const job: Job = {
        deadline, priority,
        reject: error => { cleanup(); reject(error); },
        start: () => {
          started = true; unsubscribe();
          const background = !priority.urgent;
          q.running++; if (background) q.background++;
          // Capacity is retained until the underlying call actually stops.
          void Promise.resolve().then(() => run(controller.signal)).then(resolve, error => {
            if (options.handleFailure) { options.handleFailure(error);reject(error);return; }
            let e = error as { status?: number; retryAfter?: string; headers?: Headers; cause?: unknown };
            for (let i = 0; i < 8 && e?.status === undefined && e?.cause; i++) e = e.cause as typeof e;
            if (e?.status === 429) this.rateLimited(scope, e.retryAfter ?? e.headers?.get('retry-after') ?? undefined);
            else if (!controller.signal.aborted) this.cooldown.set(scope, Math.max(this.cooldown.get(scope) ?? 0, Date.now() + 3000));
            reject(error);
          }).finally(() => {
            cleanup(); q.running--; if (background) q.background--;
            this.pump(scope);
          });
        },
      };
      const cancel = () => {
        controller.abort(options.signal?.reason);
        if (!started) q.jobs = q.jobs.filter(item => item !== job);
        job.reject(options.signal?.reason ?? Error('SOURCE_CANCELLED'));
        this.pump(scope);
      };
      const unsubscribe = priority.subscribe(() => this.pump(scope));
      const timer = setTimeout(() => {
        controller.abort();
        if (!started) q.jobs = q.jobs.filter(item => item !== job);
        job.reject(Error('SOURCE_TIMEOUT'));
        this.pump(scope);
      }, deadline - Date.now());
      options.signal?.addEventListener('abort',cancel,{once:true});
      q.jobs.push(job);
      this.pump(scope);
    });
  }
  private failed(scope:string,error:unknown,diagnostic:Omit<FailureDetails,'reason'>={}) {
    let e=error as {status?:number;upstreamStatus?:number;upstreamRetryAfter?:string;retryAfter?:string;headers?:Headers;cause?:unknown;message?:string};
    for(let i=0;i<8&&e?.status===undefined&&e?.cause;i++)e=e.cause as typeof e;
    const failure=failureDetails(error),{status,providerCode,reason}=failure.details;
    let cooldownMs:number|undefined;
    if(reason==='RATE_LIMITED')cooldownMs=this.rateLimited(scope,e.upstreamStatus===undefined?e.retryAfter??e.headers?.get('retry-after')??undefined:e.upstreamRetryAfter);
    // Token-specific lack of data must not cool down unrelated tokens.
    else if(!['DATA_PENDING_SYNC','TOKEN_DATA_UNAVAILABLE'].includes(reason)){
      this.cooldown.set(scope,Math.max(this.cooldown.get(scope)??0,Date.now()+3000));cooldownMs=this.cooldown.get(scope)!-Date.now();
    }
    this.reportFailure(providerCode!==undefined?`UPSTREAM_API_ERROR:${scope}:${providerCode}`:status!==undefined?`UPSTREAM_HTTP_ERROR:${scope}:${status}`:
      failure.timeout?`UPSTREAM_REQUEST_TIMEOUT:${scope}`:`UPSTREAM_REQUEST_FAILED:${scope}`,error,{source:scope,...diagnostic,...(cooldownMs===undefined?{}:{cooldownMs})});
  }
  /** Source requests start immediately. Only a previous failure can hold new work off. */
  private direct<T>(scope:string,deadline:number,run:(signal:AbortSignal)=>Promise<T>,options:WorkOptions={}):Promise<T>{
    return new Promise<T>((resolve,reject)=>{
      const controller=new AbortController();let finished=false;
      const started=Date.now(),generation=this.rateLimits.get(scope)?.generation??0;
      const details=()=>({source:scope,...options.diagnostic,elapsedMs:Date.now()-started});
      if(options.diagnostic)this.observe('UPSTREAM_REQUEST_STARTED',{reason:'STARTED',...details()});
      const failed=options.handleFailure??((error:unknown)=>this.failed(scope,error,options.diagnostic?details():{}));
      const cancel=()=>{if(!finished){finished=true;controller.abort(options.signal?.reason);reject(options.signal?.reason);}};
      options.signal?.addEventListener('abort',cancel,{once:true});
      const timer=setTimeout(()=>{
        if(finished)return;finished=true;
        const error=Error('SOURCE_TIMEOUT');failed(error);controller.abort();reject(error);
      },Math.max(1,deadline-Date.now()));
      void Promise.resolve().then(()=>run(controller.signal)).then(value=>{
        if(!finished){finished=true;
          // A late success from before a 429 must not reset the next backoff.
          if((this.rateLimits.get(scope)?.generation??0)===generation)this.rateLimits.delete(scope);
          if(options.diagnostic)this.observe('UPSTREAM_REQUEST_SUCCEEDED',{reason:'SUCCESS',...details()});
          resolve(value);}
      },error=>{
        if(!finished){finished=true;failed(error);reject(error);}
      }).finally(()=>{clearTimeout(timer);options.signal?.removeEventListener('abort',cancel);});
    });
  }
  private pump(scope: string) {
    const q = this.queues.get(scope);
    if (!q) return;
    const now = Date.now();
    q.jobs = q.jobs.filter(job => {
      const error = (this.cooldown.get(scope) ?? 0) > now ? 'SOURCE_COOLDOWN'
        : job.deadline <= now ? 'SOURCE_TIMEOUT' : undefined;
      if (error) job.reject(Error(error));
      return !error;
    });
    const limit = this.limit(scope)!;
    while (q.running < limit.concurrent && q.jobs.length) {
      let urgent = q.jobs.findIndex(job => job.priority.urgent);
      if (urgent < 0 && q.background >= limit.background) break;
      // Keep supplements making progress under a continuous first-result load.
      if(limit.background<limit.concurrent&&q.running>0&&!q.background){
        const background=q.jobs.findIndex(job=>!job.priority.urgent);
        if(background>=0)urgent=background;
      }
      q.jobs.splice(urgent < 0 ? 0 : urgent, 1)[0].start();
    }
    if (!q.running && !q.jobs.length) this.queues.delete(scope);
  }
}

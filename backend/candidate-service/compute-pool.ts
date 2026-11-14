import { Worker } from 'node:worker_threads';
import type { CandidateGroup } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { CandidateComputer,ComputeTask,ScopeTask,ScopeResult,WorkerTask,WorkerResult } from './compute';
import type {HeapSample} from './heap-monitor';
import type {Reporter} from './diagnostics';
import type {PreparationTask,PreparationResult} from './preparation';
import {rememberGroupKeys} from './prepared-groups';
import {CANDIDATE_CACHE_MS} from '../../src/ecosystems/evm/config/timing';

interface Subscriber {resolve(value:WorkerResult):void;reject(error:Error):void;detach():void}
interface Job {
  id:number;key:string;at:number;task:WorkerTask;flag:Int32Array;subscribers:Set<Subscriber>;
  timer:ReturnType<typeof setTimeout>;startedAt?:number;cancelledAt?:number;settled?:boolean;
}
type Termination='CANCELLED'|'TIMEOUT'|'SHUTDOWN';
interface Lane {failures:number;slot?:Slot;preparation?:boolean}
interface Slot {
  worker:Worker;threadId:number;job?:Job;failed:boolean;errorCode?:string;errorName?:string;termination?:Termination;
  cancelTimer?:ReturnType<typeof setTimeout>;memory?:HeapSample;
}
/** One process-wide CPU pool; workers receive no credentials, sockets or stores. */
export class ComputePool implements CandidateComputer {
  private jobs=new Map<string,Job>();
  private queued:Job[]=[];
  private slots:Slot[]=[];
  private serial=0;
  private closed=false;
  private lanes:Lane[]=[];
  private closing?:Promise<void>;
  private directories=new Map<string,{at:number;value:PreparationResult}>();
  constructor(private size=2,private entry=new URL('./compute-worker.mjs',import.meta.url),private maxQueued=256,
    private fatal:()=>void=()=>{},private report:Reporter=()=>{},preparationLane=false){
    for(let i=0;i<size;i++){const lane:Lane={failures:0};this.lanes.push(lane);this.spawn(lane);}
    if(preparationLane){const lane:Lane={failures:0,preparation:true};this.lanes.push(lane);this.spawn(lane);}
  }
  activity(){
    let oldestMs=0;for(const job of this.jobs.values())oldestMs=Math.max(oldestMs,Date.now()-job.at);
    return {workers:this.slots.length,running:this.slots.filter(slot=>!!slot.job).length,queued:this.queued.length,oldestMs,
      memory:this.slots.flatMap(slot=>slot.memory?[{threadId:slot.worker.threadId,sample:slot.memory}]:[])};
  }
  compute(key:string,task:ComputeTask,signal:AbortSignal):Promise<CandidateGroup[]>{
    return this.submit(`groups:${key}`,{kind:'groups',value:task},signal) as Promise<CandidateGroup[]>;
  }
  scope(key:string,task:ScopeTask,signal:AbortSignal):Promise<ScopeResult>{
    return this.submit(`scope:${key}`,{kind:'scope',value:task},signal) as Promise<ScopeResult>;
  }
  prepare(key:string,task:PreparationTask,signal:AbortSignal):Promise<PreparationResult>{
    if(this.closed)return Promise.reject(Error('COMPUTE_POOL_CLOSED'));
    if(task.kind==='directory'){
      if(signal.aborted)return Promise.reject(Error('COMPUTE_CANCELLED'));
      const now=Date.now(),saved=this.directories.get(key);
      if(saved&&now>=saved.at&&now-saved.at<CANDIDATE_CACHE_MS)return Promise.resolve(saved.value);
      for(const [id,row] of this.directories)if(now-row.at>=CANDIDATE_CACHE_MS)this.directories.delete(id);
    }
    const pending=this.submit(`prepare:${task.kind}:${key}`,{kind:'prepare',value:task},signal) as Promise<PreparationResult>;
    return task.kind!=='directory'?pending:pending.then(value=>{
      this.directories.set(key,{at:Date.now(),value});while(this.directories.size>128)this.directories.delete(this.directories.keys().next().value!);
      return value;
    });
  }
  private submit(key:string,task:WorkerTask,signal:AbortSignal):Promise<WorkerResult>{
    if(this.closed)return Promise.reject(Error('COMPUTE_POOL_CLOSED'));
    if(signal.aborted)return Promise.reject(Error('COMPUTE_CANCELLED'));
    let job=this.jobs.get(key);
    if(!job){
      if(this.queued.length>=this.maxQueued)return Promise.reject(Error('COMPUTE_QUEUE_FULL'));
      job={id:++this.serial,key,at:Date.now(),task,flag:new Int32Array(new SharedArrayBuffer(4)),subscribers:new Set(),
        timer:undefined as never};
      const created=job;
      job.timer=setTimeout(()=>this.finish(created,Error('COMPUTE_TIMEOUT')),5000);
      this.jobs.set(key,job);this.queued.push(job);
    }
    const shared=job;
    return new Promise((resolve,reject)=>{
      const cancel=()=>{
        subscriber.detach();shared.subscribers.delete(subscriber);reject(Error('COMPUTE_CANCELLED'));
        if(!shared.subscribers.size)this.finish(shared,Error('COMPUTE_CANCELLED'));
      };
      const subscriber:Subscriber={resolve,reject,detach:()=>signal.removeEventListener('abort',cancel)};
      shared.subscribers.add(subscriber);signal.addEventListener('abort',cancel,{once:true});this.pump();
    });
  }
  private finish(job:Job,error?:Error,result?:WorkerResult){
    if(job.settled)return;
    job.settled=true;
    clearTimeout(job.timer);
    if(this.jobs.get(job.key)===job)this.jobs.delete(job.key);
    if(error){
      Atomics.store(job.flag,0,1);
      // Cooperative cancellation normally returns immediately. A stuck worker
      // must not retain a CPU slot forever after its request budget expires.
      const slot=this.slots.find(item=>item.job===job&&!item.failed);
      if(error.message==='COMPUTE_TIMEOUT'||error.message==='COMPUTE_CANCELLED')job.cancelledAt=Date.now();
      if(slot&&!this.closed&&!slot.cancelTimer)slot.cancelTimer=setTimeout(()=>{
        if(slot.job!==job||slot.failed||slot.termination)return;
        slot.termination=error.message==='COMPUTE_TIMEOUT'?'TIMEOUT':'CANCELLED';
        void slot.worker.terminate();
      },1000);
    }
    this.queued=this.queued.filter(item=>item!==job);
    for(const subscriber of job.subscribers){
      subscriber.detach();
      if(error)subscriber.reject(error);else subscriber.resolve(result!);
    }
    job.subscribers.clear();
  }
  private spawn(lane:Lane){
    const worker=new Worker(this.entry,{env:{},execArgv:[],resourceLimits:lane.preparation?
      {maxOldGenerationSizeMb:128,maxYoungGenerationSizeMb:16}:{maxOldGenerationSizeMb:256}});
    const slot:Slot={worker,threadId:worker.threadId,failed:false};
    lane.slot=slot;
    this.slots.push(slot);
    slot.worker.on('message',(message:{id:number;result?:WorkerResult;error?:string;identities?:string[]}|{type:'memory';sample:HeapSample})=>{
      if('type' in message){
        if(!slot.memory)this.report('COMPUTE_WORKER_READY',{reason:'READY',threadId:slot.threadId,
          workerSlot:this.lanes.indexOf(lane)+1,consecutiveFailures:lane.failures});
        slot.memory=message.sample;return;
      }
      // terminate() may race with a final result. Never reuse a dying worker.
      if(slot.failed||slot.termination)return;
      const job=slot.job;if(!job||message.id!==job.id)return;
      clearTimeout(slot.cancelTimer);slot.cancelTimer=undefined;
      slot.job=undefined;
      if(message.identities){
        const groups=job.task.kind==='groups'?message.result as CandidateGroup[]:
          (message.result as {groups:CandidateGroup[]}).groups;
        rememberGroupKeys(groups,message.identities);
      }
      this.finish(job,message.error?Error(message.error):undefined,message.result);
      if(!message.error){
        lane.failures=0;
        // A healthy completion permits one new recovery cycle for an isolated
        // lane. No timer, additional request queue or job retry is introduced.
        for(const other of this.lanes)if(!other.slot&&!this.closed){other.failures=0;this.spawn(other);}
      }
      this.pump();
    });
    slot.worker.on('error',(error:Error&{code?:string})=>{
      slot.failed=true;
      slot.errorCode=['ERR_WORKER_OUT_OF_MEMORY','ERR_MODULE_NOT_FOUND','MODULE_NOT_FOUND','ERR_WORKER_UNSUPPORTED_OPERATION'].includes(error.code??'')
        ?error.code:'WORKER_ERROR';
      slot.errorName=['Error','TypeError','RangeError','ReferenceError','SyntaxError','URIError','EvalError'].includes(error.name)?error.name:'Error';
      // The error event is followed by exit. Settle the task now, but replace
      // and count this worker exactly once, when its exit code is available.
      if(slot.job)this.finish(slot.job,Error('COMPUTE_WORKER_FAILED'));
    });
    slot.worker.on('exit',(exitCode)=>{
      slot.failed=true;
      clearTimeout(slot.cancelTimer);
      if(slot.job)this.finish(slot.job,Error('COMPUTE_WORKER_FAILED'));
      this.slots=this.slots.filter(item=>item!==slot);
      lane.slot=undefined;
      if(!slot.termination)lane.failures++;
      const replace=!this.closed&&(!!slot.termination||lane.failures<=3);
      const now=Date.now(),job=slot.job;
      this.report('COMPUTE_WORKER_EXIT',{
        reason:slot.errorCode==='ERR_WORKER_OUT_OF_MEMORY'?'OUT_OF_MEMORY':slot.termination??
          (!slot.memory?'BOOT_FAILED':slot.errorCode?'UNCAUGHT_EXCEPTION':'UNEXPECTED_EXIT'),
        errorCode:slot.errorCode,errorName:slot.errorName,exitCode,threadId:slot.threadId,workerSlot:this.lanes.indexOf(lane)+1,
        consecutiveFailures:lane.failures,recovery:this.closed?'NONE':replace?'REPLACE_WORKER':this.slots.length?'ISOLATE_SLOT':'CLOSE_POOL',
        workers:this.slots.length,running:this.slots.filter(s=>!!s.job).length,queued:this.queued.length,
        ...(job?{taskId:job.id,stage:job.task.kind,chainId:job.task.value.input.chainId,elapsedMs:now-job.at,
          dispatchWaitMs:(job.startedAt??now)-job.at,runMs:job.startedAt===undefined?0:now-job.startedAt,
          cancelWaitMs:job.cancelledAt===undefined?undefined:now-job.cancelledAt,
          pools:job.task.kind==='scope'?job.task.value.known.length:job.task.kind==='groups'?job.task.value.candidates.pools.length:
            'known' in job.task.value?job.task.value.known.length:undefined}:{}),
        ...(slot.memory?{heapUsedBytes:slot.memory.heapUsedBytes,heapLimitBytes:slot.memory.heapLimitBytes,memorySampleAgeMs:now-slot.memory.at}:{}),
      });
      if(!this.closed){
        if(replace){this.spawn(lane);this.pump();}
        else if(!this.slots.length)void this.close().finally(()=>this.fatal());
      }
    });
  }
  private pump(){
    if(this.closed)return;
    // One existing bounded task queue. The additional lane reserves preparation
    // capacity; ordinary lanes can help it when there is no route work.
    const prep=(job:Job)=>job.task.kind==='prepare';
    for(const slot of [...this.slots].sort((a,b)=>Number(!!this.lanes.find(l=>l.slot===b)?.preparation)-Number(!!this.lanes.find(l=>l.slot===a)?.preparation))){
      if(slot.job||slot.failed||slot.termination)continue;
      const preparation=!!this.lanes.find(l=>l.slot===slot)?.preparation;
      let index=this.queued.findIndex(job=>prep(job)===preparation);
      if(index<0&&(!preparation||!this.lanes.some(l=>!l.preparation&&l.slot&&!l.slot.failed)))index=0;
      if(index<0)continue;
      const job=this.queued.splice(index,1)[0];if(!job)continue;
      slot.job=job;job.startedAt=Date.now();
      try{slot.worker.postMessage({id:job.id,task:job.task,cancel:job.flag.buffer});}
      catch{slot.job=undefined;this.finish(job,Error('COMPUTE_INPUT_INVALID'));queueMicrotask(()=>this.pump());}
    }
  }
  close():Promise<void>{
    if(this.closing)return this.closing;
    this.closed=true;
    this.directories.clear();
    for(const job of [...this.jobs.values()])this.finish(job,Error('COMPUTE_POOL_CLOSED'));
    this.closing=Promise.all(this.slots.map(slot=>{
      clearTimeout(slot.cancelTimer);slot.termination??='SHUTDOWN';return slot.worker.terminate();
    })).then(()=>{this.slots=[];});
    return this.closing;
  }
}

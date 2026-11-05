import { Worker } from 'node:worker_threads';
import type { CandidateGroup } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { CandidateComputer,ComputeTask,ScopeTask,ScopeResult,WorkerTask,WorkerResult } from './compute';
import type {HeapSample} from './heap-monitor';

interface Subscriber {resolve(value:WorkerResult):void;reject(error:Error):void;detach():void}
interface Job {
  id:number;key:string;at:number;task:WorkerTask;flag:Int32Array;subscribers:Set<Subscriber>;
  timer:ReturnType<typeof setTimeout>;started:boolean;
}
interface Slot {worker:Worker;job?:Job;failed:boolean;cancelTimer?:ReturnType<typeof setTimeout>;memory?:HeapSample}
/** One process-wide CPU pool; workers receive no credentials, sockets or stores. */
export class ComputePool implements CandidateComputer {
  private jobs=new Map<string,Job>();
  private queued:Job[]=[];
  private slots:Slot[]=[];
  private serial=0;
  private closed=false;
  private failures=0;
  constructor(private size=2,private entry=new URL('./compute-worker.mjs',import.meta.url),private maxQueued=256,
    private fatal:()=>void=()=>{}){
    for(let i=0;i<size;i++)this.spawn();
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
  private submit(key:string,task:WorkerTask,signal:AbortSignal):Promise<WorkerResult>{
    if(this.closed)return Promise.reject(Error('COMPUTE_POOL_CLOSED'));
    if(signal.aborted)return Promise.reject(Error('COMPUTE_CANCELLED'));
    let job=this.jobs.get(key);
    if(!job){
      if(this.queued.length>=this.maxQueued)return Promise.reject(Error('COMPUTE_QUEUE_FULL'));
      job={id:++this.serial,key,at:Date.now(),task,flag:new Int32Array(new SharedArrayBuffer(4)),subscribers:new Set(),
        timer:undefined as never,started:false};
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
    clearTimeout(job.timer);
    if(this.jobs.get(job.key)===job)this.jobs.delete(job.key);
    if(error){
      Atomics.store(job.flag,0,1);
      // Cooperative cancellation normally returns immediately. A stuck worker
      // must not retain a CPU slot forever after its request budget expires.
      const slot=this.slots.find(item=>item.job===job&&!item.failed);
      if(slot&&!slot.cancelTimer)slot.cancelTimer=setTimeout(()=>{void slot.worker.terminate();},1000);
    }
    this.queued=this.queued.filter(item=>item!==job);
    for(const subscriber of job.subscribers){
      subscriber.detach();
      if(error)subscriber.reject(error);else subscriber.resolve(result!);
    }
    job.subscribers.clear();
  }
  private spawn(){
    const slot:Slot={worker:new Worker(this.entry,{env:{},execArgv:[],resourceLimits:{maxOldGenerationSizeMb:256}}),failed:false};
    this.slots.push(slot);
    slot.worker.on('message',(message:{id:number;result?:WorkerResult;error?:string}|{type:'memory';sample:HeapSample})=>{
      if('type' in message){slot.memory=message.sample;return;}
      const job=slot.job;if(!job||message.id!==job.id)return;
      clearTimeout(slot.cancelTimer);slot.cancelTimer=undefined;
      this.finish(job,message.error?Error(message.error):undefined,message.result);
      clearTimeout(slot.cancelTimer);slot.cancelTimer=undefined;
      slot.job=undefined;this.pump();
    });
    const failed=()=>{
      if(slot.failed)return;slot.failed=true;
      clearTimeout(slot.cancelTimer);
      if(slot.job)this.finish(slot.job,Error('COMPUTE_WORKER_FAILED'));
      this.slots=this.slots.filter(item=>item!==slot);
      if(!this.closed){
        if(++this.failures<=3){this.spawn();this.pump();}
        else void this.close().finally(()=>this.fatal());
      }
    };
    slot.worker.on('error',failed);slot.worker.on('exit',failed);
  }
  private pump(){
    if(this.closed)return;
    for(const slot of this.slots){
      if(slot.job||slot.failed)continue;
      const job=this.queued.shift();if(!job)break;
      slot.job=job;job.started=true;
      try{slot.worker.postMessage({id:job.id,task:job.task,cancel:job.flag.buffer});}
      catch{this.finish(job,Error('COMPUTE_INPUT_INVALID'));slot.job=undefined;queueMicrotask(()=>this.pump());}
    }
  }
  async close(){
    this.closed=true;
    for(const job of [...this.jobs.values()])this.finish(job,Error('COMPUTE_POOL_CLOSED'));
    for(const slot of this.slots)clearTimeout(slot.cancelTimer);
    await Promise.all(this.slots.map(slot=>slot.worker.terminate()));
    this.slots=[];
  }
}

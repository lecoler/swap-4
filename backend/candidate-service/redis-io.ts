import type { createClient } from 'redis';
import { setImmediate as yieldToIO } from 'node:timers/promises';
import { StorageOperations, STORAGE_TIMEOUT_MS } from './storage-io';
import { failureDetails, type Reporter } from './diagnostics';

export type RedisClient=ReturnType<typeof createClient>;
type Operation='adjacency'|'state'|'state-fill'|'index-fill'|'index-invalidate'|'candidates'|'candidates-write'|'history'|'history-write'|'rpc-health'|'rpc-health-write';
/** A timeout owns only this transport. Offline calls fail immediately, never queue. */
export class RedisChannel {
  private reconnecting?:Promise<void>;
  private closed=false;
  private generation=0;
  private pending=0;
  private metrics=new Map<Operation,{calls:number;failures:number;maxMs:number;dispatchWaitMaxMs:number;maxKeys:number}>();
  constructor(private lane:'bulk-read'|'bulk-write'|'history',private client:RedisClient,private operations:StorageOperations,private report:Reporter){}
  activity(){return {pending:this.pending,reconnecting:Number(!!this.reconnecting),ready:Number(this.client.isReady),operations:Object.fromEntries(this.metrics)};}
  async run<T>(stage:Operation,keys:number,operation:()=>Promise<T>):Promise<T>{
    const start=performance.now(),generation=this.generation;
    let dispatched:number|undefined;
    const metrics=this.metrics.get(stage)??{calls:0,failures:0,maxMs:0,dispatchWaitMaxMs:0,maxKeys:0};
    this.metrics.set(stage,metrics);metrics.calls++;metrics.maxKeys=Math.max(metrics.maxKeys,keys);this.pending++;
    const details=()=>({lane:this.lane,stage,keys,pending:this.pending,elapsedMs:Math.round(performance.now()-start),
      dispatchWaitMs:dispatched===undefined?undefined:Math.round(dispatched-start)});
    try{
      if(this.closed)throw Error('REDIS_CLOSED');
      if(!this.client.isReady)throw Error('REDIS_RECONNECTING');
      return await this.operations.run('redis',()=>{dispatched=performance.now();return operation();},()=>{
        if(this.closed||this.reconnecting||generation!==this.generation)return;
        this.report('REDIS_OPERATION_TIMEOUT',{reason:'TIMEOUT',...details(),deadlineOverrunMs:Math.max(0,Math.round(performance.now()-start-STORAGE_TIMEOUT_MS))});
        this.generation++;
        this.client.destroy();
        const reconnectAt=performance.now();
        this.reconnecting=this.client.connect().then(()=>{
          if(!this.closed)this.report('REDIS_RECONNECTED',{reason:'READY',lane:this.lane,elapsedMs:Math.round(performance.now()-reconnectAt)});
        },()=>{if(!this.closed)this.report('REDIS_RECONNECT_FAILED',{reason:'NETWORK_ERROR',lane:this.lane});})
          .finally(()=>{this.reconnecting=undefined;});
      });
    }catch(error){
      metrics.failures++;
      // Preserve the initiating timeout; classify siblings flushed by destroy separately.
      const reason=failureDetails(error).timeout?'TIMEOUT':this.closed?'REDIS_CLOSED':generation!==this.generation?'REDIS_CONNECTION_RESET':
        !this.client.isReady?'REDIS_RECONNECTING':failureDetails(error).details.reason;
      this.report('REDIS_OPERATION_FAILED',{...details(),reason});
      if(reason.startsWith('REDIS_'))throw Error(reason);
      throw error;
    }finally{
      this.pending--;metrics.maxMs=Math.max(metrics.maxMs,Math.round(performance.now()-start));
      if(dispatched!==undefined)metrics.dispatchWaitMaxMs=Math.max(metrics.dispatchWaitMaxMs,Math.round(dispatched-start));
    }
  }
  close(){this.closed=true;if(this.client.isOpen)this.client.destroy();}
}

/** Share only currently running reads. New keys start immediately in the caller's batch. */
export class SharedReads<T> {
  private pending=new Map<string,Promise<T>>();
  private joined=0;
  activity(){return {pending:this.pending.size,joined:this.joined};}
  read(keys:readonly string[],load:(missing:string[])=>Promise<T[]|{rows:T[];settled:Promise<unknown>}>):Promise<T[]>{
    const missing:string[]=[],resolve:((value:T)=>void)[]=[],reject:((error:unknown)=>void)[]=[];
    const values=keys.map(key=>{
      const previous=this.pending.get(key);if(previous){this.joined++;return previous;}
      const promise=new Promise<T>((yes,no)=>{resolve.push(yes);reject.push(no);});
      missing.push(key);this.pending.set(key,promise);return promise;
    });
    if(missing.length)void Promise.resolve().then(()=>load(missing)).then(batch=>{
      const rows=Array.isArray(batch)?batch:batch.rows;
      const clear=()=>{missing.forEach(key=>this.pending.delete(key));};
      // Deliver SQL data now, but share that same result until its bounded fill
      // finishes. A slow/failed fill must neither block callers nor duplicate SQL.
      if(Array.isArray(batch))clear();else void batch.settled.then(clear,clear);
      missing.forEach((_,i)=>resolve[i](rows[i]));
    },error=>{missing.forEach((key,i)=>{this.pending.delete(key);reject[i](error);});});
    return Promise.all(values);
  }
}

/** Chunk synchronous decode/merge work, not requests. Every item is still processed. */
export class StorageProcessing {
  private metrics=new Map<string,{calls:number;items:number;cpuMs:number;maxSliceMs:number;maxItemMs:number;elapsedMaxMs:number;yields:number}>();
  activity(){return Object.fromEntries(this.metrics);}
  async map<T,R>(stage:'adjacency-decode'|'adjacency-merge'|'state-decode'|'state-encode'|'index-encode'|'index-group'|'candidates-encode'|'candidates-decode',rows:readonly T[],fn:(row:T,index:number)=>R):Promise<R[]>{
    const m=this.metrics.get(stage)??{calls:0,items:0,cpuMs:0,maxSliceMs:0,maxItemMs:0,elapsedMaxMs:0,yields:0};this.metrics.set(stage,m);m.calls++;m.items+=rows.length;
    const output:R[]=[];const began=performance.now();let start=began;
    try{
      for(let i=0;i<rows.length;i++){
        const itemStart=performance.now();output.push(fn(rows[i],i));
        m.maxItemMs=Math.max(m.maxItemMs,performance.now()-itemStart);
        // Even a handful of token indices can contain thousands of pools. Do
        // not wait for 128 rows before giving sockets/timers a chance to run.
        if(i+1<rows.length&&performance.now()-start>=4){
          const duration=performance.now()-start;m.cpuMs+=duration;m.maxSliceMs=Math.max(m.maxSliceMs,duration);m.yields++;
          await yieldToIO();start=performance.now();
        }
      }
      return output;
    }finally{const duration=performance.now()-start;m.cpuMs+=duration;m.maxSliceMs=Math.max(m.maxSliceMs,duration);m.elapsedMaxMs=Math.max(m.elapsedMaxMs,performance.now()-began);}
  }
}

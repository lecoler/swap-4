import type { Server,RequestListener } from 'node:http';
import {startHeapMonitor,type HeapSample} from './heap-monitor';
import {monitorEventLoopDelay,performance} from 'node:perf_hooks';

interface ComputeActivity {workers:number;running:number;queued:number;oldestMs?:number;memory?:{threadId:number;sample:HeapSample}[]}
export interface MemorySample {
  code:'RUNTIME_MEMORY';reason:'STARTUP'|'INTERVAL'|'SHUTDOWN';pid:number;
  rssBytes:number;heapUsedBytes:number;heapTotalBytes:number;heapLimitBytes:number;
  externalBytes:number;arrayBufferBytes:number;activeQuotes:number;
  computeWorkers:number;computeRunning:number;computeQueued:number;
  majorGcCount:number;majorGcDurationMs:number;lastMajorGcSampleAt:number|null;
  lastMajorGcHeapUsedBytes:number|null;
  computeOldestMs:number;workerMemory:{threadId:number;sample:HeapSample}[];resources:object;
  eventLoopDelayP95Ms:number;eventLoopDelayMaxMs:number;eventLoopUtilization:number;
}
/** Numeric telemetry only. Never retain request bodies, pool objects or GC entries. */
export function startMemoryMonitor(server:Server,activity:()=>ComputeActivity,
  report:(sample:MemorySample)=>void=sample=>console.error(JSON.stringify(sample)),resources:()=>object=()=>({})){
  let activeQuotes=0;const heap=startHeapMonitor();
  const loop=monitorEventLoopDelay({resolution:20});loop.enable();let previous=performance.eventLoopUtilization();
  const request:RequestListener=(req,res)=>{
    if(req.method!=='POST'||req.url?.split('?')[0]!=='/v3/quote')return;
    activeQuotes++;
    const finished=()=>{
      res.off('finish',finished);res.off('close',finished);activeQuotes--;
    };
    res.once('finish',finished);res.once('close',finished);
  };
  server.on('request',request);
  const snapshot=(reason:MemorySample['reason']='INTERVAL',reset=false):MemorySample=>{
    const h=heap.snapshot(reset),c=activity();
    const utilization=performance.eventLoopUtilization(previous);
    const eventLoopDelayP95Ms=Math.round(loop.percentile(95)/1e6),eventLoopDelayMaxMs=Math.round(loop.max/1e6);
    if(reset){previous=performance.eventLoopUtilization();loop.reset();}
    return {code:'RUNTIME_MEMORY',reason,pid:process.pid,rssBytes:process.memoryUsage.rss(),...h,activeQuotes,
      eventLoopDelayP95Ms,eventLoopDelayMaxMs,eventLoopUtilization:Math.round(utilization.utilization*1000)/1000,
      computeWorkers:c.workers,computeRunning:c.running,computeQueued:c.queued,
      computeOldestMs:c.oldestMs??0,workerMemory:c.memory??[],resources:resources()};
  };
  const emit=(reason:MemorySample['reason'])=>{
    report(snapshot(reason,true));
  };
  emit('STARTUP');
  const timer=setInterval(()=>emit('INTERVAL'),60_000);timer.unref();
  return {snapshot,close(){
    clearInterval(timer);heap.close();loop.disable();server.off('request',request);emit('SHUTDOWN');
  }};
}

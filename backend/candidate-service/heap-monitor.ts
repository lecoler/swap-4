import {constants,PerformanceObserver,type PerformanceEntry} from 'node:perf_hooks';
import {getHeapStatistics} from 'node:v8';

export interface HeapSample {
  at:number;heapUsedBytes:number;heapTotalBytes:number;heapLimitBytes:number;externalBytes:number;arrayBufferBytes:number;
  majorGcCount:number;majorGcDurationMs:number;lastMajorGcSampleAt:number|null;lastMajorGcHeapUsedBytes:number|null;
}
/** Each isolate reports its own heap; process RSS must only be counted once. */
export function startHeapMonitor(){
  let majorGcCount=0,majorGcDurationMs=0,lastMajorGcSampleAt:number|null=null,lastMajorGcHeapUsedBytes:number|null=null;
  const observer=new PerformanceObserver(list=>{
    let major=false;
    for(const entry of list.getEntries())if((entry as PerformanceEntry&{detail:{kind:number}}).detail.kind===constants.NODE_PERFORMANCE_GC_MAJOR){
      major=true;majorGcCount++;majorGcDurationMs+=entry.duration;
    }
    if(major){lastMajorGcSampleAt=Date.now();lastMajorGcHeapUsedBytes=process.memoryUsage().heapUsed;}
  });
  observer.observe({entryTypes:['gc']});
  return {snapshot(reset=false):HeapSample{
    const m=process.memoryUsage();
    const result={at:Date.now(),heapUsedBytes:m.heapUsed,heapTotalBytes:m.heapTotal,heapLimitBytes:getHeapStatistics().heap_size_limit,
      externalBytes:m.external,arrayBufferBytes:m.arrayBuffers,majorGcCount,majorGcDurationMs:Math.round(majorGcDurationMs),
      lastMajorGcSampleAt,lastMajorGcHeapUsedBytes};
    if(reset){majorGcCount=0;majorGcDurationMs=0;}return result;
  },close(){observer.disconnect();}};
}

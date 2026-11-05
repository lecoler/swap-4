import {setImmediate as yieldToIO} from 'node:timers/promises';

/** One service-owned timer, with I/O turns between independent cache owners. */
export function startCacheMaintenance(owners:()=>Iterable<{prune(now:number):void}>,intervalMs=1000){
  let stopped=false,running:Promise<void>|undefined;
  const sweep=()=>{
    if(stopped||running)return running;
    running=(async()=>{
      for(const owner of owners()){
        if(stopped)break;
        owner.prune(Date.now());await yieldToIO();
      }
    })().finally(()=>{running=undefined;});
    return running;
  };
  const timer=setInterval(()=>{void sweep();},intervalMs);timer.unref();
  return {sweep,async close(){stopped=true;clearInterval(timer);await running;}};
}

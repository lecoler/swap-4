import { parentPort } from 'node:worker_threads';
import { computeGroups,type ComputeTask } from './compute';

parentPort!.on('message',({id,task,cancel}:{id:number;task:ComputeTask;cancel:SharedArrayBuffer})=>{
  const flag=new Int32Array(cancel);
  try{
    const groups=computeGroups(task,()=>{if(Atomics.load(flag,0))throw Error('COMPUTE_CANCELLED');});
    parentPort!.postMessage({id,groups});
  }catch(error){
    parentPort!.postMessage({id,error:error instanceof Error&&error.message==='COMPUTE_CANCELLED'?'COMPUTE_CANCELLED':'COMPUTE_FAILED'});
  }
});

import { parentPort } from 'node:worker_threads';
import { computeGroups,computeScope,type WorkerTask } from './compute';

parentPort!.on('message',({id,task,cancel}:{id:number;task:WorkerTask;cancel:SharedArrayBuffer})=>{
  const flag=new Int32Array(cancel);
  try{
    const check=()=>{if(Atomics.load(flag,0))throw Error('COMPUTE_CANCELLED');};
    const result=task.kind==='groups'?computeGroups(task.value,check):computeScope(task.value,check);
    parentPort!.postMessage({id,result});
  }catch(error){
    parentPort!.postMessage({id,error:error instanceof Error&&error.message==='COMPUTE_CANCELLED'?'COMPUTE_CANCELLED':'COMPUTE_FAILED'});
  }
});

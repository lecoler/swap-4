import { parentPort } from 'node:worker_threads';
import { computeGroups,computeScope,type WorkerTask } from './compute';
import {startHeapMonitor} from './heap-monitor';
import {computePreparation} from './preparation';
import {candidateGroupIdentity} from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-group-identity';
import type {CandidateQuoteGroup} from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';

const heap=startHeapMonitor();
const report=()=>parentPort!.postMessage({type:'memory',sample:heap.snapshot(true)});
report();setInterval(report,60000).unref();

parentPort!.on('message',({id,task,cancel}:{id:number;task:WorkerTask;cancel:SharedArrayBuffer})=>{
  const flag=new Int32Array(cancel);
  try{
    const check=()=>{if(Atomics.load(flag,0))throw Error('COMPUTE_CANCELLED');};
    const result=task.kind==='groups'?computeGroups(task.value,check):task.kind==='scope'?computeScope(task.value,check):computePreparation(task.value,check);
    const groups=task.kind==='groups'?result as CandidateQuoteGroup[]:
      task.kind==='prepare'&&task.value.kind==='upstream'?(result as {groups:CandidateQuoteGroup[]}).groups:undefined;
    const identities=groups?.map(group=>{check();return candidateGroupIdentity(group);});
    parentPort!.postMessage({id,result,identities});
  }catch(error){
    parentPort!.postMessage({id,error:error instanceof Error&&error.message==='COMPUTE_CANCELLED'?'COMPUTE_CANCELLED':'COMPUTE_FAILED'});
  }
});

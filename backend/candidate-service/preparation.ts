import {createHash} from 'node:crypto';
import {PoolIdentity} from './pool-identity';
import {candidateChain} from './chains';
import {recordId,poolEncoding,type PoolRecord} from './pool-record';
import {upstreamGroups} from './upstream-routes';
import {parseUniswap} from './uniswap';
import {connectionScope} from './connection-scope';
import {candidateGroupIdentity} from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-group-identity';
import {stringifyCandidates,type CandidateQuoteGroup,type CandidateStreamRequest} from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type {Pool} from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type {SourcePool} from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import type {SourceRoute,SourceResult} from './sources';
import type {CandidateComputer} from './compute';
import {forEachSlice} from './cpu-slices';
import {preparedGroupKey,rememberGroupKeys} from './prepared-groups';

type ChainInput=Pick<CandidateStreamRequest,'chainId'|'metric'>;
export type PreparationTask=
 |{kind:'identity';input:ChainInput;hints:readonly SourcePool[];known:readonly Pool[]}
 |{kind:'hash';input:ChainInput;groups:readonly CandidateQuoteGroup[]}
 |{kind:'upstream';input:CandidateStreamRequest;routes:SourceRoute[]}
 |{kind:'uniswap';input:ChainInput;body:unknown;at:number}
 |{kind:'directory';input:CandidateStreamRequest;hints:SourcePool[];known:Pool[]}
 |{kind:'records';input:ChainInput;rows:PoolRecord[]};
export interface PreparationResults {
 identity:Pool[];hash:string[];upstream:ReturnType<typeof upstreamGroups>;uniswap:SourceResult;
 directory:{value:ReturnType<typeof connectionScope>};records:PoolRecord[];
}
export type PreparationResult=PreparationResults[keyof PreparationResults];
// No sockets, credentials or state snapshots are held by an identity validator.
const validators=new Map<string,PoolIdentity>();
function validator(input:ChainInput){
 const key=`${input.chainId}:${input.metric!==false}`;let state=validators.get(key);
 if(!state){state=new PoolIdentity(candidateChain(input.chainId,input.metric!==false));validators.set(key,state);}
 if(validators.size>2)validators.delete(validators.keys().next().value!);
 return state;
}
export function computePreparation(task:PreparationTask,check:()=>void=()=>{}):PreparationResult{
 check();
 switch(task.kind){
  case 'identity':return validator(task.input).identify(task.hints,task.known,check);
  case 'hash':return task.groups.map(g=>{check();return candidateGroupIdentity(g);});
  case 'upstream':return upstreamGroups(task.input,task.routes,validator(task.input),check);
  case 'uniswap':return parseUniswap(task.body,candidateChain(task.input.chainId,task.input.metric!==false),task.at,check);
  case 'records':return task.rows.map(row=>{check();return [recordId(row.pool),row] as const;}).sort(([a],[b])=>a.localeCompare(b)).map(([,row])=>row);
  case 'directory':{
   const rows=new Map<string,Pool>();for(const pool of task.known){check();rows.set(recordId(pool),pool);}
   const known=[...rows].sort(([a],[b])=>a.localeCompare(b)).map(([,pool])=>pool),i=task.input;
   check();const value=connectionScope(i,task.hints,known,candidateChain(i.chainId,i.metric!==false),check);
   return {value};
  }
 }
}
// Key generation is incremental, retaining the existing single-flight layer.
// Only deltas/selected states are preparation inputs; directory work replaces
// the existing full scope message and does not add another full round-trip.
export async function prepareTask<K extends PreparationTask['kind']>(computer:CandidateComputer|undefined,
 task:Extract<PreparationTask,{kind:K}>,signal:AbortSignal):Promise<PreparationResults[K]>{
 if(!computer?.prepare)return computePreparation(task,()=>signal.throwIfAborted()) as PreparationResults[K];
 let prepared:PreparationTask=task;
 // Request IDs and unrelated client pool arrays must not duplicate the input
 // message or defeat single-flight sharing of identical preparation work.
 if(prepared.kind==='directory'||prepared.kind==='upstream'){
  const i=prepared.input;
  prepared={...prepared,input:{version:i.version,requestId:'',chainId:i.chainId,metric:i.metric,tokenIn:i.tokenIn,tokenOut:i.tokenOut,
   amount:i.amount,exactOutput:i.exactOutput,maxHops:i.maxHops,first:i.first,last:i.last,context:i.context,children:i.children,
   knownPools:[],tokenDecimals:{}}};
 }
 const digest=createHash('sha256');
 for(const [name,value] of Object.entries(prepared)){
  digest.update(name+':');
  if(prepared.kind==='directory'&&name==='known'){
   // One admission digest is enough. Reuse immutable identity encodings rather
   // than serializing and SHA-hashing every pool on every directory pass.
   // Sorting retains sharing across users and SQL/source arrival order.
   const fingerprints:string[]=[];
   await forEachSlice(prepared.known,batch=>{for(const row of batch)fingerprints.push(poolEncoding(row));},signal);
   await forEachSlice(fingerprints.sort(),batch=>{for(const encoded of batch)digest.update(encoded+'\n');},signal);
  }else if(prepared.kind==='identity'&&name==='known'){
   await forEachSlice(prepared.known,batch=>{for(const row of batch)digest.update(poolEncoding(row)+'\n');},signal);
  }else if(Array.isArray(value))await forEachSlice(value,batch=>{for(const row of batch)digest.update(stringifyCandidates(row)+'\n');},signal);
  else digest.update(stringifyCandidates(value));
  digest.update('\0');
 }
 return computer.prepare(digest.digest('hex'),prepared,signal) as Promise<PreparationResults[K]>;
}
export type GroupIdentity=((group:CandidateQuoteGroup)=>string)&{prepare?(groups:readonly CandidateQuoteGroup[],signal:AbortSignal):Promise<void>};
export function workerGroupIdentity(computer:CandidateComputer|undefined,input:ChainInput):GroupIdentity{
 if(!computer?.prepare)return candidateGroupIdentity;
 const identity:GroupIdentity=group=>{const key=preparedGroupKey(group);if(key===undefined)throw Error('CANDIDATE_HASH_NOT_PREPARED');return key;};
 identity.prepare=async(groups,signal)=>{
  const missing=groups.filter(g=>preparedGroupKey(g)===undefined);if(!missing.length)return;
  const keys=await prepareTask(computer,{kind:'hash',input,groups:missing},signal);rememberGroupKeys(missing,keys);
 };
 return identity;
}

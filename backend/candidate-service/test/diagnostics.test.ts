import test from 'node:test';
import assert from 'node:assert/strict';
import { failureDetails,logReport,reportFailure } from '../diagnostics';
import { encodeErrorResult,toFunctionSelector } from 'viem';
import { STANDARD_ERROR_ABI } from '../../../src/ecosystems/evm/domains/trading/contract-error-catalog';
import { CandidateService } from '../service';
import { SubgraphBackground } from '../subgraph-background';
import { candidateChain } from '../chains';
import { SharedWork } from '../work';
import { MemoryPoolStore } from '../storage';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import type { CandidateStreamRequest } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { PoolState } from '../pool-state';
const chain=candidateChain(56),a=chain.source.common[1],b=chain.source.common[2];
const input:CandidateStreamRequest={version:1,requestId:'controlled',chainId:56,tokenIn:a,tokenOut:b,amount:'1000',exactOutput:false,maxHops:4,
 context:{recipient:a,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0},first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,knownPools:[],tokenDecimals:{},children:[]};
test('diagnostics classify nested failures without leaking message, URL, headers or calldata',()=>{
 const error=Object.assign(Error('https://private/key SECRET calldata'),{cause:Object.assign(Error('out of gas'),{code:3,headers:{authorization:'SECRET'}})});
 const rows:unknown[]=[];reportFailure((code,details)=>rows.push({code,...details}),'QUOTE_SEARCH_FAILED',error,{chainId:56,requestId:'controlled'});
 assert.equal(failureDetails(error).details.reason,'EVM_OUT_OF_GAS');assert.equal(failureDetails(error).split,true);
 assert.equal(/SECRET|private|calldata|headers/.test(JSON.stringify(rows)),false);
 assert.equal(failureDetails(Object.assign(Error('METRIC_HTTP_500'),{status:500})).details.status,500);
 assert.equal(failureDetails(Object.assign(Error('SUBGRAPH_TIMEOUT'),{status:504})).timeout,true);
 assert.equal(failureDetails(Object.assign(Error('execution reverted'),{data:'0x12345678'})).split,false);
});
test('compute task failures keep their classification rather than becoming unclassified upstream errors',()=>{
 for(const reason of ['COMPUTE_WORKER_FAILED','COMPUTE_FAILED','COMPUTE_POOL_CLOSED','COMPUTE_QUEUE_FULL','COMPUTE_INPUT_INVALID']){
   const details=failureDetails(Error(reason));assert.equal(details.details.reason,reason);assert.equal(details.retry,false);
 }
 assert.equal(failureDetails(Error('COMPUTE_TIMEOUT')).details.reason,'TIMEOUT');
 assert.equal(failureDetails(Error('COMPUTE_CANCELLED')).details.reason,'CANCELLED');
});

test('client cancellation during a shared computation is not a SQL or upstream failure',async()=>{
 const controller=new AbortController(),codes:string[]=[],store=new MemoryPoolStore();let entered!:()=>void;
 const ready=new Promise<void>(r=>entered=r);
 const computer={compute:async()=>[],scope:async(_k:unknown,_t:unknown,signal:AbortSignal)=>{
   entered();await new Promise<void>((_ok,no)=>signal.addEventListener('abort',()=>no(Error('COMPUTE_CANCELLED')),{once:true}));return {hints:[],known:[]};}};
 const state={identify:()=>[],seed:()=>{},read:async()=>[]} as unknown as PoolState;
 const source=()=>[{id:'pancake',quota:'pancake',key:'controlled',timeoutMs:5000,run:async(_signal:AbortSignal,context:any)=>{
   const result={pools:[{id:a,protocol:0 as const,token0:a,token1:b,observations:[],sources:[],queriedTokens:[]}],routes:[]};
   context.progress(result);return {...result,pools:result.pools.map(p=>({...p,id:b}))};
 }}];
 const s=new CandidateService(chain,state,store,new SharedWork(),source,e=>codes.push(e),undefined,computer);
 const running=s.stream(input,()=>{},controller.signal);await ready;await new Promise(r=>setTimeout(r,5));controller.abort();await running;await new Promise(r=>setTimeout(r,5));
 assert.deepEqual(codes,[]);
});

test('revert diagnostics record safe selectors and classifications without leaking error arguments or client strings',t=>{
  const rows:string[]=[];
  t.mock.method(console,'error',(line:string)=>rows.push(line));
  const secret='PRIVATE_TEST_INPUT';
  const check=(data:string,expected:string)=>{
    const error=Error(secret,{cause:Object.assign(Error('execution reverted'),{code:3,data})});
    reportFailure(logReport,'QUOTE_SEARCH_FAILED',error,{requestId:secret});
    const row=JSON.parse(rows.at(-1)!);
    assert.equal(row.revertSelector,data.slice(0,10));
    assert.equal(row.revertReason,expected);
    assert.equal(row.reason,'EVM_REVERT');
    assert.match(row.requestId,/^hash:/);
  };
  check(toFunctionSelector('InvalidAdapterData()'),'InvalidAdapterData');
  check(encodeErrorResult({abi:STANDARD_ERROR_ABI,errorName:'Panic',args:[17n]}),'PANIC_0x11');
  check(encodeErrorResult({abi:STANDARD_ERROR_ABI,errorName:'Error',args:[secret]}),'UNRECOGNIZED_ERROR_STRING');
  check('0x12345678'+'deadcafe'.repeat(8),'UNKNOWN_SELECTOR');
  assert.equal(failureDetails(Object.assign(Error('execution reverted'),{data:'0x'})).details.revertReason,'NO_SELECTOR');
  assert.doesNotMatch(rows.join(''),/PRIVATE_TEST_INPUT|deadcafe|50524956415445/i);
});
test('inner Graph timeout remains a timeout even before the outer timer expires',async()=>{
 const rows:{code:string;reason?:string;status?:number}[]=[],ids=new Map((chain.source.subgraphs??[]).map(s=>[new URL(s.endpoint).pathname,'graph-id']));
 const bg=new SubgraphBackground(ids,async()=>{throw Object.assign(Error('SUBGRAPH_TIMEOUT'),{status:504});},(code,details)=>rows.push({code,...details}));
 bg.trigger(input,chain,{identify:()=>[]},async()=>{});await new Promise(r=>setTimeout(r,10));await bg.close();
 assert.ok(rows.length>0);assert.ok(rows.every(r=>r.code==='SUBGRAPH_BACKGROUND_TIMEOUT'&&r.reason==='TIMEOUT'&&r.status===504));
});

test('a real directory read failure and a later computation failure retain separate stages',async()=>{
 for(const stage of ['store','compute']){
  const codes:string[]=[],store=new MemoryPoolStore();
  if(stage==='store')store.adjacent=async()=>{throw Error('STORAGE_UNAVAILABLE');};
  const state={identify:()=>[],seed:()=>{},read:async()=>[]} as unknown as PoolState;
  const computer={compute:async()=>[],scope:async()=>{if(stage==='compute')throw Error('COMPUTE_FAILED');return {hints:[],known:[]};}};
  const s=new CandidateService(chain,state,store,new SharedWork(),()=>[],code=>codes.push(code),undefined,computer);
  await s.stream(input,()=>{},new AbortController().signal);
  assert.ok(codes.includes(stage==='store'?'POOL_STORE_READ_FAILED':'POOL_INTEGRATION_FAILED'));
  assert.ok(!codes.some(c=>c.startsWith('SOURCE_FAILED')||c==='CACHE_READ_FAILED'));
  if(stage==='compute')assert.ok(!codes.includes('POOL_STORE_READ_FAILED'));
 }
});

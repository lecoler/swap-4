import test from 'node:test';
import assert from 'node:assert/strict';
import { ComputePool } from '../compute-pool';
import { computeGroups,computeScope,type ComputeTask } from '../compute';
import { candidateChain } from '../chains';
import { bindCandidatePools } from '../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { computeV2PoolAddress,orderedTokens } from '../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { Candidates,Pool } from '../../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { CandidateStreamRequest } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { FailureDetails } from '../diagnostics';
import { setTimeout as delay } from 'node:timers/promises';
import {prepareTask,workerGroupIdentity,computePreparation} from '../preparation';
import {preparedGroupKey} from '../prepared-groups';
import {PoolState} from '../pool-state';
import {candidateGroupIdentity} from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-group-identity';

function fixture(chainId:number,exactOutput=false):ComputeTask{
 const chain=candidateChain(chainId),source=chain.profile.sources.v2Sources[0].factory;
 const tokenIn=chain.profile.wrappedNative,tokenOut=chain.source.common.find(t=>BigInt(t)>0n&&t.toLowerCase()!==tokenIn.toLowerCase())!;
 const [currency0,currency1]=orderedTokens(tokenIn,tokenOut),zero='0x0000000000000000000000000000000000000000';
 const pool:Pool={protocol:0,source,reader:zero,sourceIndex:0n,
   pool:computeV2PoolAddress(source,currency0,currency1,chain.profile.initCodeHashes[source.toLowerCase()]),
   key:{currency0,currency1,hooks:zero,fee:0,tickSpacing:0}};
 const context={recipient:tokenIn,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0};
 const snapshot={state:1,depth:1000000n,reserve0:1000000n,reserve1:2000000n,sqrtPriceX96:0n,tick:0,lpFee:3000,protocolFee:0};
 const c:Candidates={tokenIn,tokenOut,wrappedNative:tokenIn,maxHops:4n,first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,
   pools:[pool],snapshots:[snapshot],depths:[snapshot.depth],depthStates:[1],currencies:[],commonTokens:chain.source.common,
   hasRoute:true,discoveryComplete:true,liquidityFiltered:false,failures:[]};
 const input:CandidateStreamRequest={version:1,requestId:'worker',chainId,tokenIn,tokenOut,amount:'1000',exactOutput,maxHops:4,
   context,first:c.first,last:c.last,knownPools:[pool],children:[],tokenDecimals:{}};
 const request={candidates:c,bindings:bindCandidatePools(c.pools,chain.deployment,{context}),amount:1000n,largestPoolIds:[],depthFiltered:true,context};
 return {request,candidates:c,input,v2Fees:chain.profile.v2FeePips,observedAt:1,expiresAt:100,hookRules:{},allowZeroLiquidityFallback:false};
}

test('worker preparation preserves six-chain identity/scope and hashes; edited or forged inputs cannot reuse trust',async()=>{
 const pool=new ComputePool(2,new URL('../dist/compute-worker.mjs',import.meta.url),256,()=>{},()=>{},true);
 try{
  for(const chainId of [1,56,8453,42161,196,4663])for(const eo of [false,true]){
   const task=fixture(chainId,eo),signal=new AbortController().signal,known=task.candidates.pools;
   const state=new PoolState(candidateChain(chainId),{} as never,pool);
   const identities=await state.identifyAsync([],known,signal);assert.deepEqual(identities,known);
   const changed={...known[0],pool:'0x1111111111111111111111111111111111111111' as const};
   assert.deepEqual(await state.identifyAsync([],[changed],signal),[]);
   const scoped=await prepareTask(pool,{kind:'directory',input:task.input,hints:[],known:[...known,...known]},signal);
   assert.deepEqual(scoped.value,computeScope({input:task.input,hints:[],known:[...known]}));
   const result=await pool.compute(`${chainId}:${eo}`,task,signal),identify=workerGroupIdentity(pool,task.input);
   for(const group of result){assert.equal(preparedGroupKey(group),candidateGroupIdentity(group));assert.equal(identify(group),candidateGroupIdentity(group));}
   const edited=structuredClone(result[0]);edited.legs[0].context='0x1234';Object.assign(edited,{identity:identify(result[0])});
   assert.throws(()=>identify(edited),/NOT_PREPARED/);await identify.prepare!([edited],signal);
   assert.notEqual(identify(edited),identify(result[0]));assert.equal(identify(edited),candidateGroupIdentity(edited));
   assert.throws(()=>{edited.legs[0].context='0xabcd';},TypeError);
  }
  assert.equal(pool.activity().workers,3);
 }finally{await pool.close();}
});
test('bundled workers preserve six-chain EI/EO results and share work across subscribers',async()=>{
 const pool=new ComputePool(2,new URL('../dist/compute-worker.mjs',import.meta.url));
 try{
   for(const chainId of [1,56,8453,42161,4663,196])for(const eo of [false,true]){
     const task=fixture(chainId,eo),key=`${chainId}:${eo}`,signal=new AbortController().signal;
     const [a,b]=await Promise.all([pool.compute(key,task,signal),pool.compute(key,task,signal)]);
     assert.strictEqual(a,b);assert.deepEqual(a,computeGroups(task));assert.ok(a.length);
   }
   const first=new AbortController(),second=new AbortController(),task=fixture(56);
   const a=pool.compute('shared-cancel',task,first.signal),b=pool.compute('shared-cancel',task,second.signal);
   const cancelled=assert.rejects(a,/CANCELLED/);first.abort();
   await cancelled;assert.deepEqual(await b,computeGroups(task));
   await until(()=>pool.activity().memory.length===2);
   const memory=pool.activity().memory;
   assert.equal(memory.length,2);assert.ok(memory.every(row=>row.sample.heapUsedBytes>0&&row.sample.heapLimitBytes>row.sample.heapUsedBytes));
 }finally{await pool.close();}
 await assert.rejects(pool.compute('closed',fixture(56),new AbortController().signal),/CLOSED/);
});

test('verified identities reuse internal references; cloned or changed input cannot inherit verification',async()=>{
 const input=fixture(56),known=structuredClone(input.candidates.pools),signal=new AbortController().signal;
 let checks=0;
 const computer={compute:async()=>[],prepare:async(_key:string,task:any)=>{
   checks++;return structuredClone(computePreparation(task));
 }};
 const state=new PoolState(candidateChain(56),{} as never,computer);
 const first=await state.identifyAsync([],known,signal);assert.equal(checks,1);
 assert.deepEqual(await state.identifyAsync([],known,signal),first);
 assert.deepEqual(await state.identifyAsync([],first,signal),first);assert.equal(checks,1);
 assert.throws(()=>{known[0].key.fee=123;},TypeError);
 assert.throws(()=>{first[0].reader=first[0].pool;},TypeError);
 const clone=structuredClone(known[0]);
 assert.deepEqual(await state.identifyAsync([],[clone],signal),first);assert.equal(checks,1);
 const forged=structuredClone(known[0]);forged.source='0x1111111111111111111111111111111111111111';
 Object.freeze(forged.key);Object.freeze(forged);
 assert.deepEqual(await state.identifyAsync([],[forged],signal),[]);assert.equal(checks,2);
 // The verification marker belongs to this chain/configuration instance only.
 assert.deepEqual(await new PoolState(candidateChain(1),{} as never,computer).identifyAsync([],known,signal),[]);
 assert.equal(checks,3);
});

test('directory preparation shares reordered inputs across users and expires at five seconds',async t=>{
 const computer=new ComputePool(2,new URL('../dist/compute-worker.mjs',import.meta.url),256,()=>{},()=>{},true);
 const original=fixture(56),pool=original.candidates.pools[0],chain=candidateChain(56);
 const token=chain.source.common.find(v=>![pool.key.currency0,pool.key.currency1].includes(v))!;
 const [currency0,currency1]=orderedTokens(pool.key.currency0,token);
 const other={...pool,key:{...pool.key,currency0,currency1},
  pool:computeV2PoolAddress(pool.source,currency0,currency1,chain.profile.initCodeHashes[pool.source.toLowerCase()])};
 const input={...original.input,knownPools:[]},signal=new AbortController().signal;
 try{
  await until(()=>computer.activity().memory.length===3);
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const a={kind:'directory' as const,input,hints:[],known:[pool,other]};
  const b={...a,input:{...input,requestId:'another-user'},known:[other,pool]};
  const [first,joined]=await Promise.all([prepareTask(computer,a,signal),prepareTask(computer,b,signal)]);
  assert.strictEqual(first,joined);
  const copied={...b,known:structuredClone(b.known)};
  assert.strictEqual(await prepareTask(computer,copied,signal),first);
  // Same pool address is insufficient when reader/PoolKey/fee changes.
  for(const edit of [p=>p.reader=p.pool,p=>p.key.fee=123,p=>p.sourceIndex=1n] as ((p:Pool)=>void)[]){
   const changed={...a,known:structuredClone(a.known)};edit(changed.known[0]);
   assert.notStrictEqual(await prepareTask(computer,changed,signal),first);
  }
  t.mock.timers.tick(4999);assert.strictEqual(await prepareTask(computer,b,signal),first);
  t.mock.timers.tick(1);assert.notStrictEqual(await prepareTask(computer,a,signal),first);
 }finally{await computer.close();t.mock.timers.reset();}
});

test('thread queue bounds, queued cancellation and shutdown reject instead of silently dropping work',async()=>{
 const pool=new ComputePool(1,new URL('../dist/compute-worker.mjs',import.meta.url),1),task=fixture(56);
 const first=pool.compute('first',task,new AbortController().signal),cancel=new AbortController();
 const queued=pool.compute('queued',task,cancel.signal),cancelled=assert.rejects(queued,/CANCELLED/);
 await assert.rejects(pool.compute('overflow',task,new AbortController().signal),/QUEUE_FULL/);
 cancel.abort();await cancelled;assert.deepEqual(await first,computeGroups(task));await pool.close();
 let checkpoints=0;
 assert.throws(()=>computeGroups(task,()=>{if(++checkpoints===3)throw Error('cancelled');}),/cancelled/);
});

test('connection scope uses workers without dropping protocol options or changing six-chain EI/EO results',async()=>{
 const pool=new ComputePool(2,new URL('../dist/compute-worker.mjs',import.meta.url));
 try{
   for(const chainId of [1,56,8453,42161,4663,196])for(const exactOutput of [false,true]){
     const original=fixture(chainId,exactOutput),task={input:original.input,hints:[],known:[...original.candidates.pools]};
     const [a,b]=await Promise.all([pool.scope('same-key',task,new AbortController().signal),pool.scope('same-key',task,new AbortController().signal)]);
     assert.strictEqual(a,b);assert.deepEqual(a,computeScope(task));assert.equal(a.known.length,task.known.length);
   }
 }finally{await pool.close();}
});

test('repeated worker boot failure closes the pool and notifies the process supervisor once',async()=>{
 let fatal=0,notify!:()=>void;
 const recovered=new Promise<void>(resolve=>notify=resolve);
 const pool=new ComputePool(1,new URL('../dist/missing-test-worker.mjs',import.meta.url),256,()=>{fatal++;notify();});
 const pending=pool.compute('failure',fixture(56),new AbortController().signal);
 await assert.rejects(pending,/WORKER_FAILED/);
 await recovered;
 assert.equal(fatal,1);
 await assert.rejects(pool.compute('closed',fixture(56),new AbortController().signal),/CLOSED/);
 await pool.close();
});

test('large scope inputs observe cancellation before binding and encoding the entire pool list',()=>{
  const original=fixture(56),known=Array.from({length:1000},()=>original.candidates.pools[0]);
  known.push({...known[0],source:'0x0000000000000000000000000000000000000001'});
  let checks=0;
  assert.throws(()=>computeScope({input:original.input,hints:[],known},()=>{
    if(++checks===10)throw Error('COMPUTE_CANCELLED');
  }),/COMPUTE_CANCELLED/);
  const task=fixture(56),pool=task.candidates.pools[0];
  task.candidates.pools=Array.from({length:1000},()=>pool);
  task.request.bindings=Array.from({length:1000},()=>task.request.bindings[0]);
  task.candidates.pools=[...task.candidates.pools,{...pool,get pool():Pool['pool']{throw Error('encoded after cancellation');}}];
  task.request.bindings=[...task.request.bindings,task.request.bindings[0]];checks=0;
  assert.throws(()=>computeGroups(task,()=>{if(++checks===10)throw Error('COMPUTE_CANCELLED');}),/COMPUTE_CANCELLED/);
});

// Controlled worker faults run only in this test process, without network,
// credentials or changes to the production 5 s task / 1 s cancellation budgets.
const lifecycleWorker=new URL('data:text/javascript,'+encodeURIComponent(`
  import {parentPort} from 'node:worker_threads';
  import {getHeapStatistics} from 'node:v8';
  parentPort.postMessage({type:'memory',sample:{at:Date.now(),heapUsedBytes:process.memoryUsage().heapUsed,
    heapLimitBytes:getHeapStatistics().heap_size_limit}});
  parentPort.on('message',({id,task})=>{
    const mode=task.value.input.requestId;
    if(mode==='hang')return;
    if(mode==='crash')throw Object.assign(Error('private provider message must never be logged'),{code:'UNTRUSTED_CODE'});
    if(mode==='exit')process.exit(7);
    if(mode==='oom'){const retained=[];for(;;)retained.push(new Array(128*1024).fill(1));}
    if(mode==='held')Atomics.wait(new Int32Array(task.value.gate),0,0);
    setTimeout(()=>parentPort.postMessage({id,result:[]}),mode==='delay'?1300:0);
  });
`));
function controlled(mode:string){const task=fixture(56);task.input.requestId=mode;return task;}
async function until(predicate:()=>boolean,timeout=4000){
  const start=Date.now();while(!predicate()){assert.ok(Date.now()-start<timeout,'worker recovery deadline');await delay(10);}
}

test('the preparation lane progresses while both route workers are occupied and recovers an isolated fault',async()=>{
 let fatal=0;const pool=new ComputePool(2,lifecycleWorker,256,()=>fatal++,()=>{},true),gate=new Int32Array(new SharedArrayBuffer(4));
 try{
  await until(()=>pool.activity().memory.length===3);
  const running=[0,1].map(i=>pool.compute(`held:${i}`,Object.assign(controlled('held'),{gate:gate.buffer}),new AbortController().signal));
  const task={kind:'hash' as const,input:{chainId:56,requestId:'ok'},groups:[]},signal=new AbortController().signal;
  assert.deepEqual(await pool.prepare('ready',task,signal),[]);assert.equal(pool.activity().running,2);
  const fault={...task,input:{...task.input,requestId:'crash'}};
  await assert.rejects(pool.prepare('fault',fault,signal),/WORKER_FAILED/);
  await until(()=>pool.activity().memory.length===3);
  assert.deepEqual(await pool.prepare('recovered',task,signal),[]);assert.equal(fatal,0);
  Atomics.store(gate,0,1);Atomics.notify(gate,0);await Promise.all(running);
  assert.equal(pool.activity().queued,0);
 }finally{Atomics.store(gate,0,1);Atomics.notify(gate,0);await pool.close();}
});

test('repeated forced cancellation and interleaved healthy work never exhaust worker recovery',async()=>{
  let fatal=0;const logs:{code:string;details?:FailureDetails}[]=[];
  const pool=new ComputePool(1,lifecycleWorker,256,()=>fatal++,(code,details)=>logs.push({code,details}));
  const pid=process.pid;
  try{
    await until(()=>pool.activity().memory.length===1);
    for(let round=0;round<6;round++){
      const control=new AbortController(),pending=pool.compute(`cancel:${round}`,controlled('hang'),control.signal);
      const rejected=assert.rejects(pending,/COMPUTE_CANCELLED/);control.abort();await rejected;
      await until(()=>logs.filter(l=>l.code==='COMPUTE_WORKER_EXIT').length===round+1);
      for(let i=0;i<10;i++)assert.deepEqual(await pool.compute(`healthy:${i}`,controlled('ok'),new AbortController().signal),[]);
    }
    const exits=logs.filter(l=>l.code==='COMPUTE_WORKER_EXIT');
    assert.equal(fatal,0);assert.equal(process.pid,pid);
    assert.ok(exits.every(l=>l.details?.reason==='CANCELLED'&&l.details.exitCode===1&&l.details.consecutiveFailures===0&&l.details.recovery==='REPLACE_WORKER'));
    assert.ok(exits.every(l=>l.details!.cancelWaitMs!>=900&&l.details!.heapUsedBytes!>0));
    assert.equal(pool.activity().running,0);assert.equal(pool.activity().queued,0);
  }finally{await pool.close();}
});

test('five real task timeouts recycle only the stuck worker without restarting the pool',async()=>{
  let fatal=0;const exits:FailureDetails[]=[];
  const pool=new ComputePool(2,lifecycleWorker,256,()=>fatal++,(code,d)=>{if(code==='COMPUTE_WORKER_EXIT')exits.push(d!);});
  try{
    await until(()=>pool.activity().memory.length===2);
    for(let round=0;round<5;round++){
      const started=Date.now(),pending=pool.compute(`timeout:${round}`,controlled('hang'),new AbortController().signal);
      const timeout=assert.rejects(pending,/COMPUTE_TIMEOUT/);
      // The other worker remains available while this job is stuck.
      assert.deepEqual(await pool.compute(`parallel:${round}`,controlled('ok'),new AbortController().signal),[]);
      await timeout;assert.ok(Date.now()-started>=4900);
      await until(()=>exits.length===round+1);
    }
    assert.equal(fatal,0);assert.ok(exits.every(e=>e.reason==='TIMEOUT'&&e.consecutiveFailures===0&&e.runMs!>=5900));
    assert.deepEqual(await pool.compute('after-timeouts',controlled('ok'),new AbortController().signal),[]);
  }finally{await pool.close();}
});

test('worker exceptions and nonzero exits recover once, keep another task alive and reset after success',async()=>{
  let fatal=0;const exits:FailureDetails[]=[];
  const pool=new ComputePool(2,lifecycleWorker,256,()=>fatal++,(code,d)=>{if(code==='COMPUTE_WORKER_EXIT')exits.push(d!);});
  try{
    await until(()=>pool.activity().memory.length===2);
    const gate=new Int32Array(new SharedArrayBuffer(4));
    const other=pool.compute('unaffected',Object.assign(controlled('held'),{gate:gate.buffer}),new AbortController().signal);
    for(let i=0;i<6;i++){
      const error=assert.rejects(pool.compute(`crash:${i}`,controlled(i===5?'exit':'crash'),new AbortController().signal),/COMPUTE_WORKER_FAILED/);
      await error;await until(()=>exits.length===i+1);
      assert.deepEqual(await pool.compute(`recovered:${i}`,controlled('ok'),new AbortController().signal),[]);
    }
    Atomics.store(gate,0,1);Atomics.notify(gate,0);assert.deepEqual(await other,[]);assert.equal(fatal,0);
    assert.ok(exits.every(e=>e.consecutiveFailures===1&&e.recovery==='REPLACE_WORKER'));
    assert.equal(exits[0].reason,'UNCAUGHT_EXCEPTION');assert.equal(exits[0].errorCode,'WORKER_ERROR');
    assert.equal(exits.at(-1)!.reason,'UNEXPECTED_EXIT');assert.equal(exits.at(-1)!.exitCode,7);
    assert.ok(!JSON.stringify(exits).includes('private provider'));
  }finally{await pool.close();}
});

test('a repeatedly failing lane is isolated while the healthy lane completes and restores capacity',async()=>{
  let fatal=0;const exits:FailureDetails[]=[];
  const pool=new ComputePool(2,lifecycleWorker,256,()=>fatal++,(code,d)=>{if(code==='COMPUTE_WORKER_EXIT')exits.push(d!);});
  try{
    await until(()=>pool.activity().memory.length===2);
    const gate=new Int32Array(new SharedArrayBuffer(4));
    const healthy=pool.compute('healthy-delay',Object.assign(controlled('held'),{gate:gate.buffer}),new AbortController().signal);
    for(let i=0;i<4;i++){
      await assert.rejects(pool.compute(`broken:${i}`,controlled('crash'),new AbortController().signal),/COMPUTE_WORKER_FAILED/);
      await until(()=>exits.length===i+1);
    }
    assert.equal(exits.at(-1)!.recovery,'ISOLATE_SLOT');assert.equal(pool.activity().workers,1);assert.equal(fatal,0);
    Atomics.store(gate,0,1);Atomics.notify(gate,0);await healthy;await until(()=>pool.activity().memory.length===2);
    assert.equal(pool.activity().workers,2);assert.equal(fatal,0);
  }finally{await pool.close();}
});

test('an uncloneable task never arms a kill timer on the next task',async()=>{
  let fatal=0;const pool=new ComputePool(1,lifecycleWorker,256,()=>fatal++);
  try{
    const invalid=controlled('ok');Object.assign(invalid,{invalid:()=>{}});
    await assert.rejects(pool.compute('invalid',invalid,new AbortController().signal),/COMPUTE_INPUT_INVALID/);
    assert.deepEqual(await pool.compute('next',controlled('delay'),new AbortController().signal),[]);assert.equal(fatal,0);
  }finally{await pool.close();}
});

test('one worker reaching its heap limit is diagnosed and replaced without closing the service pool',async()=>{
  let fatal=0;const exits:FailureDetails[]=[];
  const pool=new ComputePool(2,lifecycleWorker,256,()=>fatal++,(code,d)=>{if(code==='COMPUTE_WORKER_EXIT')exits.push(d!);});
  try{
    await until(()=>pool.activity().memory.length===2);
    const failed=assert.rejects(pool.compute('worker-oom',controlled('oom'),new AbortController().signal),/COMPUTE_WORKER_FAILED/);
    assert.deepEqual(await pool.compute('parallel-oom',controlled('ok'),new AbortController().signal),[]);
    await failed;await until(()=>exits.length===1);
    assert.equal(exits[0].reason,'OUT_OF_MEMORY');assert.equal(exits[0].errorCode,'ERR_WORKER_OUT_OF_MEMORY');
    assert.deepEqual(await pool.compute('after-oom',controlled('ok'),new AbortController().signal),[]);
    await until(()=>pool.activity().memory.length===2);assert.equal(fatal,0);
  }finally{await pool.close();}
});

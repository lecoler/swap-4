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
   const memory=pool.activity().memory;
   assert.equal(memory.length,2);assert.ok(memory.every(row=>row.sample.heapUsedBytes>0&&row.sample.heapLimitBytes>row.sample.heapUsedBytes));
 }finally{await pool.close();}
 await assert.rejects(pool.compute('closed',fixture(56),new AbortController().signal),/CLOSED/);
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

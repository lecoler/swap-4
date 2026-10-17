import test from 'node:test';
import assert from 'node:assert/strict';
import { candidateChain } from '../chains';
import { SubgraphBackground } from '../subgraph-background';
import { CandidateService } from '../service';
import { PoolState } from '../pool-state';
import { MemoryPoolStore } from '../storage';
import { SharedWork } from '../work';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { computeV2PoolAddress,orderedTokens } from '../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { CandidateStreamRequest,CandidateStreamEvent } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
const chain=candidateChain(1),a=chain.source.common.find(t=>t!==chain.profile.wrappedNative&&BigInt(t)>0n)!,b='0x1111111111111111111111111111111111111111';
chain.source={...chain.source,subgraphs:chain.source.subgraphs!.filter(s=>s.protocol===0)};
const source=chain.source.subgraphs![0],ids=new Map([[new URL(source.endpoint).pathname,'public-subgraph']]);
const [token0,token1]=orderedTokens(a,b),factory=chain.profile.sources.v2Sources[0].factory;
const id=computeV2PoolAddress(factory,token0,token1,chain.profile.initCodeHashes[factory.toLowerCase()]);
const request:CandidateStreamRequest={version:1,requestId:'one',chainId:1,tokenIn:a,tokenOut:b,amount:'100',exactOutput:false,maxHops:4,
  context:{recipient:a,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0},first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,knownPools:[],tokenDecimals:{},children:[]};
const data={data:{_meta:{hasIndexingErrors:false,block:{timestamp:1}},pools:[{id,token0:{id:token0},token1:{id:token1},reserveUSD:'123'}]}};
const tick=()=>new Promise<void>(r=>setImmediate(r));

test('slow background does not hold stream; amount changes share it; identities become usable next round without depth renewal',async()=>{
  let finish!:(value:unknown)=>void,calls=0,rpc=0;
  const blocked=new Promise(resolve=>finish=resolve),store=new MemoryPoolStore();
  const state=new PoolState(chain,{call:async()=>{rpc++;throw Error('UNEXPECTED_RPC');}} as any);
  const pool=state.identify([{id,protocol:0,token0,token1,sources:[],queriedTokens:[],observations:[]}])[0];
  const row={pool,observedAt:100,snapshot:{state:1,depth:2n,reserve0:3n,reserve1:4n,sqrtPriceX96:0n,tick:0,lpFee:3000,protocolFee:0}};
  await store.put(1,[row]);
  const bg=new SubgraphBackground(ids,async()=>{calls++;return blocked;},()=>{});
  const saved:unknown[]=[];
  const trigger=(r:CandidateStreamRequest)=>bg.trigger(r,chain,state,async rows=>{saved.push(...rows);await store.put(1,rows);});
  const emptyState={identify:()=>[],seed(){},read:async()=>[]} as unknown as PoolState;
  const service=new CandidateService(chain,emptyState,new MemoryPoolStore(),new SharedWork(),()=>[],()=>{},trigger);
  const events:CandidateStreamEvent[]=[];
  await service.stream(request,e=>events.push(e),new AbortController().signal);
  await service.stream({...request,amount:'999',exactOutput:true},()=>{},new AbortController().signal);
  assert.equal(events.at(-1)?.type,'end');assert.equal(calls,1);assert.equal(saved.length,0);
  finish(data);await tick();await tick();
  assert.equal(saved.length,1);assert.equal(rpc,0);
  assert.deepEqual(await store.adjacent(1,[a]),[row]);
  trigger({...request,requestId:'another-user'});await tick();assert.equal(calls,1);
  await bg.close();
});

test('failures cool down and never enter stream; close aborts background work',async()=>{
  let calls=0;const reports:string[]=[],state={identify:()=>[]};
  const bg=new SubgraphBackground(ids,async()=>{calls++;throw Object.assign(Error('secret upstream details'),{retryAfter:'60'});},s=>reports.push(s));
  bg.trigger(request,chain,state,async()=>{});await tick();await tick();
  bg.trigger(request,chain,state,async()=>{});await tick();assert.equal(calls,1);
  assert.deepEqual(reports,['SUBGRAPH_BACKGROUND_FAILED']);await bg.close();
  let aborted=false;
  const hanging=new SubgraphBackground(ids,async(_i,_a,_b,signal)=>new Promise((_resolve,reject)=>{
    signal.addEventListener('abort',()=>{aborted=true;reject(Error('aborted'));},{once:true});
  }),()=>{});
  hanging.trigger(request,chain,state,async()=>{});await tick();await hanging.close();assert.equal(aborted,true);
});

test('unsupported chain starts no job and background has at most two active requests',async()=>{
  let active=0,peak=0;const waits:(()=>void)[]=[],state={identify:()=>[]};
  const multi={...chain,source:{...chain.source,subgraphs:[0,1,2].map(i=>({...source,endpoint:`https://local/graph/test/${i}`}))}};
  const bg=new SubgraphBackground(new Map([0,1,2].map(i=>[`/graph/test/${i}`,`id${i}`])),async()=>{
    active++;peak=Math.max(peak,active);await new Promise<void>(r=>waits.push(r));active--;return data;
  },()=>{});
  bg.trigger(request,candidateChain(196),state,async()=>{});await tick();assert.equal(active,0);
  bg.trigger(request,multi,state,async()=>{});await tick();assert.equal(active,2);
  waits.shift()!();await tick();assert.equal(active,2);
  for(const done of waits)done();await tick();await bg.close();assert.equal(peak,2);
});

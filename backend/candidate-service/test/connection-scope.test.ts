import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeFunctionData,encodeFunctionResult,type Address } from 'viem';
import { candidateChain } from '../chains';
import { connectionScope } from '../connection-scope';
import { PoolState } from '../pool-state';
import { buildGroups,directoryPoolFilter } from '../routes';
import { CandidateService } from '../service';
import { MemoryPoolStore,recordId } from '../storage';
import { SharedWork } from '../work';
import { bindCandidatePools } from '../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { computeV2PoolAddress,managerPoolId,orderedTokens } from '../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { CANDIDATES_ABI } from '../../../src/ecosystems/evm/domains/swap-aggregator/abi/CandidatePools';
import type { CandidateStreamRequest,CandidateStreamEvent } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { Candidates,Pool,Boundary } from '../../../src/ecosystems/evm/domains/swap-aggregator/types';
const chain=candidateChain(56),zero='0x0000000000000000000000000000000000000000',u='0x55d398326f99059ff775485246999027b3197955';
const w=chain.profile.wrappedNative.toLowerCase() as Address,a='0x1111111111111111111111111111111111111111',b='0x2222222222222222222222222222222222222222';
const pool=(from:Address,to:Address,index=0):Pool=>{
  const source=chain.profile.sources.v2Sources[index].factory,[currency0,currency1]=orderedTokens(from,to);
  return {protocol:0,source,reader:zero,sourceIndex:0n,pool:computeV2PoolAddress(source,from,to,chain.profile.initCodeHashes[source]),
    key:{currency0,currency1,fee:0,tickSpacing:0,hooks:zero}};
};
const fixed=(p:Pool,tokenIn:Address,tokenOut:Address):Boundary=>({...EMPTY_BOUNDARY,enabled:true,pool:p,tokenIn,tokenOut});
const input=(tokenIn:Address,tokenOut:Address):CandidateStreamRequest=>({version:1,requestId:'scope',chainId:56,tokenIn,tokenOut,amount:'1000',exactOutput:false,maxHops:4,
  context:{recipient:u,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0},first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,knownPools:[],children:[],tokenDecimals:{}});
const snapshot={state:1,depth:1000000n,reserve0:1000000n,reserve1:1000000n,sqrtPriceX96:0n,tick:0,lpFee:3000,protocolFee:0};
function groups(r:CandidateStreamRequest,pools:Pool[]){
  const c:Candidates={...r,maxHops:BigInt(r.maxHops),wrappedNative:w,pools,snapshots:pools.map(()=>snapshot),depths:pools.map(()=>snapshot.depth),
    depthStates:pools.map(()=>1),currencies:[],commonTokens:chain.source.common,hasRoute:true,discoveryComplete:true,liquidityFiltered:false,failures:[]};
  return buildGroups({candidates:c,bindings:bindCandidatePools(pools,chain.deployment,{context:r.context}),amount:BigInt(r.amount),largestPoolIds:[],depthFiltered:true,context:r.context},c,r,chain.profile.v2FeePips,1,100);
}

test('directory currency filtering preserves EI/EO routes across native, internal and ordinary boundaries',()=>{
  const common=chain.source.common.filter(t=>![zero,u,w].includes(t.toLowerCase()))[0];
  const tokens=[u,w,zero,common,a,b] as Address[];
  const pools=tokens.flatMap((from,i)=>tokens.slice(i+1).flatMap(to=>[pool(from,to),pool(from,to,1)]));
  const internal=(from:Address,to:Address):Boundary=>({...EMPTY_BOUNDARY,enabled:true,internalMarket:true,adapter:a,data:'0x1234',tokenIn:from,tokenOut:to});
  const requests=[input(u,w),input(u,common),input(common,u),input(u,zero),
    {...input(u,a),last:internal(zero,a)}, {...input(a,u),first:internal(a,zero)},
    {...input(a,b),first:internal(a,u),last:internal(common,b)},
    input(u,a), {...input(u,a),last:internal(b,a)},
    {...input(u,a),last:fixed(pool(w,a),w,a)}];
  for(const r of requests)for(const exactOutput of [false,true]){
    const request={...r,exactOutput},filter=directoryPoolFilter(request,w,chain.source.common);
    const selected=filter?pools.filter(filter):pools;
    assert.deepEqual(groups(request,selected),groups(request,pools));
    const before=connectionScope(request,[],pools,chain).known;
    const after=connectionScope(request,[],selected,chain).known;
    assert.deepEqual(after.map(recordId),before.map(recordId));
  }
  assert.ok(directoryPoolFilter(requests[4],w,chain.source.common));
  for(const r of requests.slice(-3))assert.equal(directoryPoolFilter(r,w,chain.source.common),undefined);
});

test('pre-depth structural pruning preserves complete EI/EO groups for fixed identities and child constraints',()=>{
  const aw=pool(a,w),awOther=pool(a,w,1),wu=pool(w,u),wuOther=pool(w,u,1),au=pool(a,u),wb=pool(w,b),wbOther=pool(w,b,1);
  const all=[aw,awOther,wu,wuOther,au,wb,wbOther];
  const cases:{name:string;request:CandidateStreamRequest;expected:Pool[]}[]=[
    {name:'fixed first',request:{...input(a,u),first:fixed(aw,a,w)},expected:[aw,wu,wuOther]},
    {name:'fixed last',request:{...input(u,a),last:fixed(aw,w,a)},expected:[aw,wu,wuOther]},
    {name:'both fixed',request:{...input(a,b),first:fixed(aw,a,w),last:fixed(wb,w,b)},expected:[aw,wb]},
    {name:'child sell',request:{...input(a,u),children:[{token:a,factory:aw.source,parents:[w]}]},expected:[aw,wu,wuOther]},
    {name:'child buy',request:{...input(u,a),children:[{token:a,factory:aw.source,parents:[w]}]},expected:[aw,wu,wuOther]},
    {name:'two allowed parents',request:{...input(u,a),children:[{token:a,factory:aw.source,parents:[w,u]}]},expected:[aw,wu,wuOther,au]},
    {name:'native before fixed first',request:{...input(zero,u),first:fixed(wu,w,u)},expected:[wu]},
    {name:'unwrap after fixed last',request:{...input(u,zero),last:fixed(wu,u,w)},expected:[wu]},
    {name:'missing fixed identity',request:{...input(a,u),first:fixed(pool(a,w,2),a,w)},expected:[]},
    {name:'unknown parent',request:{...input(u,a),children:[{token:a,factory:aw.source,parents:[b]}]},expected:[]},
    {name:'unrestricted ordinary',request:input(a,u),expected:[aw,awOther,wu,wuOther,au]},
  ];
  for(const row of cases)for(const exactOutput of [false,true]){
    const r={...row.request,exactOutput},scoped=connectionScope(r,[],all,chain);
    assert.deepEqual(scoped.known.map(recordId),row.expected.map(recordId),row.name);
    assert.deepEqual(groups(r,scoped.known),groups(r,all),`${row.name}: final groups must not change`);
  }
});

test('internal boundaries are synthetic edges; no ordinary depth is needed for the fixed leg',()=>{
  const wu=pool(w,u),unwanted=pool(a,w),internal:Boundary={...EMPTY_BOUNDARY,enabled:true,internalMarket:true,adapter:a,data:'0x1234'};
  for(const exactOutput of [false,true])for(const sell of [false,true]){
    const r:CandidateStreamRequest={...input(sell?a:u,sell?u:a),exactOutput,
      first:sell?{...internal,tokenIn:a,tokenOut:w}:EMPTY_BOUNDARY,
      last:sell?EMPTY_BOUNDARY:{...internal,tokenIn:w,tokenOut:a}};
    const scoped=connectionScope(r,[],[wu,unwanted],chain);
    assert.deepEqual(scoped.known,[wu]);assert.deepEqual(groups(r,scoped.known),groups(r,[wu,unwanted]));
  }
});

test('same-pair V4 PoolKeys remain distinct and fixed first/last keeps only the requested identity',()=>{
  const manager=chain.profile.sources.v4Sources[0],base=pool(a,u);
  const pools:Pool[]=[10,60].map(tickSpacing=>({...base,protocol:2,source:manager.manager,reader:manager.stateView,pool:zero,
    key:{...base.key,fee:500,tickSpacing}}));
  const hints=pools.map(p=>({id:managerPoolId(p),protocol:2 as const,manager:p.source,token0:p.key.currency0,token1:p.key.currency1,key:p.key,
    observations:[],sources:[],queriedTokens:[]}));
  for(const exactOutput of [false,true])for(const side of ['first','last'] as const){
    const r={...input(u,a),exactOutput,[side]:fixed(pools[1],u,a)},scoped=connectionScope(r,hints,pools,chain);
    assert.deepEqual(scoped.known,[pools[1]]);assert.deepEqual(scoped.hints,[hints[1]]);
    assert.deepEqual(groups(r,scoped.known),groups(r,pools));
  }
});

test('service reads only permitted identities while persisting unused identities for other requests',async()=>{
  Reflect.set(globalThis,'__DEV_EVENT_LOG__',false);
  const aw=pool(a,w),wrongFactory=pool(a,w,1),wrongParent=pool(a,u),wu=pool(w,u),pools=[aw,wrongFactory,wrongParent,wu];
  for(const exactOutput of [false,true])for(const freshSourceState of [false,true]){
    const readIds:bigint[]=[];let calls=0;
    const state=new PoolState(chain,{call:async({data}:any)=>{
      calls++;const call=decodeFunctionData({abi:CANDIDATES_ABI,data});assert.equal(call.functionName,'readPoolPage');
      const [jobs]=call.args as any;readIds.push(...jobs.flatMap((j:any)=>j.ids.map(BigInt)));
      return {data:encodeFunctionResult({abi:CANDIDATES_ABI,functionName:'readPoolPage',result:{identities:[],nextIdentity:0n,
        snapshots:{values:jobs.flatMap((j:any)=>j.ids.map(()=>({state:1,depth:1000000n,data:1000000n+(1000000n<<112n)}))),nextJob:BigInt(jobs.length),nextIndex:0n,done:true}}})};
    }} as never);
    const at=Date.now();
    const hints=pools.map(p=>({id:p.pool,protocol:0 as const,token0:p.key.currency0,token1:p.key.currency1,
      observations:freshSourceState?(['reserve0','reserve1'] as const).map(metric=>({metric,value:'1000000',source:'pancake' as const,fetchedAt:at})):[],sources:[],queriedTokens:[]}));
    const store=new MemoryPoolStore(),service=new CandidateService(chain,state,store,new SharedWork(),()=>[
      {id:'fixture',quota:'fixture',key:'same',timeoutMs:1000,run:async()=>({pools:hints,routes:[]})}]);
    const r:CandidateStreamRequest={...input(u,a),exactOutput,children:[{token:a,factory:aw.source,parents:[w]}]},events:CandidateStreamEvent[]=[];
    await service.stream(r,e=>events.push(e),new AbortController().signal);await service.flush();
    assert.equal(calls,freshSourceState?0:1);assert.deepEqual(new Set(readIds),new Set(freshSourceState?[]:[aw.pool,wu.pool].map(BigInt)));
    const final=events.flatMap(e=>e.type==='candidates'?e.groups:[]);assert.equal(final.length,1);
    const retained=await store.adjacent(56,[a]);assert.ok(retained.some(r=>r.pool.pool===wrongFactory.pool));
    assert.ok(retained.some(r=>r.pool.pool===wrongParent.pool));
    assert.ok(retained.filter(r=>[wrongFactory.pool,wrongParent.pool].includes(r.pool.pool)).every(r=>!r.snapshot));
  }
});

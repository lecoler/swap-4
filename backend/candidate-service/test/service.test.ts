import test from 'node:test';
import assert from 'node:assert/strict';
import { candidateChain } from '../chains';
import { CandidateService,eligible } from '../service';
import { MemoryPoolStore,type ReadyRows } from '../storage';
import { SharedWork } from '../work';
import { sourceDiscovery } from '../discovery';
import { connectionScope } from '../connection-scope';
import { PoolState } from '../pool-state';
import type { SourcePool } from '../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import type { CandidateGroup,CandidateStreamEvent,CandidateStreamRequest } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { Pool,PoolSnapshot } from '../../../src/ecosystems/evm/domains/swap-aggregator/types';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { computeV2PoolAddress,computeV3PoolAddress,orderedTokens } from '../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { candidateSources,orderedTransitRoutes,type SourceRoute,type SourceResult } from '../sources';
import { upstreamGroups } from '../upstream-routes';
import { candidateApp } from '../app';
import { CANDIDATE_COMPACT_MEDIA,candidateWireDecoder } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-wire';
import {computeGroups,type CandidateComputer} from '../compute';
import { packCandidateGroups,parseCandidates,stringifyCandidates } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { decodeFunctionData,encodeFunctionResult } from 'viem';
import { CANDIDATES_ABI } from '../../../src/ecosystems/evm/domains/swap-aggregator/abi/CandidatePools';
const chain=candidateChain(56),zero='0x0000000000000000000000000000000000000000',inputToken='0x55d398326f99059ff775485246999027b3197955',outputToken='0x1111111111111111111111111111111111111111';
const source=chain.profile.sources.v2Sources[0].factory;
function makePool(a:Pool['pool'],b:Pool['pool']):Pool{const [currency0,currency1]=orderedTokens(a,b);return {protocol:0,source,reader:zero,sourceIndex:0n,pool:computeV2PoolAddress(source,a,b,chain.profile.initCodeHashes[source]),key:{currency0,currency1,fee:3000,tickSpacing:0,hooks:zero}};}
const direct=makePool(inputToken,outputToken);
const hint=(p:Pool):SourcePool=>({id:p.pool,protocol:0,token0:p.key.currency0,token1:p.key.currency1,observations:[],sources:[],queriedTokens:[]});
const request:CandidateStreamRequest={version:1,requestId:'one',chainId:56,tokenIn:inputToken,tokenOut:outputToken,amount:'1000',exactOutput:false,maxHops:4,
  context:{recipient:inputToken,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0},first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,knownPools:[],tokenDecimals:{},children:[]};
const snapshot:PoolSnapshot={state:1,depth:1000000n,reserve0:1000000n,reserve1:1000000n,sqrtPriceX96:0n,tick:0,lpFee:3000,protocolFee:0};
const identities=new PoolState(chain,{call:async()=>{throw Error('IDENTITY_MUST_NOT_READ_CHAIN');}} as never);
const identify=identities.identify.bind(identities);

test('directory discovery keeps all identities but reads states only for legal connected pools',async()=>{
 for(const exactOutput of [false,true]){
  const unrelated=makePool(inputToken,'0x2222222222222222222222222222222222222222'),stateReads:Pool[]=[];
  class Store extends MemoryPoolStore{
   async byIdentity(chainId:number,pools:readonly Pool[],ready?:ReadyRows){stateReads.push(...pools);const rows=await super.byIdentity(chainId,pools);await ready?.(rows);return rows;}
  }
  const store=new Store(),rows=[direct,unrelated].map(pool=>({pool,snapshot,observedAt:Date.now()}));await store.put(56,rows);
  const state=new PoolState(chain,{call:async()=>{throw Error('FRESH_STATE_MUST_NOT_READ_RPC');}} as never);
  const service=new CandidateService(chain,state,store,new SharedWork(),()=>[]),events:CandidateStreamEvent[]=[];
  await service.stream({...request,exactOutput},event=>events.push(event),new AbortController().signal,true);
  assert.ok(stateReads.some(p=>p.pool===direct.pool));assert.ok(stateReads.every(p=>p.pool!==unrelated.pool));
  assert.ok(events.some(e=>e.type==='candidates'&&e.groups.length));
  assert.equal((await store.adjacent(56,[inputToken],undefined,undefined,true)).length,2);
  await service.flush();
 }
});

test('fixed internal markets finish without directory, depth, source or subgraph work in EI and EO',async()=>{
 const fixed=(tokenIn:Pool['pool'],tokenOut:Pool['pool'])=>({...EMPTY_BOUNDARY,enabled:true,internalMarket:true,
   tokenIn,tokenOut,adapter:chain.deployment.contracts.GeniusCurveAdapter!,data:'0x01' as const});
 const wrapped=chain.profile.wrappedNative,other='0x2222222222222222222222222222222222222222';
 const variants=[
  {tokenIn:inputToken,tokenOut:outputToken,first:EMPTY_BOUNDARY,last:fixed(inputToken,outputToken),tokens:[inputToken,outputToken]},
  {tokenIn:outputToken,tokenOut:inputToken,first:fixed(outputToken,inputToken),last:EMPTY_BOUNDARY,tokens:[outputToken,inputToken]},
  {tokenIn:wrapped,tokenOut:outputToken,first:EMPTY_BOUNDARY,last:fixed(zero,outputToken),tokens:[wrapped,zero,outputToken]},
  {tokenIn:outputToken,tokenOut:wrapped,first:fixed(outputToken,zero),last:EMPTY_BOUNDARY,tokens:[outputToken,zero,wrapped]},
  {tokenIn:outputToken,tokenOut:other,first:fixed(outputToken,inputToken),last:fixed(inputToken,other),tokens:[outputToken,inputToken,other]},
 ] as const;
 for(const exactOutput of [false,true])for(const variant of variants){
  const calls={storage:0,depth:0,sources:0,background:0};
  class Store extends MemoryPoolStore{
   async adjacent(){calls.storage++;return [];}
   async byIdentity(){calls.storage++;return [];}
   async candidates(){calls.storage++;return undefined;}
  }
  const state={identify,seed(){},async read(){calls.depth++;return [];}} as unknown as PoolState;
  const service=new CandidateService(chain,state,new Store(),new SharedWork(),()=>{calls.sources++;return [];},undefined,()=>{calls.background++;});
  const events:CandidateStreamEvent[]=[],r={...request,...variant,exactOutput};
  await service.stream(r,e=>{events.push(e);},new AbortController().signal,true,new Promise(()=>{}));
  assert.deepEqual(calls,{storage:0,depth:0,sources:0,background:0});
  const groups=events.flatMap(e=>e.type==='candidates'?e.groups:[]);
  assert.equal(groups.length,1);assert.deepEqual(groups[0].group.currencies,variant.tokens);
  assert.equal(groups[0].group.nodes.length,variant.tokens.length-1);
  assert.deepEqual(events.at(-1),{version:1,requestId:r.requestId,sequence:2,type:'end',complete:true});
  if(variant.first.enabled&&variant.last.enabled){
   const limited:CandidateStreamEvent[]=[];
   await service.stream({...r,maxHops:1},e=>{limited.push(e);},new AbortController().signal);
   assert.equal(limited.length,1);assert.equal(limited[0].type,'end');
  }
 }
});

test('an internal market needing an ordinary bridge retains source and directory discovery',async()=>{
 let storage=0,sources=0,background=0;
 class Store extends MemoryPoolStore{async adjacent(){storage++;return [];}}
 const state={identify,seed(){},async read(){return [];}} as unknown as PoolState;
 const service=new CandidateService(chain,state,new Store(),new SharedWork(),()=>{sources++;return [];},undefined,()=>{background++;});
 const r:CandidateStreamRequest={...request,last:{...EMPTY_BOUNDARY,enabled:true,internalMarket:true,tokenIn:zero,tokenOut:outputToken,
   adapter:chain.deployment.contracts.GeniusCurveAdapter!,data:'0x01' as const}};
 const events:CandidateStreamEvent[]=[];
 await service.stream(r,e=>{events.push(e);},new AbortController().signal,true);
 assert.equal(storage,1);assert.equal(sources,1);assert.equal(background,1);
 assert.equal(events.flatMap(e=>e.type==='candidates'?e.groups:[]).length,0);
});

test('deferred Pancake pools survive an ended stream and the next EI/EO keeps the full candidate set',async()=>{
 for(const exactOutput of [false,true]){
  const factory=chain.profile.sources.v2Sources[1].factory;
  const extra={...direct,source:factory,pool:computeV2PoolAddress(factory,inputToken,outputToken,chain.profile.initCodeHashes[factory])};
  const pools=[direct,extra],result={pools:pools.map(hint),routes:[]};let finish!:()=>void,calls=0;
  const gate=new Promise<void>(r=>finish=r),store=new MemoryPoolStore(),work=new SharedWork();
  const state={identify,seed:()=>{},read:async(hints:SourcePool[],known:Pool[])=>identify(hints,known).map(pool=>({pool,snapshot,observedAt:Date.now()}))} as unknown as PoolState;
  const slow={id:'pancake',quota:'pancake',key:'late-pair',timeoutMs:20,backgroundTimeoutMs:1000,run:async()=>{calls++;await gate;return result;}};
  const service=new CandidateService(chain,state,store,work,()=>[slow]);
  const first:CandidateStreamEvent[]=[];await service.stream({...request,exactOutput},e=>{first.push(e);},new AbortController().signal,true);
  assert.ok(first.some(e=>e.type==='end'&&!e.complete));assert.equal(calls,1);const firstLength=first.length;
  finish();await new Promise<void>(r=>setImmediate(r));await service.flush();
  assert.equal(first.length,firstLength);const persisted=await store.byIdentity(56,pools);
  assert.equal(persisted.length,2);assert.ok(persisted.every(r=>r.observedAt===0&&!r.snapshot));
  const next:CandidateStreamEvent[]=[],baseline:CandidateStreamEvent[]=[];
  await service.stream({...request,exactOutput},e=>{next.push(e);},new AbortController().signal,true);
  const fresh=new CandidateService(chain,state,new MemoryPoolStore(),new SharedWork(),()=>[{...slow,run:async()=>result}]);
  await fresh.stream({...request,exactOutput},e=>{baseline.push(e);},new AbortController().signal,true);
  const groups=(events:CandidateStreamEvent[])=>[...new Set(events.flatMap(e=>e.type==='candidates'?e.groups.map(g=>g.id):[]))].sort();
  assert.ok(groups(next).length);assert.deepEqual(groups(next),groups(baseline));assert.equal(calls,1);
  assert.ok(next.some(e=>e.type==='end'&&e.complete));await sourceDiscovery(work).close();
 }
});
function depthResult(data:`0x${string}`,calls:string[]){
  const decoded=decodeFunctionData({abi:CANDIDATES_ABI,data});
  assert.equal(decoded.functionName,'readPoolPage');
  const [jobs,queries]=decoded.args as any;assert.equal(queries.length,0);
  for(const job of jobs)for(const id of job.ids)calls.push(BigInt(id).toString(16).padStart(40,'0'));
  return {data:encodeFunctionResult({abi:CANDIDATES_ABI,functionName:'readPoolPage',result:{
    identities:[],nextIdentity:0n,snapshots:{values:jobs.flatMap((job:any)=>job.ids.map(()=>({state:1,depth:1000000n,data:1000000n+(1000000n<<112n)}))),
      nextJob:BigInt(jobs.length),nextIndex:0n,done:true},
  }})};
}

test('same-round fast identities join a waiting source and share its depth RPC',async()=>{
  for(const exactOutput of [false,true]){
    let supplement!:(p:Pool[])=>void,finish!:()=>void,ready!:()=>void;
    const extra=new Promise<Pool[]>(r=>supplement=r),tail=new Promise<void>(r=>finish=r),found=new Promise<void>(r=>ready=r);
    const calls:string[]=[],state=new PoolState(chain,{call:async({data}:any)=>depthResult(data,calls)} as never),store=new MemoryPoolStore();
    const service=new CandidateService(chain,state,store,new SharedWork(),()=>[{id:'slow',quota:'slow',key:'slow',timeoutMs:5000,run:async()=>{await tail;return {pools:[hint(direct)],routes:[]};}}]);
    const events:CandidateStreamEvent[]=[];
    const running=service.stream({...request,exactOutput},e=>{events.push(e);if(e.type==='candidates'&&e.groups.length)ready();},new AbortController().signal,true,extra);
    supplement([direct]);
    try{await Promise.race([found,new Promise((_,reject)=>setTimeout(()=>reject(Error('FAST_POOL_WAITED_FOR_SOURCE')),1000).unref())]);}
    finally{finish();await running;await service.flush();}
    assert.equal(calls.length,1);assert.equal(events.filter(e=>e.type==='candidates').reduce((n,e)=>n+e.groups.length,0),1);
    const saved=await store.byIdentity(56,[direct]);assert.equal(saved.length,1);assert.equal(saved[0].pool.pool,direct.pool);
    assert.ok(saved[0].snapshot);assert.ok(saved[0].observedAt>0);
  }
});

test('an expired pool in the first database page refreshes before the directory tail or third parties',async()=>{
  for(const exactOutput of [false,true]){
    let release!:()=>void,ready!:()=>void;
    const tail=new Promise<void>(r=>release=r),first=new Promise<void>(r=>ready=r);
    class Store extends MemoryPoolStore{
      async adjacent(_chain:number,_tokens:readonly string[],onReady?:ReadyRows){
        const rows=[{pool:direct,snapshot,observedAt:1}];
        await onReady?.(rows);await tail;return rows;
      }
    }
    const calls:string[]=[],state=new PoolState(chain,{call:async({data}:any)=>depthResult(data,calls)} as never);
    const service=new CandidateService(chain,state,new Store(),new SharedWork(),()=>[]);
    const events:CandidateStreamEvent[]=[],running=service.stream({...request,exactOutput},e=>{
      events.push(e);if(e.type==='candidates'&&e.groups.length)ready();
    },new AbortController().signal);
    try{
      await Promise.race([first,new Promise((_,reject)=>setTimeout(()=>reject(Error('FIRST_PAGE_BLOCKED_BY_TAIL')),1000).unref())]);
      assert.equal(calls.length,1);assert.ok(!events.some(e=>e.type==='end'));
    }finally{release();await running;await service.flush();}
    assert.equal(calls.length,1);
  }
});

test('changes arriving during scope work are merged without losing later pools or recalculating duplicate pages',async()=>{
 const factory=chain.profile.sources.v2Sources[1].factory;
 const extra={...direct,source:factory,pool:computeV2PoolAddress(factory,inputToken,outputToken,chain.profile.initCodeHashes[factory])};
 let started!:()=>void,release!:()=>void;
 const computing=new Promise<void>(r=>started=r),gate=new Promise<void>(r=>release=r);
 const scopes:Pool[][]=[],calls:string[]=[];
 const computer:CandidateComputer={
   async compute(_key,task){return computeGroups(task);},
   async scope(_key,task){
     scopes.push(task.known);
     if(scopes.length===1){started();await gate;}
     return connectionScope(task.input,task.hints,task.known,chain);
   },
 };
 class Store extends MemoryPoolStore{
   async adjacent(_chain:number,_tokens:readonly string[],ready?:ReadyRows){
     const rows=[{pool:direct,snapshot,observedAt:Date.now()}];
     await ready?.(rows);await computing;
     await ready?.(rows);await ready?.(rows); // Same cached page must not rebuild the graph.
     const late=[{pool:extra,observedAt:0}];await ready?.(late);
     release();return [...rows,...late];
   }
 }
 const state=new PoolState(chain,{call:async({data}:any)=>depthResult(data,calls)} as never);
 const service=new CandidateService(chain,state,new Store(),new SharedWork(),()=>[],undefined,undefined,computer);
 const events:CandidateStreamEvent[]=[];
 await service.stream(request,e=>events.push(e),new AbortController().signal);
 assert.equal(scopes.length,2);assert.equal(scopes[0].length,1);assert.equal(scopes[1].length,2);
 assert.deepEqual(calls,[extra.pool.slice(2).toLowerCase()]);
 const received=new Set(events.flatMap(e=>e.type==='candidates'?e.pools.map(p=>p.pool.toLowerCase()):[]));
 assert.ok(received.has(direct.pool.toLowerCase()));assert.ok(received.has(extra.pool.toLowerCase()));
 assert.equal(events.at(-1)?.type,'end');await service.flush();
});

test('successful source cache is shared until five seconds and refreshes at the boundary',async t=>{
 let now=100000,calls=0;t.mock.method(Date,'now',()=>now);
 const state=new PoolState(chain,{call:async()=>{throw Error('UNEXPECTED_RPC');}} as never);
 const service=new CandidateService(chain,state,new MemoryPoolStore(),new SharedWork(),()=>[
   {id:'test',key:'same',quota:'test',timeoutMs:1000,run:async()=>{calls++;return {pools:[],routes:[]};}},
 ]);
 const run=()=>service.stream(request,()=>{},new AbortController().signal);
 await Promise.all([run(),run()]);assert.equal(calls,1);
 now+=4999;await run();assert.equal(calls,1);
 now++;await run();assert.equal(calls,2);
});

test('new identities preserve a ready calculation but a replaced depth invalidates its stale result',async()=>{
  for(const changedDepth of [false,true]){
    let started!:()=>void,finish!:()=>void,updated!:()=>void,release!:()=>void,ready!:()=>void;
    const computing=new Promise<void>(r=>started=r),calculated=new Promise<void>(r=>finish=r);
    const merged=new Promise<void>(r=>updated=r),tail=new Promise<void>(r=>release=r),first=new Promise<void>(r=>ready=r);
    const observedAt=Date.now()-100,initial={pool:direct,snapshot,observedAt};
    const isolated=makePool('0x2222222222222222222222222222222222222222','0x3333333333333333333333333333333333333333');
    const replacement=changedDepth?{pool:direct,snapshot:{...snapshot,reserve0:2000000n},observedAt:observedAt+1}:{pool:isolated,observedAt:0};
    class Store extends MemoryPoolStore{
      async adjacent(_chain:number,_tokens:readonly string[],onReady?:ReadyRows){
        await onReady?.([initial]);await computing;await onReady?.([replacement]);
        finish();updated();await tail;return [initial,replacement];
      }
    }
    let calls=0;
    const computer:CandidateComputer={async compute(_key,task){
      if(++calls===1){started();await calculated;}else await tail;
      return computeGroups(task);
    }};
    const state=new PoolState(chain,{call:async()=>{throw Error('READY_DEPTH_MUST_NOT_CALL_RPC');}} as never);
    const service=new CandidateService(chain,state,new Store(),new SharedWork(),()=>[],undefined,undefined,computer);
    const events:CandidateStreamEvent[]=[],running=service.stream(request,e=>{
      events.push(e);if(e.type==='candidates'&&e.groups.length)ready();
    },new AbortController().signal);
    try{
      await merged;
      if(changedDepth){
        await new Promise<void>(r=>setImmediate(r));
        assert.ok(!events.some(e=>e.type==='candidates'&&e.groups.length));
      }else{
        await Promise.race([first,new Promise((_,reject)=>setTimeout(()=>reject(Error('READY_GRAPH_DISCARDED')),1000).unref())]);
        assert.ok(!events.some(e=>e.type==='end'));
      }
    }finally{release();await running;await service.flush();}
    assert.ok(events.some(e=>e.type==='candidates'&&e.groups.length));
  }
});

test('known graduated and connecting pools quote before third parties in EI/EO, reading only missing depth',async()=>{
  for(const exactOutput of [false,true])for(const missing of [false,true]){
    const bridge=makePool(inputToken,chain.profile.wrappedNative),graduated=makePool(chain.profile.wrappedNative,outputToken);
    const rows=[bridge,...missing?[]:[graduated]].map(pool=>({pool,snapshot,observedAt:Date.now()}));
    const store=new MemoryPoolStore();await store.put(56,rows);
    const calls:string[]=[],state=new PoolState(chain,{call:async({data}:any)=>depthResult(data,calls)} as never);
    let release!:()=>void,ready!:()=>void;
    const gate=new Promise<void>(r=>release=r),first=new Promise<void>(r=>ready=r);
    const service=new CandidateService(chain,state,store,new SharedWork(),()=>[
      {id:'slow',quota:'slow',key:'discovery',timeoutMs:1000,run:async()=>{await gate;return {pools:[],routes:[]};}},
    ]);
    const events:CandidateStreamEvent[]=[],running=service.stream({...request,exactOutput,knownPools:[graduated]},e=>{
      events.push(e);if(e.type==='candidates'&&e.groups.length)ready();
    },new AbortController().signal);
    try{
      await first;assert.ok(!events.some(e=>e.type==='end'));
      assert.deepEqual(calls,missing?[graduated.pool.slice(2).toLowerCase()]:[]);
      const firstBatch=events.find(e=>e.type==='candidates')!;
      assert.equal(firstBatch.type==='candidates'&&firstBatch.pools.length,2);
    }finally{release();await running;await service.flush();}
  }
});

test('third-party depth already in flight never blocks a complete cached route, and late pools survive',async()=>{
  for(const exactOutput of [false,true]){
    const factory=chain.profile.sources.v2Sources[1].factory;
    const extra={...direct,source:factory,pool:computeV2PoolAddress(factory,inputToken,outputToken,chain.profile.initCodeHashes[factory])};
    let started!:()=>void,release!:()=>void,ready!:()=>void;
    const reading=new Promise<void>(r=>started=r),gate=new Promise<void>(r=>release=r),first=new Promise<void>(r=>ready=r);
    class Store extends MemoryPoolStore{
      async byIdentity(chainId:number,pools:readonly Pool[]){await reading;return super.byIdentity(chainId,pools);}
      async adjacent(chainId:number,tokens:readonly string[]){await reading;return super.adjacent(chainId,tokens);}
    }
    const store=new Store();await store.put(56,[{pool:direct,snapshot,observedAt:Date.now()}]);
    const calls:string[]=[],state=new PoolState(chain,{call:async({data}:any)=>{started();await gate;return depthResult(data,calls);}} as never);
    const service=new CandidateService(chain,state,store,new SharedWork(),()=>[
      {id:'early',quota:'early',key:'extra',timeoutMs:1000,run:async()=>({pools:[hint(extra)],routes:[]})},
    ]);
    const events:CandidateStreamEvent[]=[],running=service.stream({...request,exactOutput,knownPools:[direct]},e=>{
      events.push(e);if(e.type==='candidates'&&e.groups.length)ready();
    },new AbortController().signal);
    try{
      await first;assert.equal(calls.length,0);assert.ok(!events.some(e=>e.type==='end'));
    }finally{release();await running;await service.flush();}
    const pools=new Set(events.flatMap(e=>e.type==='candidates'?e.pools.map(p=>p.pool.toLowerCase()):[]));
    assert.ok(pools.has(direct.pool.toLowerCase()));assert.ok(pools.has(extra.pool.toLowerCase()));
    assert.equal(events.at(-1)?.type,'end');
  }
});

test('independent sources deliver before the slow source and amount changes reuse source work',async()=>{
  let finish!:()=>void,calls=0;const blocked=new Promise<void>(r=>finish=r),reports:string[]=[];
  const state={chain,seed(){},identify,valid(){return true;},async fees(){return {bps:0n,tokens:[],recipient:inputToken};},async read(hints:SourcePool[],pools:Pool[]){
    return hints.some(h=>h.id===direct.pool)||pools.some(p=>p.pool===direct.pool)?[{pool:direct,snapshot,observedAt:Date.now()}]:[];
  }} as unknown as PoolState;
  const service=new CandidateService(chain,state,new MemoryPoolStore(),new SharedWork(),()=>[
    {id:'fast',quota:'fast',key:'pair',timeoutMs:1000,run:async()=>{calls++;return {pools:[hint(direct)],routes:[]};}},
    {id:'slow',quota:'slow',key:'pair',timeoutMs:1000,run:async()=>{await blocked;throw Object.assign(Error('UPSTREAM_HTTP_429'),{status:429,retryAfter:'60'});}},
  ],code=>reports.push(code));
  const events:CandidateStreamEvent[]=[];let ready!:()=>void;const first=new Promise<void>(r=>ready=r);
  const run=service.stream(request,e=>{events.push(e);if(e.type==='candidates')ready();},new AbortController().signal);
  await first;assert.ok(!events.some(e=>e.type==='end'));finish();await run;
  const candidate=events.find(e=>e.type==='candidates');
  assert.equal(candidate?.type,'candidates');
  if(candidate?.type==='candidates'){
    assert.equal(candidate.poolStates?.length,candidate.pools.length);
    assert.deepEqual(candidate.poolStates?.[0].snapshot,snapshot);
    assert.ok(candidate.poolStates![0].observedAt<=Date.now());
  }
  assert.equal(events.filter(e=>e.type==='candidates').length,1);assert.equal(events.at(-1)?.type,'end');
  const again:CandidateStreamEvent[]=[];await service.stream({...request,amount:'2000',requestId:'two'},e=>again.push(e),new AbortController().signal);
  assert.equal(calls,1);assert.ok(reports.includes('SOURCE_COOLDOWN:slow'));
  assert.ok(again.some(e=>e.type==='end'&&!e.complete));
  assert.ok(again.some(e=>e.type==='candidates'));
});

test('upstream and assembled copies emit one route while preserving the later price snapshot',async()=>{
  for(const exactOutput of [false,true]){
    let release!:()=>void;const depth=new Promise<void>(resolve=>release=resolve);
    const state={chain,seed(){},identify,valid(){return true;},async read(){await depth;return [{pool:direct,snapshot,observedAt:Date.now()}];}} as unknown as PoolState;
    const routes:SourceRoute[]=[{tokens:[inputToken,outputToken],factories:[source],pools:[hint(direct)]}];
    const upstream=upstreamGroups({...request,exactOutput},routes,state).groups;
    assert.equal(upstream.length,1);assert.equal(upstream[0].expiresAt-upstream[0].observedAt,5000);
    const service=new CandidateService(chain,state,new MemoryPoolStore(),new SharedWork(),()=>[
      {id:'route-and-pool',quota:'test',key:'pair',timeoutMs:1000,run:async()=>({pools:[hint(direct)],
        routes})}
    ]);
    const events:CandidateStreamEvent[]=[];
    await service.stream({...request,exactOutput},e=>{events.push(e);if(e.type==='candidates')release();},new AbortController().signal);
    const batches=events.filter(e=>e.type==='candidates');
    assert.equal(batches.flatMap(e=>e.groups).length,1);
    assert.ok(batches.some(e=>!e.groups.length&&e.poolStates?.length===1));
    assert.deepEqual(events.map(e=>e.sequence),events.map((_,i)=>i+1));
    assert.equal(events.at(-1)?.type,'end');await service.flush();
  }
});

test('a ready upstream route is delivered while a directory calculation is still running',async()=>{
  for(const exactOutput of [false,true]){
    let started!:()=>void,release!:()=>void,ready!:()=>void;
    const calculating=new Promise<void>(r=>started=r),gate=new Promise<void>(r=>release=r),first=new Promise<void>(r=>ready=r);
    const store=new MemoryPoolStore();await store.put(56,[{pool:direct,snapshot,observedAt:Date.now()}]);
    const state=new PoolState(chain,{call:async()=>{throw Error('READY_DEPTH_MUST_NOT_CALL_RPC');}} as never);
    const routes:SourceRoute[]=[{tokens:[inputToken,outputToken],factories:[source],pools:[hint(direct)]}];
    const computer:CandidateComputer={async compute(_key,task){started();await gate;return computeGroups(task);}};
    const service=new CandidateService(chain,state,store,new SharedWork(),()=>[
      {id:'transit',quota:'transit',key:'ready-route',timeoutMs:2000,run:async()=>{
        await calculating;return {pools:[hint(direct)],routes};
      }},
    ],undefined,undefined,computer);
    const events:CandidateStreamEvent[]=[];
    const running=service.stream({...request,exactOutput},event=>{
      events.push(event);if(event.type==='candidates'&&event.groups.length)ready();
    },new AbortController().signal);
    try{
      await Promise.race([first,new Promise<never>((_,reject)=>setTimeout(()=>reject(Error('READY_ROUTE_WAITED_FOR_CALCULATION')),500).unref())]);
      assert.ok(!events.some(e=>e.type==='end'));
    }finally{release();await running;await service.flush();}
    assert.equal(events.flatMap(e=>e.type==='candidates'?e.groups:[]).length,1);
    assert.ok(events.some(e=>e.type==='candidates'&&e.poolStates?.length));
    assert.deepEqual(events.map(e=>e.sequence),events.map((_,i)=>i+1));
    assert.equal(events.at(-1)?.type,'end');
  }
});

test('independent ready routes respect one stream writer and retain both routes under backpressure',async()=>{
  let release!:()=>void,started!:()=>void,secondReady!:()=>void;
  const gate=new Promise<void>(r=>release=r),sending=new Promise<void>(r=>started=r),second=new Promise<void>(r=>secondReady=r);
  const factory=chain.profile.sources.v2Sources[1].factory;
  const alternative={...direct,source:factory,pool:computeV2PoolAddress(factory,inputToken,outputToken,chain.profile.initCodeHashes[factory])};
  const state={chain,seed(){},identify,valid(){return true;},async read(){return [];}} as unknown as PoolState;
  const route=(pool:Pool):SourceResult=>({pools:[],routes:[{tokens:[inputToken,outputToken],factories:[pool.source],pools:[hint(pool)]}]});
  const service=new CandidateService(chain,state,new MemoryPoolStore(),new SharedWork(),()=>[
    {id:'first',quota:'first',key:'one',timeoutMs:2000,run:async()=>route(direct)},
    {id:'second',quota:'second',key:'two',timeoutMs:2000,run:async()=>{await sending;secondReady();return route(alternative);}},
  ]);
  let writers=0;
  const events:CandidateStreamEvent[]=[];
  const running=service.stream(request,async event=>{
    assert.equal(++writers,1);events.push(event);
    if(events.length===1){started();await gate;}writers--;
  },new AbortController().signal);
  try{await second;await new Promise<void>(r=>setImmediate(r));assert.equal(events.length,1);}
  finally{release();await running;await service.flush();}
  assert.equal(events.flatMap(e=>e.type==='candidates'?e.groups:[]).length,2);
  assert.deepEqual(events.map(e=>e.sequence),[1,2,3]);assert.equal(events.at(-1)?.type,'end');
});

test('a changed amount reuses public pair routes immediately while refreshing its actual query',async()=>{
  let release!:()=>void,ready!:()=>void,started!:()=>void;
  const gate=new Promise<void>(r=>release=r),first=new Promise<void>(r=>ready=r),refresh=new Promise<void>(r=>started=r),amounts:string[]=[];
  const state={chain,seed(){},identify,valid(){return true;},async read(){return [];}} as unknown as PoolState;
  const routes:SourceRoute[]=[{tokens:[inputToken,outputToken],factories:[source],pools:[hint(direct)]}];
  const service=new CandidateService(chain,state,new MemoryPoolStore(),new SharedWork(),input=>[
    {id:'transit',quota:'transit',key:input.amount,timeoutMs:1000,run:async()=>{
      amounts.push(input.amount);if(input.amount!=='1000'){started();await gate;}return {pools:[hint(direct)],routes};
    }},
  ]);
  await service.stream(request,()=>{},new AbortController().signal);
  const events:CandidateStreamEvent[]=[];
  const running=service.stream({...request,amount:'10000'},e=>{events.push(e);if(e.type==='candidates'&&e.groups.length)ready();},new AbortController().signal);
  try{
    await first;await refresh;assert.deepEqual(amounts,['1000','10000']);assert.ok(!events.some(e=>e.type==='end'));
    assert.equal(events.flatMap(e=>e.type==='candidates'?e.groups:[]).length,1);
  }finally{release();await running;await service.flush();}
  assert.equal(events.at(-1)?.type,'end');
});

test('ready pool state does not wait for an unrelated slow Redis candidate result',async()=>{
  let release!:()=>void,ready!:()=>void;
  const gate=new Promise<void>(r=>release=r),first=new Promise<void>(r=>ready=r);
  class Store extends MemoryPoolStore{async candidates(_key:string){await gate;return undefined;}}
  const store=new Store();await store.put(56,[{pool:direct,snapshot,observedAt:Date.now()}]);
  const state=new PoolState(chain,{call:async()=>{throw Error('CACHED_DEPTH_MUST_NOT_CALL_RPC');}} as never);
  const service=new CandidateService(chain,state,store,new SharedWork(),()=>[]);
  const running=service.stream(request,e=>{if(e.type==='candidates'&&e.groups.length)ready();},new AbortController().signal);
  try{await first;await running;}finally{release();await service.flush();}
});

test('a later-page 429 preserves pools and cached earlier pages, and resumes only after Retry-After',async t=>{
  let now=100000,limited=true,parallelCalls=0;const reports:string[]=[];
  t.mock.method(Date,'now',()=>now);
  const pages:number[]=[];
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL)=>{
    const url=new URL(input instanceof Request?input.url:String(input));
    assert.equal(url.hostname,'api.geckoterminal.com');
    const page=Number(url.searchParams.get('page'));pages.push(page);
    if(page===2)return limited?new Response('',{status:429,headers:{'retry-after':'2'}}):Response.json({data:[],links:{next:null}});
    return Response.json({data:[{attributes:{address:direct.pool},relationships:{
      base_token:{data:{id:`bsc_${direct.key.currency0}`}},quote_token:{data:{id:`bsc_${direct.key.currency1}`}},dex:{data:{id:'pancakeswap_v2'}}
    }}],links:{next:limited?'page-2':null}});
  });
  const matches=(id:string)=>id.toLowerCase()===direct.pool.toLowerCase();
  const state={chain,seed(){},identify(hints:SourcePool[]){return hints.some(h=>matches(h.id))?[direct]:[];},valid(){return true;},
    async read(hints:SourcePool[],pools:Pool[]){return hints.some(h=>matches(h.id))||pools.some(p=>matches(p.pool))?[{pool:direct,snapshot,observedAt:now}]:[];}
  } as unknown as PoolState;
  // Different queries start together; a later 429 does not recall the other call.
  const service=new CandidateService(chain,state,new MemoryPoolStore(),new SharedWork(),input=>{
    const paged=candidateSources(input,chain).find(s=>s.id==='geckoterminal')!;
    return [paged,{id:'parallel',quota:paged.quota,key:'other-pair',timeoutMs:5000,run:async()=>{parallelCalls++;return {pools:[],routes:[]};}}];
  },code=>reports.push(code));
  const run=async(requestId:string)=>{
    const events:CandidateStreamEvent[]=[];
    await service.stream({...request,requestId},event=>events.push(event),new AbortController().signal);
    assert.ok(events.some(e=>e.type==='candidates'&&e.pools.some(p=>matches(p.pool))));
    return events;
  };
  const first=await run('partial');
  assert.deepEqual(pages,[1,2]);assert.equal(parallelCalls,1);
  assert.ok(reports.includes('SOURCE_RATE_LIMITED:geckoterminal'));
  assert.ok(first.some(e=>e.type==='end'&&!e.complete));
  now+=1999;
  const cached=await run('during-cooldown');
  assert.deepEqual(pages,[1,2]);assert.equal(parallelCalls,1);
  assert.ok(reports.includes('SOURCE_COOLDOWN:geckoterminal'));
  assert.ok(cached.some(e=>e.type==='end'&&!e.complete));
  now++;limited=false;
  const recovered=await run('recovered');
  assert.deepEqual(pages,[1,2,2]);assert.equal(parallelCalls,1);
  assert.ok(recovered.some(e=>e.type==='end'&&e.complete));
  await run('complete-cache');assert.deepEqual(pages,[1,2,2]);
  await service.flush();
});

test('identity reachability removes disconnected pairs but keeps all connected protocol options',()=>{
  const factory=chain.profile.sources.v2Sources[1].factory;
  const second={...direct,source:factory,pool:computeV2PoolAddress(factory,inputToken,outputToken,chain.profile.initCodeHashes[factory])},isolated=makePool('0x2222222222222222222222222222222222222222','0x3333333333333333333333333333333333333333');
  const scoped=connectionScope(request,[hint(direct),hint(isolated)], [direct,second,isolated],chain);
  assert.deepEqual(scoped.known,[direct,second]);assert.equal(scoped.hints.length,1);
});

test('identity reachability applies the native-only common corridor before any depth read',()=>{
  const common=chain.source.common.find(t=>t!==zero&&t.toLowerCase()!==inputToken&&t.toLowerCase()!==chain.profile.wrappedNative.toLowerCase())!;
  const native=chain.profile.wrappedNative;
  const rejected=makePool(inputToken,common),bridge=makePool(common,native),entry=makePool(inputToken,native),exit=makePool(native,outputToken);
  const scoped=connectionScope(request,[rejected,bridge,entry,exit].map(hint),[rejected,bridge,entry,exit],chain);
  assert.deepEqual(new Set(scoped.hints.map(p=>p.id)),new Set([entry.pool,exit.pool]));
});

test('missing state is excluded while initialized zero-L pools remain eligible for route-level fallback',()=>{
  for(const protocol of [1,2,4,5] as const){
    const pool:Pool={...direct,protocol,key:{...direct.key,hooks:outputToken}};
    assert.equal(eligible({pool,observedAt:1,snapshot:{...snapshot,state:0,depth:0n}},request),false);
    assert.equal(eligible({pool,observedAt:1,snapshot:{...snapshot,state:2,depth:0n}},request),true);
    assert.equal(eligible({pool,observedAt:1,snapshot:{...snapshot,state:3,depth:0n}},request),false);
  }
  assert.equal(eligible({pool:direct,observedAt:1,snapshot:{...snapshot,state:2,depth:0n,reserve0:0n}},request),false);
});

test('zero-L fallback waits for source completion and never adds a depth RPC',async()=>{
  for(const addLiquid of [false,true])for(const exactOutput of [false,true]){
    const factory=chain.profile.sources.v3Sources[0];
    const v3={...direct,pool:computeV3PoolAddress(factory.factory,inputToken,outputToken,500,chain.profile.initCodeHashes[factory.factory.toLowerCase()],factory.poolDeployer,factory.poolType),protocol:1,source:factory.factory,key:{...direct.key,fee:500}};
    const zeroState={...snapshot,state:2,depth:0n,sqrtPriceX96:1n<<96n};
    const row={pool:v3,snapshot:zeroState,observedAt:Date.now()};
    let release!:()=>void,reached!:()=>void,rpcCalls=0;
    const gate=new Promise<void>(r=>release=r),first=new Promise<void>(r=>reached=r);
    const state=new PoolState(chain,{call:async()=>{rpcCalls++;throw Error('UNEXPECTED_DEPTH_RPC');}} as never);
    state.seed([row]);const read=state.read.bind(state);
    state.read=(...args)=>{reached();return read(...args);};
    const store=new MemoryPoolStore();await store.put(56,[row]);
    const service=new CandidateService(chain,state,store,new SharedWork(),()=>[
      {id:'later',quota:'later',key:'pair',timeoutMs:1000,run:async()=>{await gate;if(addLiquid)state.seed([{pool:direct,snapshot,observedAt:Date.now()}]);return {pools:addLiquid?[hint(direct)]:[],routes:[]};}}
    ]);
    const events:CandidateStreamEvent[]=[];
    const running=service.stream({...request,exactOutput},e=>events.push(e),new AbortController().signal);
    await first;await new Promise<void>(resolve=>setImmediate(resolve));assert.equal(events.filter(e=>e.type==='candidates').length,0);
    release();await running;
    const candidates=events.flatMap(e=>e.type==='candidates'?e.groups:[]);
    assert.equal(candidates.length,1);assert.equal(candidates[0].legs.length,1);
    assert.equal(candidates[0].legs[0].protocol,addLiquid?0:1);
    assert.equal(rpcCalls,0); // Cached-state checks are not additional depth RPCs.
    assert.equal(events.at(-1)?.type,'end');await service.flush();
  }
});

test('Robinhood uses the static token profile without a browser token registry',()=>{
  const rh=candidateChain(4663);assert.equal(rh.source.common.length,3);assert.equal(rh.source.hot.length,44);
});

test('Transit preserves ordered complete paths and rejects a non-adjacent pool',()=>{
  const raw={data:{simulate:{data:{data:{routes:[{path_array:[inputToken,outputToken],pool_array:[direct.pool],factory_array:[source]}]}}}}};
  assert.equal(orderedTransitRoutes(raw,[hint(direct)]).length,1);
  assert.equal(orderedTransitRoutes(raw,[{...hint(direct),token1:zero}]).length,0);
});

test('incomplete source does not trigger identity reads or invent parent connections',async()=>{
  const parent='0x2222222222222222222222222222222222222222',end=makePool(outputToken,parent),bridge=makePool(inputToken,parent);
  let probes=0;
  const state={chain,seed(){},identify,valid(){return true;},async fees(){return {bps:0n,tokens:[],recipient:inputToken};},async read(hints:SourcePool[],pools:Pool[]){
    probes+=hints.length+pools.length;
    return [end,bridge].filter(p=>hints.some(h=>h.id===p.pool)||pools.some(q=>q.pool===p.pool)).map(pool=>({pool,snapshot,observedAt:Date.now()}));
  }} as unknown as PoolState;
  const service=new CandidateService(chain,state,new MemoryPoolStore(),new SharedWork(),()=>[
    {id:'address-only',quota:'one',key:'one',timeoutMs:1000,run:async()=>({pools:[{...hint(end),token0:undefined,token1:undefined}],routes:[]})}
  ]);
  const events:CandidateStreamEvent[]=[];await service.stream(request,e=>events.push(e),new AbortController().signal);
  const groups=events.flatMap(e=>e.type==='candidates'?e.groups:[]);
  assert.equal(groups.length,0);assert.equal(probes,0);
  assert.equal(events.at(-1)?.type,'end');
});

test('warm memory candidates arrive before a blocked database read and do not repeat pool writes',async()=>{
  let release!:()=>void,wait=false,writes=0;
  const gate=new Promise<void>(r=>release=r);
  class Store extends MemoryPoolStore{
    async adjacent(chainId:number,tokens:readonly string[]){if(wait)await gate;return super.adjacent(chainId,tokens);}
    async put(chainId:number,rows:any[]){writes++;return super.put(chainId,rows);}
  }
  const row={pool:direct,snapshot,observedAt:Date.now()},store=new Store();await store.put(56,[row]);
  const state={chain,seed(){},identify,valid(){return true;},async fees(){return {bps:0n,tokens:[],recipient:inputToken};},async read(){return [row];}} as unknown as PoolState;
  const service=new CandidateService(chain,state,store,new SharedWork(),()=>[]);
  await service.stream(request,()=>{},new AbortController().signal);const before=writes;wait=true;
  let ready!:()=>void;const first=new Promise<void>(r=>ready=r),events:CandidateStreamEvent[]=[];
  const running=service.stream({...request,requestId:'warm'},e=>{events.push(e);if(e.type==='candidates')ready();},new AbortController().signal);
  await first;assert.ok(!events.some(e=>e.type==='end'));release();await running;assert.equal(writes,before);
});

for(const compact of [false,true])test(`HTTP stream exposes equivalent quote inputs and keeps source failures private (compact=${compact})`,async()=>{
  const reports:string[]=[],cached:CandidateGroup[]=[];
  class Store extends MemoryPoolStore{
    async saveCandidates(key:string,groups:CandidateGroup[],ttlMs:number){cached.push(...groups);await super.saveCandidates(key,groups,ttlMs);}
  }
  const state={chain,seed(){},identify,valid(){return true;},async fees(){return {bps:0n,tokens:[],recipient:inputToken};},async read(){return [{pool:direct,snapshot,observedAt:Date.now()}];}} as unknown as PoolState;
  const service=new CandidateService(chain,state,new Store(),new SharedWork(),()=>[
    {id:'unavailable',quota:'unavailable',key:'pair',timeoutMs:1000,run:async()=>{throw Error('private upstream failure details');}}
  ],code=>reports.push(code)),app=candidateApp(()=>service,undefined,true);
  try{
    const response=await app.inject({method:'POST',url:'/internal/benchmark/candidates',headers:{'content-type':'application/json',...(compact?{accept:CANDIDATE_COMPACT_MEDIA}:{})},payload:stringifyCandidates(request)});
    assert.equal(response.statusCode,200);assert.match(response.headers['content-type'] as string,/application\/x-ndjson/);
    const wire=response.body.trim().split('\n').map(parseCandidates);
    assert.ok(wire.every((e:any)=>e.version===(compact?2:1)));
    const events=(compact?wire.map(candidateWireDecoder() as any):wire) as CandidateStreamEvent[];
    assert.deepEqual(events.map(e=>e.sequence),events.map((_,i)=>i+1));assert.equal(events.at(-1)?.type,'end');
    const groups=events.flatMap(e=>e.type==='candidates'?e.groups:[]);assert.ok(groups.length>0);assert.equal(typeof groups[0].group.roots[0],'bigint');
    assert.deepEqual(packCandidateGroups(groups),packCandidateGroups(cached)); // Wire trimming must preserve the exact contract input.
    for(const event of events){
      assert.deepEqual(Object.keys(event).sort(),(event.type==='candidates'?
        ['type','version','requestId','sequence','groups','pools','poolStates']:['type','version','requestId','sequence','complete']).sort());
      if(event.type==='candidates')for(const g of event.groups)assert.deepEqual(Object.keys(g).sort(),['id','revision','legs','group'].sort());
    }
    assert.deepEqual(events.at(-1),{type:'end',complete:false,version:1,requestId:request.requestId,sequence:events.length});
    assert.deepEqual(reports,['SOURCE_FAILED:unavailable']);assert.doesNotMatch(response.body,/private upstream|unavailable|SOURCE_FAILED/);
  }finally{await app.close();}
});

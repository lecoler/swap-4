import test from 'node:test';
import assert from 'node:assert/strict';
import type { Address } from 'viem';
import { buildGroups,allowedSequence } from '../routes';
import { fixedFeeModel,formulaAmount,hookRuleKey,referenceAmounts } from '../formula';
import { createRouteEdges } from '../../../src/ecosystems/evm/domains/swap-aggregator/route-enumeration';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import type { Candidates,Pool,PoolSnapshot } from '../../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { CandidateStreamRequest } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
const a=(n:number)=>`0x${n.toString(16).padStart(40,'0')}` as Address;
const snap=(depth=1000000n):PoolSnapshot=>({state:1,depth,reserve0:depth,reserve1:depth,sqrtPriceX96:1n<<96n,tick:0,lpFee:500,protocolFee:0});
const pool=(id:number,protocol=2,fee=500,hooks=a(0)):Pool=>({protocol,source:a(9),reader:a(9),pool:protocol===2?a(0):a(id),sourceIndex:0n,key:{currency0:a(1),currency1:a(2),fee,tickSpacing:id,hooks}});
function setup(pools:Pool[],snapshots:PoolSnapshot[]){
 const c:Candidates={tokenIn:a(1),tokenOut:a(2),wrappedNative:a(8),maxHops:4n,first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,pools,snapshots,depths:snapshots.map(s=>s.depth),depthStates:snapshots.map(s=>s.state),currencies:[],commonTokens:[a(2),a(8)],hasRoute:true,discoveryComplete:true,liquidityFiltered:false,failures:[]};
 const input:CandidateStreamRequest={version:1,requestId:'test',chainId:56,tokenIn:c.tokenIn,tokenOut:c.tokenOut,amount:'1000',exactOutput:false,maxHops:4,context:{recipient:a(99),finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0},first:c.first,last:c.last,knownPools:[],children:[],tokenDecimals:{}};
 const bindings=pools.map(()=>({adapter:a(10),forwardHookData:'0x' as const,reverseHookData:'0x' as const,forwardContext:'0x' as const,reverseContext:'0x' as const}));
 return {c,input,request:{candidates:c,bindings,amount:1000n,largestPoolIds:[],depthFiltered:true,context:input.context}};
}

test('EI/EO prefer complete liquid paths over zero-L V3, V4 hooks and Infinity options',()=>{
 const zero={...snap(0n),state:2},target=a(2),via=a(8);
 const options=[pool(1,1),pool(2,2,0x800000,a(0x80)),pool(3,4),pool(4,5)].map(p=>p.protocol<4?p:{...p,
  infinityKey:{currency0:a(1),currency1:target,hooks:a(0),poolManager:a(9),fee:500,parameters:`0x${'00'.repeat(31)}02` as `0x${string}`}});
 const entry={...pool(5,1),key:{...pool(5,1).key,currency1:via}},exit={...pool(6,1),key:{...pool(6,1).key,currency0:via}};
 const x=setup([...options,entry,exit],[zero,zero,zero,zero,snap(),snap()]);
 for(const eo of [false,true]){x.input.exactOutput=eo;
  const groups=buildGroups(x.request,x.c,x.input,{},1,100);
  assert.equal(groups.length,1);assert.deepEqual(groups[0].group.currencies,[a(1),via,target]);
  assert.equal(groups[0].legs.length,2);
 }
});

test('zero-L is a fallback only when no complete legal liquid sequence survives',()=>{
 const zero={...snap(0n),state:2};
 const deadEnd={...pool(3,1),key:{...pool(3,1).key,currency1:a(7)}};
 const x=setup([pool(1,2,0x800000,a(0x80)),deadEnd],[zero,snap()]);
 for(const eo of [false,true]){x.input.exactOutput=eo;
  const waiting=buildGroups(x.request,x.c,x.input,{},1,100,{},false);
  assert.equal(waiting.length,0);
  const fallback=buildGroups(x.request,x.c,x.input,{},1,100);
  assert.equal(fallback.length,1);assert.equal(fallback[0].legs.length,1);
  assert.deepEqual(fallback[0].group.currencies,[a(1),a(2)]);
 }
});

test('same-pair zero-L alternatives never enter formulas when a liquid route exists; fixed pools still constrain fallback',()=>{
 const x=setup([pool(1,1),pool(2,2,0x800000,a(0x80))],[snap(),{...snap(0n),state:2}]);
 for(const eo of [false,true]){x.input.exactOutput=eo;
  const liquid=buildGroups(x.request,x.c,x.input,{},1,100);
  assert.equal(liquid[0].legs.length,1);assert.equal(liquid[0].legs[0].protocol,1);
  x.c.last={...EMPTY_BOUNDARY,enabled:true,tokenIn:a(1),tokenOut:a(2),pool:x.c.pools[1]};
  const fixed=buildGroups(x.request,x.c,x.input,{},1,100);
  assert.equal(fixed[0].legs.length,1);assert.equal(fixed[0].legs[0].protocol,2);
  x.c.last=EMPTY_BOUNDARY;
 }
});
test('V4 fees compete together, ties select one stable winner and custom hooks stay for real quotes',()=>{
 const x=setup([pool(1),pool(2),pool(3),pool(4,2,500,a(77)),pool(5,2,3000)],[snap(10000n),snap(),snap(),snap(),{...snap(),lpFee:3000}]);
 for(const eo of [false,true]){x.input.exactOutput=eo;const g=buildGroups(x.request,x.c,x.input,{},1,100)[0];assert.equal(g.legs.length,2);assert.equal(g.group.roots.length,2);
   const reversed=setup([...x.c.pools].reverse(),[...x.c.snapshots!].reverse());reversed.input.exactOutput=eo;
   assert.deepEqual(buildGroups(reversed.request,reversed.c,reversed.input,{},1,100)[0].legs.map(l=>l.data).sort(),g.legs.map(l=>l.data).sort());
 }
});
test('V3 keeps the better formula result without a separate lowest-fee quota',()=>{
 const x=setup([pool(1,1,100),pool(2,1,500),pool(3,1,3000)],[snap(2000n),snap(20000n),snap(1000000n)]);
 for(const eo of [false,true]){x.input.exactOutput=eo;const legs=buildGroups(x.request,x.c,x.input,{},1,100)[0].legs;
   assert.equal(legs.length,1);assert.equal(legs[0].data,createRouteEdges(x.request).find(e=>e.poolIndex===2&&e.leg.tokenIn===a(1))!.leg.data);
 }
});

test('execution-aware groups retain every formula alternative for EI/EO without changing the old endpoint',()=>{
 const x=setup([pool(1,0),pool(2,1,500),pool(3,2,100),pool(4,2,500,a(77))],[snap(),snap(),snap(),snap()]);
 for(const eo of [false,true]){
  x.input.exactOutput=eo;
  const old=buildGroups(x.request,x.c,x.input,{[a(9)]:2500},1,100);
  const all=buildGroups(x.request,x.c,x.input,{[a(9)]:2500},1,100,{},true,()=>{},true);
  assert.equal(all.length,old.length);assert.equal(all[0].legs.length,4);
  assert.ok(old[0].legs.every(l=>all[0].legs.some(p=>p.adapter===l.adapter&&p.data===l.data)));
 }
});

test('V2/V3/V4 share one pair winner for EI/EO, and a larger amount may change it',()=>{
 const unit=10n**18n,x=setup([pool(1,0),pool(2,1,500),pool(3,2,100)],
   [snap(1000000n*unit),snap(100000n*unit),snap(10000n*unit)]),fees={[a(9)]:2500};
 for(const eo of [false,true]){
   x.input.exactOutput=eo;
   for(const [amount,protocol] of [['100',1],['1000',0]] as const){
     x.input.amount=(BigInt(amount)*unit).toString();
     const legs=buildGroups(x.request,x.c,x.input,fees,1,100)[0].legs;
     assert.equal(legs.length,1);assert.equal(legs[0].protocol,protocol);
   }
 }
});

test('transfer contexts retain unmodelled alternatives and repeated delivery keeps the candidate revision',()=>{
 const x=setup([pool(1),pool(2)],[snap(1000n),snap()]);
 x.input.context.finalTransferBps=100;
 const build=(at:number)=>buildGroups(x.request,x.c,x.input,{},at,at+100)[0];
 const first=build(1),second=build(2);assert.equal(first.legs.length,2);assert.equal(first.revision,second.revision);
});
test('common corridor allows direct or native/wrapped bridges, never another common intermediate',()=>{
 const {c}=setup([],[]);c.tokenIn=a(2);c.tokenOut=a(4);c.commonTokens=[a(2),a(3),a(4)];
 for(const path of [[a(2),a(4)],[a(2),a(0),a(4)],[a(2),a(8),a(4)],[a(2),a(0),a(8),a(4)]]){
   assert.equal(allowedSequence(path,c,true),true);
   assert.equal(allowedSequence([...path].reverse(),{...c,tokenIn:c.tokenOut,tokenOut:c.tokenIn},true),true);
 }
 for(const path of [[a(2),a(3),a(4)],[a(2),a(7),a(4)],[a(2),a(3),a(8),a(4)],
   [a(2),a(8),a(3),a(4)],[a(2),a(0),a(3),a(8),a(4)],[a(2),a(3),a(2),a(4)]])
   assert.equal(allowedSequence(path,c,true),false);
 assert.equal(allowedSequence([a(2),a(3)],c,false),true); // could finish at an ordinary endpoint next
 assert.equal(allowedSequence([a(2),a(3),a(8)],c,false),false);
 assert.equal(allowedSequence([a(2),a(0),a(99),a(4)],{...c,wrappedNative:a(99)},true),true);
 assert.equal(allowedSequence([a(2),a(8),a(4)],{...c,wrappedNative:a(99)},true),false);
 // A fixed market edge is not part of the ordinary common-token corridor.
 const fixed={...c,first:{...EMPTY_BOUNDARY,enabled:true,tokenIn:a(2),tokenOut:a(3)}};
 assert.equal(allowedSequence([a(2),a(3),a(0),a(4)],fixed,true),true);
 const fixedLast={...c,last:{...EMPTY_BOUNDARY,enabled:true,tokenIn:a(3),tokenOut:a(4)}};
 assert.equal(allowedSequence([a(2),a(0),a(3),a(4)],fixedLast,true),true);
 assert.equal(allowedSequence([a(2),a(0),a(3),a(4)],fixedLast,false),true); // traversal checks the completed prefix before visiting its endpoint
});
test('fixed internal edges survive missing ordinary depth in both directions',()=>{
 const {c,input,request}=setup([],[]);c.first={...EMPTY_BOUNDARY,enabled:true,internalMarket:true,tokenIn:a(1),tokenOut:a(2),adapter:a(10),data:'0x1234'};input.first=c.first;
 for(const eo of [false,true]){input.exactOutput=eo;const g=buildGroups(request,c,input,{},1,100);assert.equal(g.length,1);assert.equal(g[0].legs[0].data,'0x1234');assert.equal(g[0].legs[0].protocol,3);}
});

test('fixed-fee hooks with known swap rules join EI/EO formula groups; dynamic and custom settlement stay quoteable',()=>{
 const passive=pool(2,2,500,a(0x2000)),callback=pool(3,2,500,a(0x80)),dynamic=pool(4,2,0x800000,a(0x80));
 assert.equal(fixedFeeModel(passive),true);assert.equal(fixedFeeModel(callback),false);
 const rules={[hookRuleKey(callback)]:'pool-fee-only' as const,[hookRuleKey(dynamic)]:'pool-fee-only' as const};
 assert.equal(fixedFeeModel(callback,rules),true);assert.equal(fixedFeeModel(dynamic,rules),false);
 assert.equal(fixedFeeModel(pool(5,2,500,a(0x2888))),false);
 const x=setup([pool(1),passive,callback,dynamic],[snap(),snap(5000n),snap(5000n),snap()]);
 for(const eo of [false,true]){x.input.exactOutput=eo;
   const g=buildGroups(x.request,x.c,x.input,{},1,100,rules)[0];
   assert.equal(g.legs.length,2); // normal formula winner + dynamic-fee fallback
 }
});

test('Infinity CL uses fixed fee and its directional protocol fee without treating Bin as CL',()=>{
 const cl={...pool(1,4,500),infinityKey:{currency0:a(1),currency1:a(2),hooks:a(0x2000),poolManager:a(9),fee:500,parameters:'0x'+'00'.repeat(31)+'02' as `0x${string}`}};
 cl.key.hooks=cl.infinityKey.hooks;
 assert.equal(fixedFeeModel(cl),true);
 for(const eo of [false,true]){
   const result=formulaAmount(cl,{...snap(),protocolFee:2000},a(1),1000n,eo);
   assert.equal(result,formulaAmount({...cl,protocol:1,key:{...cl.key,fee:2499}},snap(),a(1),1000n,eo));
   assert.equal(formulaAmount({...cl,protocol:5},snap(),a(1),1000n,eo),undefined);
 }
});

test('spot references preserve raw currency units for EI/EO, without fees or execution-path output propagation',()=>{
 const v2=pool(1,0),cl={...pool(2,1),key:{...pool(2,1).key,currency0:a(2),currency1:a(3)}};
 const x=setup([v2,cl],[{...snap(),reserve0:1000n*10n**6n,reserve1:2000n*10n**18n},{...snap(10n**24n),sqrtPriceX96:2n<<96n}]);
 x.c.tokenOut=a(3);x.input.tokenOut=a(3);
 const edges=createRouteEdges(x.request),forward=referenceAmounts(x.c,edges,10n**6n,false),reverse=referenceAmounts(x.c,edges,8n*10n**18n,true);
 assert.equal(forward.get(a(2)),2n*10n**18n);assert.equal(forward.get(a(3)),8n*10n**18n);
 assert.equal(reverse.get(a(1)),10n**6n);assert.equal(reverse.get(a(2)),2n*10n**18n);
 const before=[...forward].sort();
 x.c.snapshots=[{...x.c.snapshots![0],reserve0:10n**6n,reserve1:2n*10n**18n},x.c.snapshots![1]];
 x.c.pools[1].key.fee=10000; // actual output changes; nominal spot reference does not
 assert.deepEqual([...referenceAmounts(x.c,[...edges].reverse(),10n**6n,false)].sort(),before);
});

test('a pair is filtered once with its common reference, independent of earlier option slippage',()=>{
 const last=(id:number)=>({...pool(id),key:{...pool(id).key,currency0:a(2),currency1:a(3)}});
 const x=setup([pool(1,2,500),pool(2,2,3000),last(3),last(4)],
  [snap(2000n),{...snap(),lpFee:3000},{...snap(10000n),sqrtPriceX96:(1n<<96n)*11n/10n},snap()]);
 x.c.tokenOut=a(3);x.input.tokenOut=a(3);x.c.commonTokens=[a(2),a(3)];
 for(const eo of [false,true]){x.input.exactOutput=eo;
  const groups=buildGroups(x.request,x.c,x.input,{},1,100);
  assert.equal(groups.length,1);
  const g=groups[0];assert.equal(g.legs.filter(l=>l.tokenIn===a(2)).length,1);
  assert.equal(g.legs.filter(l=>l.tokenIn===a(1)).length,1);
 }
});

test('native-only common bridges remove one of four supplied sequences without expanding pool combinations',()=>{
 // U->A, U->N->A, U->W->N->A and U->C->N->A. W->N is a fixed wrap.
 const u=a(1),target=a(2),native=a(0),wrapped=a(8),common=a(3);
 const pairs=[[u,target],[u,native],[native,target],[u,wrapped],[u,common],[common,native]] as const;
 const pools=pairs.flatMap(([currency0,currency1],i)=>[0,1,2].filter(protocol=>protocol===2||currency0!==native&&currency1!==native).map(protocol=>{
   const p=pool(10+i*3+protocol,protocol,protocol===1?500:3000);return {...p,key:{...p.key,currency0,currency1}};
 }));
 const x=setup(pools,pools.map(()=>snap()));x.c.commonTokens=[u,common];
 x.c.pools.forEach((_,i)=>x.request.bindings[i].adapter=a(10+i));
 for(const eo of [false,true]){
   x.input.exactOutput=eo;
   const groups=buildGroups(x.request,x.c,x.input,{[a(9)]:2500},1,100);
   assert.equal(groups.length,3);
   assert.ok(groups.every(g=>!g.group.currencies.includes(common)));
   for(const {group} of groups){assert.equal(group.roots.length,1);assert.ok(group.nodes.every(n=>n.next.length<=1));}
 }
});

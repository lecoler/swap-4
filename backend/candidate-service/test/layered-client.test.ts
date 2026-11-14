import test from 'node:test';
import assert from 'node:assert/strict';
import { candidateChain } from '../chains';
import { searchLayered } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-client';
import { createRouteEdges } from '../../../src/ecosystems/evm/domains/swap-aggregator/route-enumeration';
import { AggregatorClient,bindCandidatePools } from '../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { computeV2PoolAddress,orderedTokens } from '../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import type { Candidates,Pool } from '../../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { LayeredCandidates } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { legIdentity } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { LayeredGraphCache } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-preparation';
import { QuoteQueue } from '../quote-queue';

const chain=candidateChain(56),a=chain.source.common[1],b=chain.source.common[2],zero='0x0000000000000000000000000000000000000000';
const context={recipient:a,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0};
function selection():LayeredCandidates{
  const [currency0,currency1]=orderedTokens(a,b);
  const pools:Pool[]=chain.profile.sources.v2Sources.slice(0,2).map(s=>({protocol:0,source:s.factory,reader:zero,sourceIndex:0n,
    pool:computeV2PoolAddress(s.factory,a,b,chain.profile.initCodeHashes[s.factory.toLowerCase()]),key:{currency0,currency1,fee:0,tickSpacing:0,hooks:zero}}));
  const c:Candidates={tokenIn:a,tokenOut:b,wrappedNative:chain.profile.wrappedNative,maxHops:4n,first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,
    pools,depths:[],depthStates:[],currencies:[],hasRoute:true,discoveryComplete:true,liquidityFiltered:false,failures:[]};
  const edges=createRouteEdges({candidates:c,bindings:bindCandidatePools(pools,chain.deployment,{context}),amount:1000n,largestPoolIds:[],depthFiltered:false,context})
    .filter(e=>e.leg.tokenIn.toLowerCase()===a.toLowerCase()&&e.leg.tokenOut.toLowerCase()===b.toLowerCase());
  return {...c,kind:'layered',sourcesComplete:true,groups:edges.map((e,i)=>({id:String(i),revision:'1',observedAt:1,expiresAt:2,legs:[e.leg],
    group:{currencies:[a,b],roots:[0n],nodes:[{leg:0n,next:[]}]}}))};
}

test('EI/EO cursor continues unprocessed groups; EO rechecks only its incumbent route',async()=>{
  for(const eo of [false,true]){
    const candidates=selection(),calls:any[]=[];
    const client=new AggregatorClient({...chain.deployment,contracts:{...chain.deployment.contracts,LayeredPathQuoter:a}});
    client.call=(async(_to:any,_abi:any,_fn:any,args:any[],_account:any,_value:any,_gas:any,blockNumber:any)=>{
      const r=args[0],next=calls.length;calls.push({...r,memo:args[6],blockNumber});
      const winningGroup=next&&eo?1n:0n;
      return {status:0,evaluationComplete:next>0,nextGroup:next?BigInt(r.groups.length):1n,winningGroup,probes:1n,blockNumber:123n,memo:next?'0x':'0x1234',
        quote:{amountIn:eo?(next?90n:100n):1000n,amountOut:eo?1000n:(next?110n:100n),plan:{segments:[],fee:{}}},
        groups:r.groups.map((g:any)=>({valid:true,path:[g.nodes[0].leg],error:'0x'}))};
    }) as typeof client.call;
    const result=await searchLayered(client,candidates,1000n,eo,{context},()=>true);
    assert.equal(result.evaluationComplete,true);assert.equal(calls.length,2);
    assert.equal(calls[0].groups.length,2);assert.equal(calls[1].groups.length,eo?2:1);
    assert.equal(calls[1].groups.at(-1).nodes[0].leg,1n);
    assert.equal(calls[0].blockNumber,undefined);assert.equal(calls[1].blockNumber,123n);
    assert.equal(calls[0].memo,'0x');assert.equal(calls[1].memo,'0x1234');
    if(eo)assert.equal(calls[1].groups[0].nodes[0].leg,0n);
    assert.equal(eo?result.quote.amountIn:result.quote.amountOut,eo?90n:110n);
  }
});

test('an unfinished first group returns incomplete without an identical retry',async()=>{
  const client=new AggregatorClient({...chain.deployment,contracts:{...chain.deployment.contracts,LayeredPathQuoter:a}});let calls=0;
  client.call=(async()=>{calls++;return {status:3,evaluationComplete:false,nextGroup:0n,winningGroup:0n,quote:{},groups:[],memo:'0x',probes:0n};}) as typeof client.call;
  const result=await searchLayered(client,selection(),1000n,true,{context},()=>true);
  assert.equal(result.evaluationComplete,false);assert.equal(calls,1);
});

test('an unfinished group resumes only when its completed probes can be reused',async()=>{
  const client=new AggregatorClient({...chain.deployment,contracts:{...chain.deployment.contracts,LayeredPathQuoter:a}}),calls:any[]=[];
  client.call=(async(_to:any,_abi:any,_fn:any,args:any[],_account:any,_value:any,_gas:any,blockNumber:any)=>{
    const r=args[0],first=calls.length===0;calls.push({r,memo:args[6],blockNumber});
    return {status:first?3:0,evaluationComplete:!first,nextGroup:first?0n:BigInt(r.groups.length),winningGroup:0n,probes:first?1n:0n,memo:first?'0x1234':'0x',blockNumber:123n,
      quote:{amountIn:1000n,amountOut:100n,plan:{segments:[],fee:{}}},groups:r.groups.map((g:any)=>({valid:!first,path:[g.nodes[0].leg],error:'0x'}))};
  }) as typeof client.call;
  const c=selection(),q=await searchLayered(client,c,1000n,true,{context},()=>true);
  assert.equal(q.evaluationComplete,true);assert.equal(calls.length,2);
  assert.deepEqual(calls[1].r.groups,calls[0].r.groups);assert.equal(calls[1].memo,'0x1234');assert.equal(calls[1].blockNumber,123n);
  await searchLayered(client,c,2000n,true,{context},()=>true);
  assert.equal(calls[2].memo,'0x');assert.equal(calls[2].blockNumber,undefined);
});

test('private same-block memo preserves original time across batches and expires after five seconds',async()=>{
 const client=new AggregatorClient({...chain.deployment,contracts:{...chain.deployment.contracts,LayeredPathQuoter:a}}),calls:any[]=[];
 const session={memo:'0x' as `0x${string}`,observedAt:0,blockNumber:undefined as bigint|undefined};
 client.call=(async(_to:any,_abi:any,_fn:any,args:any[],_account:any,_value:any,_gas:any,blockNumber:any)=>{
  calls.push({memo:args[6],blockNumber});
  return {status:0,evaluationComplete:true,nextGroup:BigInt(args[0].groups.length),winningGroup:0n,probes:1n,memo:'0x1234',blockNumber:blockNumber??123n,
   quote:{amountIn:1000n,amountOut:100n,plan:{segments:[],feeNode:0n}},groups:args[0].groups.map((g:any)=>({valid:true,path:[g.nodes[0].leg],error:'0x'}))};
 }) as typeof client.call;
 const first=await searchLayered(client,selection(),1000n,false,{context,layeredSession:session},()=>true);
 const second=await searchLayered(client,selection(),1000n,false,{context,layeredSession:session},()=>true);
 assert.deepEqual(calls[1],{memo:'0x1234',blockNumber:123n});assert.equal(second.quotedAt,first.quotedAt);
 session.observedAt=Date.now()-5000;
 await searchLayered(client,selection(),1000n,false,{context,layeredSession:session},()=>true);
 assert.deepEqual(calls[2],{memo:'0x',blockNumber:undefined});
});

for(const eo of [false,true])test(`completed pages survive a later OOG without replaying completed groups: ${eo?'EO':'EI'}`,async()=>{
 const c=selection(),queue=new QuoteQueue(),completed:string[]=[],calls:number[][]=[];
 queue.add(c.groups);const job=queue.take()!;
 const client=new AggregatorClient({...chain.deployment,contracts:{...chain.deployment.contracts,LayeredPathQuoter:a}});
 client.call=(async(_to:any,_abi:any,_fn:any,args:any[])=>{
  const request=args[0],ids=request.groups.map((g:any)=>c.groups.findIndex(v=>legIdentity(v.legs[0])===legIdentity(request.legs[Number(g.nodes[0].leg)])));
  calls.push(ids);if(calls.length===2)throw Error('out of gas');
  const partial=calls.length===1;
  return {status:0,evaluationComplete:!partial,nextGroup:partial?1n:BigInt(request.groups.length),winningGroup:0n,probes:1n,memo:'0x1234',blockNumber:123n,
   quote:{amountIn:1000n,amountOut:100n,plan:{segments:[],feeNode:0n}},groups:request.groups.map((g:any)=>({valid:true,path:[g.nodes[0].leg],error:'0x'}))};
 }) as typeof client.call;
 const prepare={context,onLayeredPage:(p:any)=>{completed.push(...p.completed.map((g:any)=>g.id));queue.complete(p.completed);}};
 await assert.rejects(searchLayered(client,c,1000n,eo,prepare,()=>true),/out of gas/);
 assert.deepEqual(completed,['0']);
 assert.equal(queue.recover(job,Error('out of gas'),Date.now()+30000),'split');
 const next=queue.take()!;assert.deepEqual(next.groups.map(g=>g.id),['1']);assert.equal(next.parentId,job.id);
 await searchLayered(client,{...c,groups:next.groups},1000n,eo,prepare,()=>true);
 assert.deepEqual(completed,['0','1']);assert.deepEqual(calls.at(-1),[1]);assert.equal(queue.waiting,false);assert.equal(queue.failed.size,0);
});

test('prepared identities expire at five seconds and do not bypass pool, adapter or context validation',async t=>{
 t.mock.timers.enable({apis:['Date']});
 const c=selection(),cache=new LayeredGraphCache(),prepare={context,layeredGraph:cache};
 const first=cache.get(c,chain.deployment,prepare);
 assert.equal(cache.get({...c,groups:[c.groups[1]]},chain.deployment,prepare),first);
 t.mock.timers.tick(4999);assert.equal(cache.get(c,chain.deployment,prepare),first);
 t.mock.timers.tick(1);assert.notEqual(cache.get(c,chain.deployment,prepare),first);
 const current=cache.get(c,chain.deployment,prepare);
 assert.notEqual(cache.get(c,chain.deployment,{...prepare,context:{...context,recipient:b}}),current);
 assert.throws(()=>cache.get({...c,pools:c.pools.map(p=>({...p,source:zero}))},chain.deployment,prepare),/SOURCE_UNSUPPORTED/);
 const client=new AggregatorClient({...chain.deployment,contracts:{...chain.deployment.contracts,LayeredPathQuoter:a}});
 client.call=async()=>{throw Error('RPC_MUST_NOT_RUN');};
 cache.get(c,client.deployment,prepare);
 const invalid={...c,groups:c.groups.map(g=>({...g,legs:g.legs.map(l=>({...l,adapter:b}))}))};
 await assert.rejects(searchLayered(client,invalid,1000n,false,prepare,()=>true),/CANDIDATE_LEG_UNSUPPORTED/);
});

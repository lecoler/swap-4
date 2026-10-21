import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeFunctionData, encodeFunctionResult, decodeAbiParameters } from 'viem';
import { candidateChain } from '../chains';
import { metricSources, parseMetricMetadata, parseMetricRoute } from '../metric';
import { SourceDiscovery } from '../discovery';
import { SharedWork } from '../work';
import { PoolState } from '../pool-state';
import { upstreamGroups } from '../upstream-routes';
import { connectionScope } from '../connection-scope';
import { formulaAmount } from '../formula';
import { buildGroups } from '../routes';
import { CandidateService } from '../service';
import { MemoryPoolStore } from '../storage';
import { bindCandidatePools } from '../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { historyLegs, historyWrites, validateHistoryRoute } from '../../../src/ecosystems/evm/domains/swap-aggregator/history-route';
import { aggregatorRoutePresentation } from '../../../src/ecosystems/evm/domains/swap-aggregator/route-details';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { METRIC_FACTORY, METRIC_READER_ABI, METRIC_HOP } from '../../../src/ecosystems/evm/domains/swap-aggregator/metric';
import type { CandidateStreamRequest } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { Candidates, RouteQuote } from '../../../src/ecosystems/evm/domains/swap-aggregator/types';
const zero='0x0000000000000000000000000000000000000000',a='0x55d398326f99059ff775485246999027b3197955',b='0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',p='0x720117a6d678ef37cf9792df051da87f5809d117',adapter='0x1111111111111111111111111111111111111111';
const metadata={data:[{chain:'BSC',contractVersion:'v1',poolFactoryAddress:METRIC_FACTORY,poolAddress:p,token0:a,token1:b,tvlFiat:1200000,analytics24h:{token0:{liquidityRaw:'1'},token1:{liquidityRaw:'2'}}}],nextOffset:null};
const input:CandidateStreamRequest={version:1,chainId:56,requestId:'metric',tokenIn:a,tokenOut:b,amount:'100',exactOutput:false,maxHops:4,first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,children:[],knownPools:[],tokenDecimals:{},context:{recipient:adapter,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}};
const fixture=(id=56)=>{const chain=candidateChain(id);chain.deployment={...chain.deployment,metric:{factory:METRIC_FACTORY,adapter}};return chain;};
const response=(eo=false)=>({tokenIn:a,tokenOut:b,tradeType:eo?'exact_out':'exact_in',amountIn:eo?'200':'100',amountOut:eo?'100':'50',routes:[{legs:[{poolAddress:p,tokenIn:a,tokenOut:b,zeroForOne:true,amountIn:eo?'200':'100',amountOut:eo?'100':'50'}]}]});
test('Metric is gated by each supported deployment; no upstream amounts or calldata become trusted quotes',()=>{
 const disabled=candidateChain(56);disabled.deployment={...disabled.deployment,metric:undefined};
 assert.deepEqual(metricSources(input,disabled),[]);
 const chain=fixture();assert.equal(metricSources(input,chain).length,2);
 for(const id of [1,56,4663])assert.equal(metricSources({...input,chainId:id},fixture(id)).length,2);
 for(const id of [8453,42161,196])assert.equal(metricSources({...input,chainId:id},fixture(id)).length,0);
 assert.notEqual(metricSources(input,fixture(1))[0].key,metricSources(input,fixture(56))[0].key);
 assert.notEqual(metricSources(input,fixture(1))[1].key,metricSources(input,fixture(56))[1].key);
 assert.equal(metricSources({...input,first:{...EMPTY_BOUNDARY,enabled:true}},chain).length,1);
 const pools=parseMetricMetadata(metadata,56);assert.equal(pools.length,1);assert.deepEqual(pools[0].observations.map(o=>o.metric),['usd']);
 assert.equal(parseMetricMetadata(metadata,1).length,0);
 assert.equal(parseMetricMetadata({...metadata,data:[{...metadata.data[0],chain:'ethereum'}]},1).length,1);
 assert.equal(parseMetricMetadata({...metadata,data:[{...metadata.data[0],chain:'Robinhood'}]},4663).length,1);
 assert.equal(parseMetricMetadata({...metadata,data:[{...metadata.data[0],poolFactoryAddress:zero}]},56).length,0);
 const r=parseMetricRoute({...response(),transaction:{data:'untrusted'}},{tokenIn:a,tokenOut:b,tradeType:'exact_in',amountIn:'100'});
 assert.equal(r.routes.length,1);assert.ok(!JSON.stringify(r).includes('untrusted'));
 assert.throws(()=>parseMetricRoute(response(),{tokenIn:b,tokenOut:a,tradeType:'exact_in',amountIn:'100'}));
});
test('clients without Metric support ignore shared cached Metric pools without RPC',async()=>{
 const chain=candidateChain(56,false),state=new PoolState(chain,{call:async()=>{throw Error('UNEXPECTED_RPC');}} as never);
 const store=new MemoryPoolStore();
 const enabledState=new PoolState(fixture(),{} as never),pool=enabledState.identify(parseMetricMetadata(metadata,56))[0];
 assert.ok(pool);await store.put(56,[{pool,observedAt:Date.now(),snapshot:{state:1,depth:100n,reserve0:100n,reserve1:100n,sqrtPriceX96:0n,tick:0,lpFee:0,protocolFee:0}}]);
 assert.deepEqual(metricSources(input,chain),[]);
 const service=new CandidateService(chain,state,store,new SharedWork(),()=>[]);
 const events:any[]=[];await service.stream(input,e=>{events.push(e);},new AbortController().signal);await service.flush();
 assert.equal(events.some(e=>e.type==='candidates'&&e.groups.length),false);
 assert.equal(events.at(-1)?.type,'end');
});
test('Metric pool identities survive scope, read once, reuse depth and enter EI/EO custom segments',async()=>{
 const chain=fixture(),hints=parseMetricMetadata(metadata,56);let calls=0;
 const state=new PoolState(chain,{call:async({data}:{data:`0x${string}`})=>{
  calls++;const request=decodeFunctionData({abi:METRIC_READER_ABI,data});assert.deepEqual(request.args[0].map(a=>a.toLowerCase()),[p]);
  return{data:encodeFunctionResult({abi:METRIC_READER_ABI,functionName:'readPools',result:[{valid:true,token0:b,token1:a,balance0:100000n,balance1:0n}]})};
 }} as never);
 const identities=state.identify(hints);assert.equal(connectionScope(input,hints,identities,chain).hints.length,1);
 const rows=await state.read(hints,[]);assert.equal(rows.length,1);await state.read(hints,[]);assert.equal(calls,1);
 assert.equal(rows[0].snapshot?.state,1,'one-sided Metric inventory can still pay the output token');
 assert.equal(rows[0].snapshot?.reserve0,0n);assert.equal(rows[0].snapshot?.reserve1,100000n);
 for(const reverse of [false,true]){
  const request:CandidateStreamRequest={...input,tokenIn:reverse?b:a,tokenOut:reverse?a:b};
  const c:Candidates={...request,wrappedNative:b,maxHops:4n,pools:rows.map(r=>r.pool),snapshots:rows.map(r=>r.snapshot!),depths:[1n],depthStates:[1],currencies:[a,b],commonTokens:[a,b],hasRoute:true,liquidityFiltered:false,discoveryComplete:true,failures:[]};
  const search={candidates:c,bindings:bindCandidatePools(c.pools,chain.deployment,{context:input.context}),amount:100n,context:input.context,depthFiltered:false,largestPoolIds:[]};
  assert.equal(buildGroups(search,c,request,{},Date.now(),Date.now()+1000,{},false).length,reverse?0:1);
 }
 assert.equal(formulaAmount(rows[0].pool,rows[0].snapshot,a,100n,false),undefined);
 for(const exactOutput of [false,true]){
  const r=parseMetricRoute(response(exactOutput),{tokenIn:a,tokenOut:b,tradeType:exactOutput?'exact_out':'exact_in',...(exactOutput?{amountOut:'100'}:{amountIn:'100'})});
  const groups=upstreamGroups({...input,exactOutput},r.routes,state).groups;assert.equal(groups.length,1);
  const leg=groups[0].legs[0];assert.equal(leg.adapter,adapter);assert.equal(leg.protocol,3);
  const [hop]=decodeAbiParameters(METRIC_HOP,leg.data);assert.equal(hop.pool.toLowerCase(),p);assert.equal(hop.extensionData,'0x');
  const plan:RouteQuote['plan']={segments:[{segment:{adapter,params:{tokens:[a,b],hopData:[leg.data],recipient:adapter,context:'0x'}},fundingAmount:100n,amountInMax:100n,amountOut:50n}],feeNode:0n};
  const saved=historyWrites('metric',historyLegs(plan,chain.deployment),Date.now())[0];validateHistoryRoute(saved.route,input,chain.deployment);
  const presentation=aggregatorRoutePresentation({plan,feeAmount:0n} as never,chain.deployment,`0x${'00'.repeat(32)}`,b);
  assert.equal(presentation.legs[0].protocolLabel,'Metric');assert.equal(presentation.legs[0].poolAddress?.toLowerCase(),p);
 }
});
test('Metric partial pagination preserves pools and enters shared 429 cooldown without retry',async(t)=>{
 let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{calls++;return calls===1?new Response(JSON.stringify({...metadata,nextOffset:500})):new Response('',{status:429,headers:{'retry-after':'60'}});});
 const source=metricSources(input,fixture())[0],work=new SharedWork(),discovery=new SourceDiscovery(work);
 const r=await discovery.read(source,1000,Date.now()+5000,'pair',()=>{});
 assert.equal(r.pools.length,1);assert.equal(r.complete,false);assert.equal(calls,2);
 await assert.rejects(()=>work.quota('metric',Date.now()+5000,async()=>{throw Error('MUST_NOT_REQUEST');}),/SOURCE_COOLDOWN/);
 assert.equal(calls,2);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeAbiParameters, parseAbiParameters, type Address } from 'viem';
import { historyLegs, historyWrites, historyPairKey, historyScope, validateHistoryRoute, HISTORY_ROUTE_MS } from '../../../src/ecosystems/evm/domains/swap-aggregator/history-route';
import { MemoryPoolStore } from '../storage';
import { candidateChain } from '../chains';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import type { CandidateStreamRequest } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { ExecutionPlan } from '../../../src/ecosystems/evm/domains/swap-aggregator/types';

const chain=candidateChain(56),dep=chain.deployment;
const [a,c,d,b]=[101,102,103,104].map(n=>`0x${n.toString(16).padStart(40,'0')}` as Address);
const adapter=dep.contracts.PancakeV2Adapter!,data=encodeAbiParameters(parseAbiParameters('address'),[a]);
const plan:ExecutionPlan={feeNode:1n,segments:[{segment:{adapter,params:{tokens:[a,c,d,b],hopData:[data,data,data],
  recipient:d,context:'0x1234'}},fundingAmount:1000n,amountInMax:1000n,amountOut:2000n}]};
const request=(tokenIn=a,tokenOut=b):CandidateStreamRequest=>({version:1,requestId:'test',chainId:56,tokenIn,tokenOut,amount:'1000',exactOutput:false,maxHops:4,
  context:{recipient:a,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0},first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,knownPools:[],tokenDecimals:{},children:[]});

test('stores all six forward intervals from a merged three-hop plan without user/amount/tax data',()=>{
  const legs=historyLegs(plan,dep),at=Date.now(),rows=historyWrites('scope',legs,at);
  assert.equal(rows.length,6);
  assert.deepEqual(rows.map(r=>r.route.legs.length).sort(),[1,1,1,2,2,3]);
  assert.ok(rows.some(r=>r.key===`${historyPairKey('scope',a,c)}:derived`));
  assert.ok(rows.some(r=>r.key===`${historyPairKey('scope',c,d)}:derived`));
  assert.ok(rows.some(r=>r.key===`${historyPairKey('scope',c,b)}:derived`));
  assert.ok(rows.some(r=>r.key===`${historyPairKey('scope',a,d)}:derived`));
  assert.equal(rows.filter(r=>r.key.endsWith(':direct')).length,1);
  for(const r of rows){assert.equal(r.route.expiresAt,at+HISTORY_ROUTE_MS);assert.ok(!JSON.stringify(r).match(/recipient|context|amountIn|amountOut|feeNode|1234/));}
});
test('seven-day TTL, late-write protection and direct-pair precedence do not depend on amount/account/EI-EO',async()=>{
  const store=new MemoryPoolStore(),scope=historyScope(dep),at=Date.now()-200;
  await store.saveHistorical(historyWrites(scope,historyLegs(plan,dep),at));
  const key=historyPairKey(scope,c,b),derived=(await store.historical(key))[1]!;
  const direct=[{...derived.legs[0],tokenOut:b}];
  await store.saveHistorical(historyWrites(scope,direct,at+100));
  await store.saveHistorical(historyWrites(scope,derived.legs,at));
  const entries=await store.historical(key);
  assert.deepEqual(entries[0]!.legs,direct);assert.equal(entries[0]!.observedAt,at+100);
  assert.equal(entries[1]!.expiresAt,at+HISTORY_ROUTE_MS);
  for(const exactOutput of [false,true])validateHistoryRoute(derived,{...request(c,b),amount:'9999999',exactOutput,account:d,context:{...request().context,recipient:b}},dep);
  // A browser clock slightly behind the server must not reject the quote stream.
  validateHistoryRoute({...derived,observedAt:at+5000,expiresAt:at+5000+HISTORY_ROUTE_MS},request(c,b),dep);
  assert.deepEqual(await store.historical(historyPairKey(scope,b,c)),[undefined,undefined]);
  assert.notEqual(historyScope({...dep,revision:'changed'}),scope);
  const expired={...derived,observedAt:Date.now()-HISTORY_ROUTE_MS-1,expiresAt:Date.now()-1};
  assert.throws(()=>validateHistoryRoute(expired,request(c,b),dep));
});
test('current fixed legs, children, wrap identity and hop limit gate a shared historical template',()=>{
  const route=historyWrites('x',historyLegs(plan,dep),Date.now()).find(r=>r.key.endsWith(':direct'))!.route;
  assert.throws(()=>validateHistoryRoute(route,{...request(),maxHops:2},dep));
  assert.throws(()=>validateHistoryRoute(route,{...request(),first:{...EMPTY_BOUNDARY,enabled:true,internalMarket:true,adapter,tokenIn:a,tokenOut:d,data}},dep));
  const factory=Object.entries(dep.sourceAdapters!).find(([,v])=>v.toLowerCase()===adapter.toLowerCase())![0] as Address;
  validateHistoryRoute(route,{...request(),children:[{token:a,factory,parents:[c]}]},dep);
  assert.throws(()=>validateHistoryRoute(route,{...request(),children:[{token:a,factory,parents:[b]}]},dep));
  assert.throws(()=>validateHistoryRoute({...route,legs:route.legs.map(l=>({...l,adapter:EMPTY_BOUNDARY.adapter}))},request(),dep));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { QuoteService } from '../quote-service';
import { candidateChain } from '../chains';
import { AggregatorClient } from '../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { encodeQuote, decodeQuote, type QuoteStreamEvent } from '../../../src/ecosystems/evm/domains/swap-aggregator/quote-wire';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import type { CandidateStreamRequest, CandidateStreamEvent, CandidateQuoteGroup } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { RouteQuote } from '../../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { CandidateService } from '../service';
import { rpcPriority } from '../work';
import { rpcSignal } from '../rpc';
import { candidateApp,validateRequest } from '../app';
import { stringifyCandidates } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { FastQuote } from '../fast-quote';
import { MemoryPoolStore } from '../storage';
import { historyLegs,historyWrites,historyPairKey,historyScope } from '../../../src/ecosystems/evm/domains/swap-aggregator/history-route';
import { encodeAbiParameters,parseAbiParameters } from 'viem';
import type { FailureDetails } from '../diagnostics';
import type { ProbeArtifacts } from '../probe-client';
import {ComputePool} from '../compute-pool';
import {workerGroupIdentity} from '../preparation';
const chain=candidateChain(56),a=chain.source.common[1],b=chain.source.common[2],zero=EMPTY_BOUNDARY.adapter;
const context={recipient:a,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0};
const input:CandidateStreamRequest={version:1,requestId:'round',chainId:56,tokenIn:a,tokenOut:b,amount:'1000',exactOutput:false,maxHops:4,
  context,first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,knownPools:[],tokenDecimals:{},children:[]};
test('public adapter configuration is read-only and fixed-leg mismatch has a dedicated error without a revision parameter',async()=>{
  let resolved=0;
  const app=candidateApp(()=>{resolved++;throw Error('UNEXPECTED');},()=>{resolved++;throw Error('UNEXPECTED');});
  try{
    const config=await app.inject({method:'GET',url:'/quote/config'});
    assert.equal(config.statusCode,200);assert.equal(config.headers['cache-control'],'no-store');assert.equal(resolved,0);
    const value=config.json();assert.equal(value.version,1);assert.equal(Object.keys(value.chains).length,7);
    assert.equal(value.chains[56].adapters.PancakeV2Adapter,chain.deployment.contracts.PancakeV2Adapter?.toLowerCase());
    assert.equal(value.chains[56].executor,chain.deployment.contracts.SwapExecutor);
    const outdated={...input,first:{...EMPTY_BOUNDARY,enabled:true,internalMarket:true,tokenIn:a,tokenOut:b,adapter:'0x1111111111111111111111111111111111111111'}};
    const rejected=await app.inject({method:'POST',url:'/v3/quote',headers:{'content-type':'application/json'},payload:stringifyCandidates(outdated)});
    assert.equal(rejected.statusCode,400);assert.equal(rejected.json().error,'QUOTE_ADAPTER_CONFIG_CHANGED');assert.equal(resolved,0);
    const malformed=await app.inject({method:'POST',url:'/v3/quote',headers:{'content-type':'application/json'},payload:'{}'});
    assert.equal(malformed.json().error,'INVALID_REQUEST_OR_CHAIN');
  }finally{await app.close();}
});
const group=(id:number):CandidateQuoteGroup=>({id:String(id),revision:'1',
  legs:[{tokenIn:a,tokenOut:b,adapter:zero,protocol:0,data:`0x${id.toString().padStart(2,'0')}`,context:'0x'}],
  group:{currencies:[a,b],roots:[0n],nodes:[{leg:0n,next:[]}]}});
const quote=(amount=200n):RouteQuote=>({amountIn:1000n,amountOut:amount,feeToken:a,feeAmount:0n,plan:{feeNode:(1n<<256n)-1n,
  segments:[{segment:{adapter:zero,params:{tokens:[a,b],hopData:['0x'],context:'0x',recipient:a}},fundingAmount:1000n,amountInMax:1000n,amountOut:amount}]}});
function deferred(){let resolve!:()=>void;return {promise:new Promise<void>(r=>resolve=r),resolve:()=>resolve()};}
const flushIO=()=>new Promise<void>(resolve=>setImmediate(resolve));
function historicalQuote(){
  const seed=quote();
  seed.plan.segments[0].segment.adapter=chain.deployment.contracts.PancakeV2Adapter!;
  seed.plan.segments[0].segment.params.hopData=[encodeAbiParameters(parseAbiParameters('address'),[a])];
  return seed;
}
const found=(q=quote(),at=Date.now())=>({status:0,quote:q,quotedAt:at,evaluationComplete:true,prunedByK:false,liquidityFiltered:false,depthFiltered:true,failures:[]});
test('fully fixed markets use one normal quote/probe search without a duplicate fast discovery',async()=>{
 for(const exactOutput of [false,true]){
  let fastCalls=0,searchCalls=0;
  const client=new AggregatorClient(chain.deployment);
  client.search=async()=>{searchCalls++;return found();};
  class FixedQuoteService extends QuoteService{protected createClient(){return client;}}
  const s=new FixedQuoteService({stream:async(_r,send)=>{
   await send({version:1,requestId:'round',sequence:1,type:'candidates',groups:[group(1)],pools:[]});
   await send({version:1,requestId:'round',sequence:2,type:'end',complete:true});
  }},client,undefined,async()=>{fastCalls++;return {pools:[],groups:[group(2)]};});
  const out:QuoteStreamEvent[]=[];
  await s.stream({...input,exactOutput,last:{...EMPTY_BOUNDARY,enabled:true,internalMarket:true,tokenIn:a,tokenOut:b,
    adapter:chain.deployment.contracts.GeniusCurveAdapter!,data:'0x01'}},async e=>{out.push(e);},new AbortController().signal);
  assert.equal(fastCalls,0);assert.equal(searchCalls,1);
  assert.deepEqual(out.map(e=>e.type),['quote','end']);assert.equal((out.at(-1) as any).complete,true);
 }
});
const event=(groups:CandidateQuoteGroup[]):CandidateStreamEvent=>({version:1,requestId:'round',sequence:1,type:'candidates',groups,pools:[]});
function service(stream:CandidateService['stream'],search:AggregatorClient['search']){
  const client=new AggregatorClient(chain.deployment);client.search=search;
  class MockQuoteService extends QuoteService {protected createClient(){return client;}}
  return new MockQuoteService({stream},client,undefined,false);
}

test('history is a zero-RPC event; live producers start in parallel and a completed winner updates Redis identities',async()=>{
  const store=new MemoryPoolStore(),scope=historyScope(chain.deployment),seed=quote();
  seed.plan.segments[0].segment.adapter=chain.deployment.contracts.PancakeV2Adapter!;
  seed.plan.segments[0].segment.params.hopData=[encodeAbiParameters(parseAbiParameters('address'),[a])];
  await store.saveHistorical(historyWrites(scope,historyLegs(seed.plan,chain.deployment),Date.now()-100));
  const release=deferred(),gotHistory=deferred(),out:QuoteStreamEvent[]=[];let fastStarted=false,fullStarted=false,rpc=0;
  const client=new AggregatorClient(chain.deployment);client.call=async()=>{rpc++;throw Error('UNEXPECTED_RPC');};
  const fast:FastQuote=async()=>{fastStarted=true;await release.promise;return {pools:[],groups:[group(1)],result:found(seed)};};
  const s=new QuoteService({stream:async(_r,send)=>{fullStarted=true;await release.promise;await send({version:1,requestId:'round',sequence:1,type:'end',complete:true});}},client,undefined,fast,undefined,store);
  const running=s.stream({...input,history:true},async e=>{out.push(e);if(e.type==='history')gotHistory.resolve();},new AbortController().signal);
  await gotHistory.promise;assert.equal(rpc,0);
  await flushIO();assert.equal(fastStarted,true);assert.equal(fullStarted,true);
  assert.equal(out[0].type,'history');assert.ok(!JSON.stringify(out[0]).includes('amountOut'));
  release.resolve();await running;await s.flushHistory();
  assert.deepEqual(out.map(e=>e.type),['history','quote','end']);
  assert.deepEqual(out.map(e=>e.sequence),[1,2,3]);
  const saved=(await store.historical(historyPairKey(scope,a,b)))[0]!;
  assert.ok(saved.observedAt>Date.now()-100);
  const old:QuoteStreamEvent[]=[];
  await s.stream(input,async e=>{old.push(e);},new AbortController().signal);
  assert.equal(old.some(e=>e.type==='history'),false);
});

test('slow or failed history cannot hold the first live quote or change quote completion',async()=>{
  const out:QuoteStreamEvent[]=[],first=deferred(),tail=deferred();
  const client=new AggregatorClient(chain.deployment);
  const s=new QuoteService({stream:async(_r,send)=>{await tail.promise;await send({version:1,requestId:'round',sequence:1,type:'end',complete:true});}},client,undefined,
    async()=>({pools:[],groups:[group(1)],result:found()}),undefined,
    {historical:()=>new Promise(()=>{}),saveHistorical:async()=>{}});
  const started=Date.now(),running=s.stream({...input,history:true},async e=>{out.push(e);if(e.type==='quote')first.resolve();},new AbortController().signal);
  await first.promise;assert.ok(Date.now()-started<100);tail.resolve();await running;
  assert.ok(out.at(-1)?.type==='end');assert.equal(out.some(e=>e.type==='history'),false);
});

for(const exactOutput of [false,true])test('history arriving after 150ms still precedes the first live quote: '+(exactOutput?'EO':'EI'),async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const seed=historicalQuote(),store=new MemoryPoolStore(),scope=historyScope(chain.deployment);
  await store.saveHistorical(historyWrites(scope,historyLegs(seed.plan,chain.deployment),Date.now()));
  const read=deferred(),producers=deferred(),started=deferred(),out:QuoteStreamEvent[]=[];
  const client=new AggregatorClient(chain.deployment);
  const s=new QuoteService({stream:async()=>{started.resolve();await producers.promise;}},client,undefined,
    async()=>{await producers.promise;return {pools:[],groups:[group(1)],result:found(seed)};},undefined,
    {historical:async key=>{await read.promise;return store.historical(key);},saveHistorical:async()=>{}});
  const running=s.stream({...input,history:true,exactOutput},async e=>{out.push(e);},new AbortController().signal);
  try{
    await started.promise;t.mock.timers.tick(250);await flushIO();
    assert.equal(out.length,0);read.resolve();await flushIO();
    assert.equal(out[0]?.type,'history');
    producers.resolve();await running;
    assert.deepEqual(out.map(e=>e.type),['history','quote','end']);
    assert.deepEqual(out.map(e=>e.sequence),[1,2,3]);
  }finally{read.resolve();producers.resolve();t.mock.timers.tick(150);await running;}
});

for(const mode of ['live-quote','empty','cancel'] as const)test('pending history does not hold stream completion and cannot publish afterwards: '+mode,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const read=deferred(),tail=deferred(),started=deferred(),controller=new AbortController(),out:QuoteStreamEvent[]=[];
  const seed=historicalQuote(),route=historyWrites('scope',historyLegs(seed.plan,chain.deployment),Date.now())[0].route;
  const s=new QuoteService({stream:async()=>{started.resolve();await tail.promise;}},new AggregatorClient(chain.deployment),undefined,
    mode==='live-quote'?async()=>({pools:[],groups:[group(1)],result:found(seed)}):false,undefined,
    {historical:async()=>{await read.promise;return [route];},saveHistorical:async()=>{}});
  let finished=false;
  const running=s.stream({...input,history:true},async e=>{out.push(e);},controller.signal).then(()=>{finished=true;});
  try{
    await started.promise;if(mode==='cancel')controller.abort();tail.resolve();await flushIO();
    assert.equal(finished,true,'an unanswered history read must not delay a completed or cancelled stream');
    const before=[...out];read.resolve();await flushIO();
    assert.deepEqual(out,before);assert.equal(out.some(e=>e.type==='history'),false);
    assert.equal(out.some(e=>e.type==='quote'),mode==='live-quote');
    assert.equal(out.some(e=>e.type==='end'),mode!=='cancel');
  }finally{read.resolve();tail.resolve();t.mock.timers.tick(150);await running;}
});

test('a live quote suppresses late history before full discovery ends, with one correlated outcome',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const read=deferred(),tail=deferred(),first=deferred(),out:QuoteStreamEvent[]=[],logs:Array<{code:string;details?:FailureDetails}>=[];
  const seed=historicalQuote(),route=historyWrites('scope',historyLegs(seed.plan,chain.deployment),Date.now())[0].route;
  const s=new QuoteService({stream:async()=>{await tail.promise;}},new AggregatorClient(chain.deployment),undefined,
    async()=>({pools:[],groups:[group(1)],result:found(seed)}),(code,details)=>logs.push({code,details}),
    {historical:async()=>{await read.promise;return [route];},saveHistorical:async()=>{}});
  const running=s.stream({...input,history:true},async e=>{out.push(e);if(e.type==='quote')first.resolve();},new AbortController().signal);
  try{
    await first.promise;t.mock.timers.tick(250);read.resolve();await flushIO();
    assert.deepEqual(out.map(e=>e.type),['quote']);
    tail.resolve();await running;
    assert.deepEqual(logs.map(r=>[r.code,r.details?.reason]),[['HISTORY_READ','LIVE_QUOTE_FIRST']]);
    assert.equal(logs[0].details?.requestId,input.requestId);assert.equal(logs[0].details?.chainId,56);
  }finally{read.resolve();tail.resolve();await running;}
});

test('history delivery drains before end, while the Redis lookup itself never blocks producers',async()=>{
  const dispatched=deferred(),sending=deferred(),releaseSend=deferred(),out:QuoteStreamEvent[]=[],logs:string[]=[];
  const route=historyWrites('scope',historyLegs(historicalQuote().plan,chain.deployment),Date.now())[0].route;
  let socketTurn=false;
  const s=new QuoteService({stream:async()=>{assert.equal(socketTurn,true);dispatched.resolve();}},new AggregatorClient(chain.deployment),undefined,false,
    (_code,details)=>{if(details)logs.push(details.reason);},
    {historical:()=>Promise.resolve().then(()=>new Promise(resolve=>setImmediate(()=>{socketTurn=true;resolve([route]);}))),saveHistorical:async()=>{}});
  const running=s.stream({...input,history:true},async e=>{
    out.push(e);if(e.type==='history'){sending.resolve();await releaseSend.promise;}
  },new AbortController().signal);
  try{
    await sending.promise;await dispatched.promise;
    assert.deepEqual(out.map(e=>e.type),['history']);
    releaseSend.resolve();await running;
    assert.deepEqual(out.map(e=>e.type),['history','end']);assert.deepEqual(logs,['DELIVERED']);
  }finally{releaseSend.resolve();await running;}
});

for(const mode of ['missing','invalid','failed'] as const)test('history diagnostics distinguish optional read outcomes: '+mode,async()=>{
  const logs:Array<{code:string;details?:FailureDetails}>=[],out:QuoteStreamEvent[]=[];
  const route=historyWrites('scope',historyLegs(historicalQuote().plan,chain.deployment),Date.now())[0].route;
  const s=new QuoteService({stream:async()=>{}},new AggregatorClient(chain.deployment),undefined,false,
    (code,details)=>logs.push({code,details}),{historical:async()=>{
      if(mode==='failed')throw Error('STORAGE_REDIS_TIMEOUT');
      return mode==='missing'?[undefined]:[{...route,expiresAt:Date.now()-1}];
    },saveHistorical:async()=>{}});
  await s.stream({...input,history:true},async e=>{out.push(e);},new AbortController().signal);
  assert.deepEqual(out.map(e=>e.type),['end']);
  assert.equal(logs.filter(r=>r.code==='HISTORY_READ').length,1);
  assert.equal(logs.at(-1)?.details?.reason,{missing:'MISS',invalid:'INVALID_ROUTE',failed:'READ_FAILED'}[mode]);
  if(mode==='failed')assert.equal(logs[0].details?.reason,'TIMEOUT');
});
test('a valid winner survives partial sources, failed branches and amount-change cancellation without extra RPC',async()=>{
  for(const mode of ['partial','source-error','quote-error','cancel'] as const){
    const store=new MemoryPoolStore(),client=new AggregatorClient(chain.deployment),scope=historyScope(chain.deployment);
    const controller=new AbortController(),published=deferred(),seed=quote();let searches=0;
    seed.plan.segments[0].segment.adapter=chain.deployment.contracts.PancakeV2Adapter!;
    seed.plan.segments[0].segment.params.hopData=[encodeAbiParameters(parseAbiParameters('address'),[a])];
    client.call=async()=>{throw Error('UNEXPECTED_RPC');};
    client.search=async()=>{if(++searches>1)throw Error('OTHER_BRANCH_FAILED');return found(seed);};
    class Q extends QuoteService {protected createClient(){return client;}}
    const service=new Q({stream:async(_r,send)=>{
      await send(event([group(1)]));await published.promise;
      if(mode==='source-error')throw Error('OTHER_SOURCE_FAILED');
      if(mode==='quote-error')await send(event([group(2)]));
      await send({version:1,requestId:'round',sequence:2,type:'end',complete:false});
    }},client,undefined,false,undefined,store);
    const events:QuoteStreamEvent[]=[];
    await service.stream(input,async e=>{events.push(e);if(e.type==='quote'){published.resolve();if(mode==='cancel')controller.abort();}},controller.signal);
    await service.flushHistory();
    assert.equal(searches,mode==='quote-error'?2:1);
    if(mode!=='cancel')assert.ok(events.at(-1)?.type==='end'&&!(events.at(-1) as any).complete);
    const saved=(await store.historical(historyPairKey(scope,a,b)))[0]!;
    assert.deepEqual(saved.legs,historyLegs(seed.plan,chain.deployment));
    assert.ok(!JSON.stringify(saved).match(/amountIn|amountOut|recipient/));
    // Same pair and a new amount read the same route; the backend does not price history.
    for(const amount of ['1000','2000']){
      const again:QuoteStreamEvent[]=[];
      const read=new QuoteService({stream:async()=>{}},client,undefined,false,undefined,store);
      await read.stream({...input,history:true,amount},async e=>{again.push(e);},new AbortController().signal);
      assert.equal(again[0].type,'history');assert.equal(searches,mode==='quote-error'?2:1);
      assert.deepEqual((await store.historical(historyPairKey(scope,a,b)))[0],saved);
    }
  }
});
test('failed work without a valid winner does not create history',async()=>{
  const store=new MemoryPoolStore(),client=new AggregatorClient(chain.deployment);
  client.search=async()=>{throw Error('NO_VALID_QUOTE');};
  class Q extends QuoteService {protected createClient(){return client;}}
  const service=new Q({stream:async(_r,send)=>{await send(event([group(1)]));}},client,undefined,false,undefined,store);
  await service.stream(input,async()=>{},new AbortController().signal);await service.flushHistory();
  assert.deepEqual(await store.historical(historyPairKey(historyScope(chain.deployment),a,b)),[undefined,undefined]);
});
test('decimal wire retains uint256 values and rejects lossy/noncanonical input',()=>{
  const q=quote((1n<<256n)-1n);assert.deepEqual(decodeQuote(JSON.parse(JSON.stringify(encodeQuote(q)))),q);
  for(const value of ['01','-1','1e18',123,((1n<<256n)).toString()])
    assert.throws(()=>decodeQuote({...encodeQuote(q),amountOut:value as string}));
});
test('first quote precedes slow sources; revised unquoted branches survive; only improved plans are sent',async()=>{
  const first=deferred(),tail=deferred(),quoting=deferred(),releaseQuote=deferred(),seen:string[]=[];
  const s=service(async(_r,send)=>{
    await send(event([group(1)]));await quoting.promise;
    await send(event([group(2)]));await send(event([group(1),group(3)]));
    releaseQuote.resolve();await tail.promise;await send({version:1,requestId:'round',sequence:2,type:'end',complete:true});
  },async(selection,_amount,_eo,_prepare,_current,publish)=>{
    assert.ok('groups' in selection);
    seen.push(...selection.groups.map(g=>g.id));
    if(selection.groups.some(g=>g.id==='1')){assert.equal(rpcPriority.getStore()?.urgent,true);quoting.resolve();await releaseQuote.promise;}
    const r=found(quote(100n+BigInt(Math.max(...selection.groups.map(g=>Number(g.id))))));await publish?.(r);return r;
  });
  const out:QuoteStreamEvent[]=[];
  const running=s.stream(input,async e=>{out.push(e);if(e.type==='quote')first.resolve();},new AbortController().signal);
  await first.promise;assert.equal(out.some(e=>e.type==='end'),false);tail.resolve();await running;
  assert.deepEqual(seen.sort(),['1','2','3']);
  const values=out.filter(e=>e.type==='quote').map(e=>decodeQuote(e.quote).amountOut);
  assert.ok(values.length>0);assert.equal(values.at(-1),103n);assert.ok(values.every((v,i)=>!i||v>values[i-1]));
  assert.deepEqual(out.map(e=>e.sequence),out.map((_,i)=>i+1));assert.equal(out.at(-1)?.type,'end');
  const end=out.at(-1);assert.ok(end?.type==='end'&&end.complete);
  for(const e of out)if(e.type==='quote')assert.equal(e.expiresAt-e.quotedAt,5000);
});
test('one source failure keeps the quote and reports incomplete without exposing upstream errors',async()=>{
  const ready=deferred();
  const s=service(async(_r,send)=>{await send(event([group(1)]));await ready.promise;throw Error('PRIVATE_UPSTREAM_DETAIL');},
    async()=>found());
  const out:QuoteStreamEvent[]=[];
  await s.stream(input,async e=>{out.push(e);if(e.type==='quote')ready.resolve();},new AbortController().signal);
  assert.equal(out[0].type,'quote');assert.equal(out.at(-1)?.type,'end');
  assert.ok(out.at(-1)?.type==='end'&&!(out.at(-1) as any).complete);
  assert.equal(JSON.stringify(out).includes('PRIVATE_UPSTREAM_DETAIL'),false);
});
test('disconnect cancels private search and cannot publish a late winner',async()=>{
  const started=deferred(),release=deferred(),controller=new AbortController(),out:QuoteStreamEvent[]=[];
  const s=service(async(_r,send)=>{await send(event([group(1)]));},async()=>{started.resolve();await release.promise;return found();});
  const running=s.stream(input,async e=>{out.push(e);},controller.signal);
  await started.promise;controller.abort();release.resolve();await running;assert.equal(out.length,0);
});

test('quote HTTP streams the compact winner and rejects an unconfigured internal adapter',async()=>{
  let calls=0;
  const s=service(async(_r,send)=>{
    await send(event([group(1)]));
    await send({version:1,requestId:'round',sequence:2,type:'end',complete:true});
  },async()=>{calls++;return found();});
  const capabilities:boolean[]=[];
  const app=candidateApp(()=>{throw Error('LEGACY_ROUTE_NOT_USED');},(_chain,metric)=>{capabilities.push(metric===true);return s;});
  try{
    for(const url of ['/v2/candidates','/v2/quote','/internal/benchmark/candidates','/health','/v2/health','/v3/health'])
      assert.equal((await app.inject({method:'POST',url,payload:{}})).statusCode,404);
    const response=await app.inject({method:'POST',url:'/v3/quote',headers:{'content-type':'application/json'},
      payload:stringifyCandidates(input)});
    assert.equal(response.statusCode,200);
    assert.match(String(response.headers['content-type']),/application\/x-ndjson/);
    assert.equal(response.headers['cache-control'],'no-store');
    assert.equal(response.headers['x-accel-buffering'],'no');
    const lines=response.body.split('\n').filter(l=>l.trim()).map(l=>JSON.parse(l));
    assert.deepEqual(lines.map(e=>e.type),['quote','end']);
    assert.equal(lines[0].quote.amountIn,'1000');
    assert.ok(!('pools' in lines[0])&&!('groups' in lines[0]));
    assert.equal(lines[1].complete,true);
    const invalid=await app.inject({method:'POST',url:'/v3/quote',headers:{'content-type':'application/json'},
      payload:stringifyCandidates({...input,first:{...EMPTY_BOUNDARY,enabled:true,internalMarket:true,
        tokenIn:a,tokenOut:b,adapter:'0x0000000000000000000000000000000000000001'}})});
    assert.equal(invalid.statusCode,400);
    assert.equal(calls,1);
    assert.deepEqual(capabilities,[false]);
    const updated=await app.inject({method:'POST',url:'/v3/quote',headers:{'content-type':'application/json'},payload:stringifyCandidates({...input,metric:true})});
    assert.equal(updated.statusCode,200);assert.deepEqual(capabilities,[false,true]);
    const malformed=await app.inject({method:'POST',url:'/v3/quote',headers:{'content-type':'application/json'},payload:stringifyCandidates({...input,metric:'yes'})});
    assert.equal(malformed.statusCode,400);
  }finally{await app.close();}
});

for(const mode of ['empty','partial','cancel-before','cancel-after','error-after'] as const){
  test('HTTP quote telemetry records one terminal outcome: '+mode,{timeout:5000},async()=>{
    const rows:Array<FailureDetails & {code:string}>=[],finished=deferred(),sent=deferred();
    const withQuote=['partial','cancel-after','error-after'].includes(mode);
    const s=service(async()=>{},async()=>found());
    s.stream=async(r,send,signal)=>{
      const base={version:1 as const,requestId:r.requestId,sequence:1};
      const at=Date.now();
      await send({...base,type:'history',routeId:'0x01',route:{legs:[],observedAt:at,expiresAt:at+5000}});
      if(withQuote){
        for(const sequence of [2,3])await send({...base,sequence,type:'quote',routeId:'0x02',quote:encodeQuote(quote()),quotedAt:at,expiresAt:at+5000});
      }
      sent.resolve();
      if(mode==='error-after')throw Error('controlled producer failure');
      if(mode.startsWith('cancel')){
        await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}));
        return;
      }
      await send({...base,sequence:4,type:'end',complete:!withQuote,sourcesComplete:!withQuote,evaluationComplete:true,hasQuote:withQuote});
    };
    const app=candidateApp(()=>{throw Error('unused');},()=>s,false,(code,details)=>{
      rows.push({code,...details!});
      if(code==='QUOTE_STREAM_FINISHED')finished.resolve();
    });
    try{
      const url=await app.listen({host:'127.0.0.1',port:0});
      const abort=new AbortController();
      const response=fetch(url+'/v3/quote',{method:'POST',headers:{'content-type':'application/json'},
        body:stringifyCandidates(input),signal:abort.signal}).then(r=>r.text()).catch(()=>undefined);
      await sent.promise;
      if(mode.startsWith('cancel'))abort.abort();
      await response;await finished.promise;
      assert.deepEqual(rows.map(r=>r.code),withQuote?['QUOTE_FIRST_SENT','QUOTE_STREAM_FINISHED']:['QUOTE_STREAM_FINISHED']);
      const last=rows.at(-1)!;
      assert.equal(last.hasQuote,withQuote);
      assert.equal(last.firstQuoteMs===null,!withQuote);
      assert.equal(last.reason,mode.startsWith('cancel')?'CLIENT_CLOSED':mode==='error-after'?'STREAM_ERROR':'COMPLETED');
      if(withQuote)assert.equal(last.firstQuoteMs,rows[0].firstQuoteMs);
      assert.equal(last.evaluationComplete,mode==='empty'||mode==='partial'?true:undefined);
    }finally{await app.close();}
  });
}

test('fast result publishes while a full RPC is blocked; later identical route is not quoted again',async()=>{
  const fullStarted=deferred(),releaseFull=deferred(),gotFast=deferred();let calls=0,fastCalls=0;
  const client=new AggregatorClient(chain.deployment);
  client.search=async()=>{calls++;fullStarted.resolve();await releaseFull.promise;return found(quote(180n));};
  const fast:FastQuote=async()=>{fastCalls++;await fullStarted.promise;return {pools:[],groups:[group(2)],result:found(quote(220n))};};
  const candidates:Pick<CandidateService,'stream'>={stream:async(_input,send,_signal,_retain,supplement)=>{
    await send(event([group(1)]));await supplement;await gotFast.promise;
    await send(event([group(2)]));releaseFull.resolve();await send({version:1,requestId:'round',sequence:2,type:'end',complete:true});
  }};
  class Q extends QuoteService {protected createClient(){return client;}}
  const out:QuoteStreamEvent[]=[];
  await new Q(candidates,client,undefined,fast).stream(input,async e=>{out.push(e);if(e.type==='quote')gotFast.resolve();},new AbortController().signal);
  assert.equal(fastCalls,1);assert.equal(calls,1);assert.deepEqual(out.filter(e=>e.type==='quote').map(e=>decodeQuote(e.quote).amountOut),[220n]);
  assert.deepEqual(out.map(e=>e.sequence),[1,2]);
});

test('BSC fast path is probed concurrently, receives current amount, and deduplicates a later full copy',async()=>{
  for(const exactOutput of [false,true]){
    const started=deferred(),release=deferred(),fastPublished=deferred();const calls:number[]=[];
    const client=new AggregatorClient(chain.deployment);
    client.search=async(selection,amount,eo)=>{
      assert.equal(amount,1000n);assert.equal(eo,exactOutput);assert.ok('groups' in selection);
      const id=Number(selection.groups[0].id);calls.push(id);
      if(id===1){started.resolve();await release.promise;return found(quote(180n));}return found(quote(220n));
    };
    const fast:FastQuote=async()=>{await started.promise;return {pools:[],groups:[group(2)]};};
    class Q extends QuoteService {protected createClient(){return client;}}
    const candidates:Pick<CandidateService,'stream'>={stream:async(_r,send,_s,_retain,supplement)=>{
      await send(event([group(1)]));await supplement;await fastPublished.promise;
      await send(event([group(2)]));release.resolve();await send({version:1,requestId:'round',sequence:2,type:'end',complete:true});
    }};
    const out:QuoteStreamEvent[]=[];
    await new Q(candidates,client,undefined,fast).stream({...input,exactOutput},async e=>{out.push(e);if(e.type==='quote')fastPublished.resolve();},new AbortController().signal);
    assert.deepEqual(calls.sort(),[1,2]);assert.equal(out.at(-1)?.type,'end');
  }
});

test('production fast quantities cannot bypass execution probing or reintroduce a rejected route through a full source',async()=>{
  for(const exactOutput of [false,true]){
    const probed=deferred(),calls:string[]=[],out:QuoteStreamEvent[]=[];
    const client=new AggregatorClient(chain.deployment);
    client.search=async(selection,_amount,eo)=>{
      assert.equal(eo,exactOutput);assert.ok('groups' in selection);
      const id=selection.groups[0].id;calls.push(id);
      if(id==='1'){probed.resolve();return {...found(),status:2};}
      return found(quote(150n));
    };
    class Q extends QuoteService {protected createClient(){return client;}}
    const artifacts:ProbeArtifacts={abi:[],runtime:'0x',overlay:{abi:[],runtime:'0x'}};
    const fast:FastQuote=async()=>({pools:[],groups:[group(1)],result:found(quote(999n))});
    const candidates:Pick<CandidateService,'stream'>={stream:async(_r,send,_s,_retain,supplement)=>{
      await supplement;await probed.promise;
      await send(event([group(1),group(2)]));
      await send({version:1,requestId:'round',sequence:2,type:'end',complete:true});
    }};
    await new Q(candidates,client,artifacts,fast).stream({...input,exactOutput},async e=>{out.push(e);},new AbortController().signal);
    assert.deepEqual(calls,['1','2']);
    assert.deepEqual(out.filter(e=>e.type==='quote').map(e=>decodeQuote(e.quote).amountOut),[150n]);
    assert.ok(out.at(-1)?.type==='end'&&(out.at(-1) as any).complete);
  }
});

test('a failed optional fast producer leaves normal quotes and completion intact',async()=>{
  const reports:string[]=[],client=new AggregatorClient(chain.deployment);client.search=async()=>found();
  class Q extends QuoteService {protected createClient(){return client;}}
  const out:QuoteStreamEvent[]=[];
  const s=new Q({stream:async(_r,send,_s,_retain,supplement)=>{await supplement;await send(event([group(1)]));await send({version:1,requestId:'round',sequence:2,type:'end',complete:true});}},
    client,undefined,async()=>{throw Error('PRIVATE_RPC_DETAIL');},code=>reports.push(code));
  await s.stream(input,async e=>{out.push(e);},new AbortController().signal);
  assert.deepEqual(reports.filter(code=>code!=='QUOTE_BATCH_FINISHED'),['FAST_QUOTE_UNAVAILABLE']);assert.equal(out.filter(e=>e.type==='quote').length,1);
  assert.ok(out.at(-1)?.type==='end'&&(out.at(-1) as any).complete);
});

test('cancelling an unfinished fast producer ends the round and ignores its late result',async()=>{
  const start=deferred(),release=deferred(),controller=new AbortController(),out:QuoteStreamEvent[]=[];
  const client=new AggregatorClient(chain.deployment);
  const s=new QuoteService({stream:async()=>{}},client,undefined,async()=>{start.resolve();await release.promise;return {pools:[],groups:[group(1)],result:found()};});
  const running=s.stream(input,async e=>{out.push(e);},controller.signal);
  await start.promise;controller.abort();await running;release.resolve();await new Promise(r=>setImmediate(r));assert.equal(out.length,0);
});

test('a transient failed batch is retried once; a duplicate source cannot mark it completed or bypass backoff',async()=>{
  let calls=0;const out:QuoteStreamEvent[]=[];
  const s=service(async(_r,send)=>{
    await send(event([group(1)]));await new Promise(r=>setTimeout(r,10));
    await send(event([group(1)]));await send({version:1,requestId:'round',sequence:3,type:'end',complete:true});
  },async()=>{if(++calls===1)throw Error('fetch failed');return found();});
  await s.stream(input,async e=>{out.push(e);},new AbortController().signal);
  assert.equal(calls,2);assert.equal(out.some(e=>e.type==='error'),false);
  assert.ok(out.at(-1)?.type==='end'&&(out.at(-1) as any).complete);assert.equal(out.filter(e=>e.type==='quote').length,1);
});

test('batch out of gas splits the work, preserves every group and continues publishing a winner',async()=>{
  const seen:string[]=[],out:QuoteStreamEvent[]=[];
  const s=service(async(_r,send)=>{await send(event([1,2,3,4].map(group)));await send({version:1,requestId:'round',sequence:2,type:'end',complete:true});},async selection=>{
    assert.ok('groups' in selection);if(selection.groups.length>1)throw Error('out of gas');
    seen.push(selection.groups[0].id);return found(quote(200n+BigInt(seen.length)));
  });
  await s.stream(input,async e=>{out.push(e);},new AbortController().signal);
  assert.deepEqual(seen.sort(),['1','2','3','4']);assert.equal((out.at(-1) as any).complete,true);
});

test('worker-hashed cached groups survive single-DAG OOG splitting and duplicate delivery without losing routes',async()=>{
 const computer=new ComputePool(2,new URL('../dist/compute-worker.mjs',import.meta.url),256,()=>{},()=>{},true);
 const original=group(1);original.legs=[1,2,3,4].map(i=>group(i).legs[0]);
 original.group={...original.group,roots:[0n,1n,2n,3n],nodes:original.legs.map((_,i)=>({leg:BigInt(i),next:[]}))};
 const seen:string[]=[],out:QuoteStreamEvent[]=[],client=new AggregatorClient(chain.deployment);
 client.search=async selection=>{
  assert.ok('groups' in selection);
  if(selection.groups.some(g=>g.group.roots.length>1))throw Error('out of gas');
  for(const g of selection.groups)seen.push(g.legs[0].data);
  return found();
 };
 class Q extends QuoteService{protected createClient(){return client;}}
 try{
  await new Q({groupIdentity:request=>workerGroupIdentity(computer,request),stream:async(_r,send)=>{
   await send(event([structuredClone(original)]));await flushIO();await send(event([structuredClone(original)]));
   await send({version:1,requestId:'round',sequence:3,type:'end',complete:true});
  }},client,undefined,false).stream(input,async e=>{out.push(e);},AbortSignal.timeout(5000));
  assert.deepEqual(seen.sort(),['0x01','0x02','0x03','0x04']);
  assert.equal(out.at(-1)?.type,'end');assert.equal((out.at(-1) as any).evaluationComplete,true);
  assert.equal(computer.activity().queued,0);assert.equal(computer.activity().running,0);
 }finally{await computer.close();}
});

test('page completion is committed by the service before OOG recovery and duplicate source arrival',async()=>{
 const seen:string[][]=[],reports:{code:string;details?:FailureDetails}[]=[],client=new AggregatorClient(chain.deployment);
 client.search=async(selection,_amount,_eo,prepare)=>{
  assert.ok('groups' in selection);seen.push(selection.groups.map(g=>g.id));
  if(seen.length===1){
   prepare.onLayeredPage?.({completed:selection.groups.slice(0,1),page:1,cursor:1,groups:3,preparationMs:2,rpcMs:3,
    probes:1,cacheHits:0,fullChecks:1,memoBytes:320,evaluationComplete:false});
   throw Error('out of gas');
  }
  return found();
 };
 class Q extends QuoteService{protected createClient(){return client;}}
 const out:QuoteStreamEvent[]=[];
 await new Q({stream:async(_r,send)=>{
  await send(event([1,2,3].map(group)));await flushIO();await send(event([1,2,3].map(group)));
  await send({version:1,requestId:'round',sequence:2,type:'end',complete:true});
 }},client,undefined,false,(code,details)=>reports.push({code,details})).stream(input,async e=>{out.push(e);},new AbortController().signal);
 assert.deepEqual(seen,[['1','2','3'],['2','3']]);assert.equal((out.at(-1) as any).evaluationComplete,true);
 const recovery=reports.find(e=>e.code==='QUOTE_SEARCH_FAILED')!;
 assert.equal(recovery.details?.completedGroups,1);assert.equal(recovery.details?.recovery,'split');
 assert.ok(reports.some(e=>e.code==='QUOTE_BATCH_FINISHED'&&e.details?.parentBatchId===recovery.details?.batchId));
});

test('independent quote batches overlap, publish before a slow batch, and drain all groups',async()=>{
 const release=deferred(),first=deferred(),seen:string[]=[],clients=new Set<AggregatorClient>(),out:QuoteStreamEvent[]=[];
 let active=0,peak=0;
 class Q extends QuoteService{
  protected createClient(){
   const client=new AggregatorClient(chain.deployment);let busy=false;
   client.search=async(selection)=>{
    assert.equal(busy,false,'one client must not own concurrent funding/memo sessions');busy=true;clients.add(client);
    assert.ok('groups' in selection);const id=selection.groups[0].id;seen.push(id);active++;peak=Math.max(peak,active);
    try{if(id==='1')await release.promise;return found(quote(200n+BigInt(id)));}finally{busy=false;active--;}
   };return client;
  }
 }
 const groups=[1,2,3].map(i=>({...group(i),group:{...group(i).group,nodes:Array.from({length:33},()=>({leg:0n,next:[]}))}}));
 const service=new Q({stream:async(_r,send)=>{await send(event(groups));await send({version:1,requestId:'round',sequence:2,type:'end',complete:true});}},new AggregatorClient(chain.deployment),undefined,false);
 const running=service.stream(input,async e=>{out.push(e);if(e.type==='quote')first.resolve();},new AbortController().signal);
 try{
  await first.promise;assert.equal(out.some(e=>e.type==='end'),false);assert.equal(peak,2);assert.equal(clients.size,2);
 }finally{release.resolve();await running;}
 assert.deepEqual(seen.sort(),['1','2','3']);assert.equal((out.at(-1) as any).complete,true);
 assert.equal(decodeQuote((out.filter(e=>e.type==='quote').at(-1) as any).quote).amountOut,203n);
});

test('cancelling parallel batches aborts both RPC owners and does not dispatch the pending tail',async()=>{
 const ready=deferred(),controller=new AbortController(),out:QuoteStreamEvent[]=[],seen:string[]=[];let stopped=0;
 const groups=[1,2,3].map(i=>({...group(i),group:{...group(i).group,nodes:Array.from({length:33},()=>({leg:0n,next:[]}))}}));
 const s=service(async(_r,send)=>{await send(event(groups));},async selection=>{
  assert.ok('groups' in selection);seen.push(selection.groups[0].id);if(seen.length===2)ready.resolve();
  await new Promise<void>((_resolve,reject)=>rpcSignal.getStore()!.addEventListener('abort',()=>{stopped++;reject(new DOMException('cancelled','AbortError'));},{once:true}));
  return found();
 });
 const running=s.stream(input,async e=>{out.push(e);},controller.signal);
 await ready.promise;controller.abort();await running;await flushIO();
 assert.deepEqual(seen,['1','2']);assert.equal(stopped,2);assert.deepEqual(out,[]);
});

test('429 recovery respects Retry-After while a different group can publish; persistent failures are bounded',async()=>{
  for(const persistent of [false,true]){
    const calls:number[]=[],times:number[]=[],out:QuoteStreamEvent[]=[];const started=Date.now();
    const s=service(async(_r,send)=>{
      await send(event([group(1)]));await new Promise(r=>setTimeout(r,10));await send(event([group(1),group(2)]));
      await send({version:1,requestId:'round',sequence:3,type:'end',complete:true});
    },async selection=>{
      assert.ok('groups' in selection);const id=Number(selection.groups[0].id);calls.push(id);times.push(Date.now()-started);
      if(id===1&&(persistent||calls.filter(n=>n===1).length===1))throw Object.assign(Error('RPC_HTTP_ERROR'),{status:429,retryAfter:'1'});
      return found(quote(id===1?300n:200n));
    });
    await s.stream(input,async e=>{out.push(e);},new AbortController().signal);
    assert.deepEqual(calls,[1,2,1]);assert.ok(times[1]<900);assert.ok(times[2]>=1000);
    assert.equal(out.filter(e=>e.type==='quote').length,persistent?1:2);
    assert.equal((out.at(-1) as any).evaluationComplete,!persistent);assert.equal((out.at(-1) as any).hasQuote,true);
  }
});

test('cancelling during retry backoff ends immediately without a late RPC',async()=>{
  const controller=new AbortController();let calls=0;
  const s=service(async(_r,send)=>{await send(event([group(1)]));},async()=>{calls++;throw Object.assign(Error('RPC_HTTP_ERROR'),{status:429,retryAfter:'5'});});
  const running=s.stream(input,async()=>{throw Error('UNEXPECTED_EVENT');},controller.signal);
  await new Promise(r=>setTimeout(r,10));controller.abort();await running;assert.equal(calls,1);
});

test('invalid mixed-case addresses fail at the HTTP boundary, before creating a quote service',async()=>{
  const bad='0x7130d2a12b9bcBFAe4f2634d864A1Ee1Ce3Ead9c';let calls=0;
  assert.throws(()=>validateRequest({...input,tokenOut:bad}),/INVALID_REQUEST/);
  assert.equal(validateRequest({...input,tokenOut:bad.toLowerCase()}).tokenOut,bad.toLowerCase());
  assert.throws(()=>validateRequest({...input,knownPools:[{...EMPTY_BOUNDARY.pool,infinityKey:{currency0:a,currency1:b,hooks:bad,poolManager:a,fee:500,parameters:`0x${'0'.repeat(64)}`}}]}),/INVALID_REQUEST/);
  const app=candidateApp(()=>{throw Error('UNEXPECTED');},()=>{calls++;throw Error('UNEXPECTED');});
  try{const result=await app.inject({method:'POST',url:'/v3/quote',headers:{'content-type':'application/json'},payload:stringifyCandidates({...input,tokenOut:bad})});assert.equal(result.statusCode,400);assert.equal(calls,0);}finally{await app.close();}
});

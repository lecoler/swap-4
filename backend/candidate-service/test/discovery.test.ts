import test from 'node:test';
import assert from 'node:assert/strict';
import { SourceDiscovery,sourceDiscovery } from '../discovery';
import { SharedWork } from '../work';
import { candidateSources,type Source } from '../sources';
import { candidateChain } from '../chains';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import type { CandidateStreamRequest } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { SourcePool } from '../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
const a='0x1111111111111111111111111111111111111111',b='0x2222222222222222222222222222222222222222',c='0x3333333333333333333333333333333333333333';
const request:CandidateStreamRequest={version:1,requestId:'discovery',chainId:56,tokenIn:a,tokenOut:b,amount:'1000',exactOutput:false,maxHops:4,
 context:{recipient:a,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0},first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,knownPools:[],children:[],tokenDecimals:{}};
const hint=(id:SourcePool['id']):SourcePool=>({id,protocol:0,token0:a,token1:b,sources:[],queriedTokens:[],observations:[]});
test('A/B and A/C share A HTTP discovery including concurrent requests and amount changes',async t=>{
 const calls:string[]=[];t.mock.method(globalThis,'fetch',async(url:any)=>{calls.push(String(url));await new Promise(r=>setTimeout(r,5));return Response.json([]);});
 const discovery=new SourceDiscovery(new SharedWork()),chain=candidateChain(56);
 const source=(input:CandidateStreamRequest)=>candidateSources(input,chain).filter(s=>s.id==='dexscreener');
 const read=(s:Source)=>discovery.read(s,30000,Date.now()+2000,undefined,()=>{});
 await Promise.all([...source(request),...source({...request,tokenOut:c,amount:'900000'})].map(read));
 assert.equal(calls.length,3);assert.equal(calls.filter(url=>url.endsWith(a)).length,1);
 await Promise.all(source({...request,tokenIn:b,tokenOut:a,amount:'77',exactOutput:true}).map(read));
 assert.equal(calls.length,3);
 const other=candidateSources({...request,chainId:1},candidateChain(1)).filter(s=>s.id==='dexscreener');
 await Promise.all(other.map(read));assert.equal(calls.length,5);
});
test('distinct token HTTP discovery has no provider queue while identical token queries coalesce',async t=>{
 const held:(()=>void)[]=[],calls:string[]=[];
 t.mock.method(globalThis,'fetch',async(url:any)=>{
   calls.push(String(url));await new Promise<void>(r=>held.push(r));return Response.json({data:[],links:{next:null}});
 });
 const discovery=new SourceDiscovery(new SharedWork()),chain=candidateChain(56);
 const sources=Array.from({length:40},(_,i)=>{
   const token=`0x${(i+100).toString(16).padStart(40,'0')}` as `0x${string}`;
   return candidateSources({...request,tokenIn:token},chain).filter(s=>s.id==='geckoterminal');
 }).flat();
 const read=(s:Source)=>discovery.read(s,5000,Date.now()+2000,undefined,()=>{});
 const result=Promise.all(sources.map(read));
 await new Promise<void>(r=>setImmediate(r));
 // 40 distinct input tokens + one shared output token, all before any response.
 try{assert.equal(calls.length,41);assert.equal(new Set(calls).size,41);}
 finally{held.forEach(release=>release());await result;}
 await Promise.all(sources.map(read));assert.equal(calls.length,41);
});

test('public pair discoveries survive empty/failed refreshes while actual queries remain distinct and expire independently',async t=>{
 let now=100000,calls=0;t.mock.method(Date,'now',()=>now);
 const discovery=new SourceDiscovery(new SharedWork()),ttl=1000;
 const source=(key:string,pools:SourcePool[]):Source=>({id:'transit',quota:'transit',key,timeoutMs:1000,
   run:async()=>{calls++;return {pools,routes:[]};}});
 const read=(s:Source)=>discovery.read(s,ttl,now+1000,'chain:56:a:b',()=>{});
 await read(source('amount:100',[hint(a)]));now+=500;
 await read(source('amount:100',[]));assert.equal(calls,1);
 assert.equal(discovery.pair('transit:chain:56:a:b',ttl).pools.length,1);
 await read(source('amount:10000',[hint(b)]));assert.equal(calls,2);
 await read(source('amount:90000',[]));
 assert.equal(discovery.pair('transit:chain:56:a:b',ttl).pools.length,2);
 await assert.rejects(read({...source('failed',[]),run:async()=>{throw Object.assign(Error('limited'),{status:429,retryAfter:'2'});}}));
 assert.equal(discovery.pair('transit:chain:56:a:b',ttl).pools.length,2);
 assert.equal(discovery.pair('transit:chain:56:b:a',ttl).pools.length,0);
 now+=500;
 assert.deepEqual(discovery.pair('transit:chain:56:a:b',ttl).pools.map(p=>p.id),[b]);
});

test('services share complete results for exactly five seconds and every active subscriber gets progress',async t=>{
 let now=100000,calls=0,release!:()=>void;t.mock.method(Date,'now',()=>now);
 const work=new SharedWork(),first=sourceDiscovery(work),second=sourceDiscovery(work),progress=[0,0];
 const gate=new Promise<void>(r=>release=r),pools=[hint(a),hint(b)];
 const source:Source={id:'pancake',quota:'pancake',key:'56:pair',timeoutMs:5000,run:async(_signal,context)=>{
   calls++;await gate;context!.progress({pools:[pools[0]],routes:[],complete:false});return {pools,routes:[]};
 }};
 const run=(d:SourceDiscovery,pair:string,i:number)=>d.read(source,5000,now+5000,pair,()=>progress[i]++);
 const pending=[run(first,'normal',0),run(second,'metric',1)];release();await Promise.all(pending);
 assert.equal(calls,1);assert.deepEqual(progress,[1,1]);
 now+=4999;assert.deepEqual((await run(second,'another-pair-alias',1)).pools,pools);assert.equal(calls,1);
 assert.equal(second.pair('pancake:another-pair-alias',5000).pools.length,2);
 now++;assert.equal(second.pair('pancake:another-pair-alias',5000).pools.length,0);
 await run(second,'metric',1);assert.equal(calls,2);
});

test('GoPlus business limits do not enter the page cache and pending/missing data do not block other tokens',async t=>{
 let now=100000,calls=0;t.mock.method(Date,'now',()=>now);
 const reports:{code:string;reason?:string;providerCode?:number}[]=[],work=new SharedWork(undefined,(code,details)=>reports.push({code,...details}));
 const discovery=sourceDiscovery(work);let mode='limited';
 t.mock.method(globalThis,'fetch',async()=>{calls++;return Response.json(mode==='limited'?{code:4029,message:'SECRET',result:{}}:
   mode==='pending'?{code:2,result:{}}:mode==='missing'?{code:1,result:{}}:{code:1,result:{[a]:{dex:[]},[b]:{dex:[]}}});});
 const source=(token:CandidateStreamRequest['tokenOut']=a)=>candidateSources({...request,tokenIn:chainCommon(),tokenOut:token},candidateChain(56)).find(s=>s.id==='goplus')!;
 const read=(token:CandidateStreamRequest['tokenOut']=a)=>discovery.read(source(token),5000,now+4000,undefined,()=>{});
 await assert.rejects(read(),/RATE_LIMITED/);await assert.rejects(read(b),/COOLDOWN/);assert.equal(calls,1);
 now+=5000;mode='ok';assert.equal((await read()).complete,true);assert.equal(calls,2);
 now+=5000;mode='pending';await assert.rejects(read(),/DATA_PENDING_SYNC/);
 mode='missing';await assert.rejects(read(),/TOKEN_DATA_UNAVAILABLE/);
 mode='ok';
 await Promise.all([assert.rejects(read(),/KEY_COOLDOWN/),read(b)]);
 assert.equal(calls,5,'other tokens can recover independently');
 now+=4999;await assert.rejects(read(),/KEY_COOLDOWN/);assert.equal(calls,5);
 now++;await Promise.all([read(),read()]);assert.equal(calls,6,'one shared refresh at expiry');
 assert.equal(reports.filter(r=>r.code==='UPSTREAM_API_ERROR:goplus:4029').length,1);
 assert.ok(reports.some(r=>r.providerCode===2&&r.reason==='DATA_PENDING_SYNC'));
 assert.ok(!JSON.stringify(reports).includes('SECRET'));
});
const chainCommon=()=>candidateChain(56).source.common[0];

test('refreshing an old key at capacity protects its new result and page until the original 5s expiry',async t=>{
  let now=100000;
  t.mock.method(Date,'now',()=>now);
  for(const paged of [false,true]){
    const discovery=new SourceDiscovery(new SharedWork());
    let trackedCalls=0;
    const read=(key:string,alias=key)=>{
      const load=async()=>{if(key==='tracked')trackedCalls++;return [hint(a),hint(b)];};
      const source:Source={id:paged?'dexscreener':'pancake',key:alias,quota:'test',timeoutMs:5000,paged,
        run:async(_signal,context)=>({pools:paged?(await context!.page(key,load)).body:await load(),routes:[]})};
      return discovery.read(source,5000,now+5000,undefined,()=>{});
    };
    await read('tracked');
    for(let i=1;i<(paged?1024:512);i++)await read(String(i));
    now+=5000;await read('tracked');
    await read('new-key');
    now+=4999;
    const result=await read('tracked',paged?'new-page-subscriber':'tracked');
    assert.deepEqual(result.pools.map(p=>p.id),[a,b]);
    assert.equal(trackedCalls,2,'recent refresh survives insertion of a different key');
    now++;await read('tracked',paged?'new-page-subscriber':'tracked');
    assert.equal(trackedCalls,3,'cache hits do not renew the data timestamp');
  }
});

test('slow source remains one bounded job after foreground deferral, retains all pools and serves the next request',async()=>{
 const discovery=sourceDiscovery(new SharedWork()),controller=new AbortController();let calls=0,release!:()=>void,retained=0;
 const gate=new Promise<void>(r=>release=r),pools=[hint(a),hint(b),hint(c)];
 const source:Source={id:'pancake',quota:'pancake',key:'slow',timeoutMs:20,backgroundTimeoutMs:1000,run:async signal=>{
   calls++;await gate;assert.equal(signal.aborted,false);return {pools,routes:[]};
 }};
 const progress:SourceResultForTest[]=[];
 const retain=async(result:SourceResultForTest)=>{retained++;assert.deepEqual(result.pools,pools);};
 await assert.rejects(discovery.read(source,5000,Date.now()+1000,'pair',r=>progress.push(r),{signal:controller.signal,retain}),/SOURCE_DEFERRED/);
 const next=discovery.read(source,5000,Date.now()+1000,'pair',()=>{},{retain});release();
 assert.deepEqual((await next).pools,pools);assert.equal(calls,1);assert.equal(retained,1);assert.deepEqual(progress[0].pools,pools);
 controller.abort();await discovery.read(source,5000,Date.now()+1000,'pair',()=>{});assert.equal(calls,1);await discovery.close();
});
type SourceResultForTest=Awaited<ReturnType<Source['run']>>;

test('a detached source hard timeout aborts once, releases work and enters failure cooldown',async()=>{
 const reports:string[]=[],work=new SharedWork(undefined,code=>reports.push(code)),discovery=sourceDiscovery(work);let calls=0,aborted=0;
 const source:Source={id:'pancake',quota:'pancake',key:'timeout',timeoutMs:10,backgroundTimeoutMs:35,run:signal=>new Promise((_,reject)=>{
   calls++;signal.addEventListener('abort',()=>{aborted++;reject(Error('SOURCE_CANCELLED'));},{once:true});
 })};
 await assert.rejects(discovery.read(source,5000,Date.now()+1000,undefined,()=>{}),/SOURCE_DEFERRED/);
 await new Promise(r=>setTimeout(r,50));
 await assert.rejects(discovery.read(source,5000,Date.now()+1000,undefined,()=>{}),/COOLDOWN/);
 assert.equal(calls,1);assert.equal(aborted,1);assert.equal(reports.filter(c=>c==='UPSTREAM_REQUEST_TIMEOUT:pancake').length,1);await discovery.close();
});

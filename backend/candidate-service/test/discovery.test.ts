import test from 'node:test';
import assert from 'node:assert/strict';
import { SourceDiscovery } from '../discovery';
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

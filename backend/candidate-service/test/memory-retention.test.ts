import test from 'node:test';
import assert from 'node:assert/strict';
import {MemoryPoolStore,type PoolRecord} from '../storage';
import {CandidateService} from '../service';
import {candidateChain} from '../chains';
import {SourceDiscovery} from '../discovery';
import {SharedWork} from '../work';
import {startCacheMaintenance} from '../cache-maintenance';
import type {CandidateGroup} from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type {SourcePool} from '../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
const address=(i:number)=>`0x${i.toString(16).padStart(40,'0')}` as `0x${string}`;
const tick=()=>new Promise<void>(r=>setImmediate(r));

test('maintenance removes untouched expired candidates without expiring fresh entries or pool identities',async t=>{
  let now=100000;t.mock.method(Date,'now',()=>now);
  const store=new MemoryPoolStore(),groups:CandidateGroup[]=[];
  const row:PoolRecord={pool:{protocol:0,source:address(1),reader:address(1),pool:address(3),sourceIndex:0n,
    key:{currency0:address(1),currency1:address(2),fee:0,hooks:address(0),tickSpacing:0}},observedAt:0};
  await store.put(56,[row]);
  for(let i=0;i<256;i++)await store.saveCandidates(String(i),groups,5000);
  const maintenance=startCacheMaintenance(()=>[store]);
  try{
    now+=4999;await maintenance.sweep();assert.equal(store.activity().candidateEntries,256);
    assert.strictEqual(await store.candidates('0'),groups);
    now++;await maintenance.sweep();assert.equal(store.activity().candidateEntries,0);
    assert.deepEqual(await store.byIdentity(56,[row.pool]),[row]);
    await store.saveCandidates('fresh',groups,5000);now+=4999;await maintenance.sweep();
    assert.strictEqual(await store.candidates('fresh'),groups);
  }finally{await maintenance.close();}
  now+=5000;await maintenance.sweep();assert.equal(store.activity().candidateEntries,1,'closed maintenance must not run');
});

test('source cleanup releases pages and results, preserving new pools in a partially aged pair',async t=>{
  let now=100000;t.mock.method(Date,'now',()=>now);
  const discovery=new SourceDiscovery(new SharedWork());
  const hint=(i:number):SourcePool=>({id:address(i),protocol:0,token0:address(1),token1:address(2),sources:[],observations:[],queriedTokens:[]});
  const read=(i:number)=>discovery.read({id:'dexscreener',quota:'test',key:String(i),paged:true,timeoutMs:5000,
    run:async(_signal,c)=>({pools:(await c!.page(String(i),async()=>[hint(i)])).body,routes:[]})},5000,now+5000,'pair',()=>{});
  await read(10);now+=2500;await read(11);
  now+=2500;discovery.prune(now);
  assert.equal(discovery.activity().results,1);assert.equal(discovery.activity().pages,1);
  assert.deepEqual(discovery.pair('dexscreener:pair',5000).pools.map(p=>p.id),[address(11)]);
  now+=2500;discovery.prune(now);
  assert.deepEqual(discovery.activity(),{results:0,pages:0,pairs:0,missingKeys:0,jobs:0,listeners:0,oldestJobMs:0});
});

test('write acknowledgements stay bounded while the next batch is still writing, without dropping any writes',async()=>{
  const gates:(()=>void)[]=[],saved=new Set<string>();
  const store={put:async(_chain:number,rows:PoolRecord[])=>{await new Promise<void>(r=>gates.push(r));rows.forEach(r=>saved.add(r.pool.pool));}};
  const service=new CandidateService(candidateChain(56),undefined as never,store as never,new SharedWork());
  const rows=(batch:number):PoolRecord[]=>Array.from({length:2000},(_,i)=>({pool:{protocol:0,source:address(1),reader:address(1),
    pool:address(100000+batch*2000+i),sourceIndex:0n,key:{currency0:address(1),currency1:address(2),fee:0,hooks:address(0),tickSpacing:0}},observedAt:0}));
  await service.learnIdentities(rows(0));await tick();
  for(let i=1;i<=11;i++){
    await service.learnIdentities(rows(i));gates.shift()!();await tick();
    assert.ok(service.activity().persisted<=20000);
  }
  assert.equal(service.activity().inFlightWrites,2000);
  gates.shift()!();await service.flush();
  assert.equal(saved.size,24000);assert.equal(service.activity().pendingWrites,0);assert.equal(service.activity().inFlightWrites,0);
});

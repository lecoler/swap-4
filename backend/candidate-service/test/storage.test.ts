import test from 'node:test';
import assert from 'node:assert/strict';
import { MysqlRedisPoolStore,MemoryPoolStore,CANDIDATE_CACHE_REVISION,recordId } from '../storage';
import { stringifyCandidates } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { Pool } from '../../../src/ecosystems/evm/domains/swap-aggregator/types';
import {poolIdentity} from '../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import {managerPoolId,computeV4PoolId,computeInfinityPoolId} from '../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import {rpcHealthKey} from '../rpc-health';
const a='0x0000000000000000000000000000000000000001',b='0x0000000000000000000000000000000000000002';
const pool:Pool={protocol:0,source:a,reader:a,pool:b,sourceIndex:0n,key:{currency0:a,currency1:b,fee:0,hooks:a,tickSpacing:0}};
const snapshot={state:1,depth:10n,reserve0:10n,reserve1:20n,sqrtPriceX96:0n,tick:0,lpFee:3000,protocolFee:0};
test('memoized record identities preserve persisted keys and observe changed PoolKeys',()=>{
 for(const protocol of [0,1,2,4,5]){
  const value:Pool={...pool,protocol,key:{...pool.key},infinityKey:{currency0:a,currency1:b,hooks:a,poolManager:a,fee:3000,parameters:`0x${'00'.repeat(32)}`}};
  const expected=()=>`${value.protocol}:${value.source.toLowerCase()}:${poolIdentity(value).toLowerCase()}`;
  const original=recordId(value);assert.equal(original,expected());assert.equal(recordId({...value}),original);
  if(protocol<2)value.pool=a;else if(protocol===2)value.key.fee++;else value.infinityKey!.fee++;
  assert.notEqual(recordId(value),original);assert.equal(recordId(value),expected());
 }
});
test('manager identity reuse observes edited keys and never substitutes the persisted source identity',()=>{
 const value:Pool={...pool,protocol:2,key:{...pool.key}};
 const first=managerPoolId(value);assert.equal(first,computeV4PoolId(value.key));
 value.key.tickSpacing=10;assert.notEqual(managerPoolId(value),first);assert.equal(managerPoolId(value),computeV4PoolId(value.key));
 value.protocol=4;value.infinityKey={currency0:a,currency1:b,hooks:a,poolManager:a,fee:3000,parameters:`0x${'00'.repeat(32)}`};
 const infinity=managerPoolId(value);assert.equal(infinity,computeInfinityPoolId(value.infinityKey));
 value.infinityKey.poolManager=b;assert.notEqual(managerPoolId(value),infinity);assert.equal(managerPoolId(value),computeInfinityPoolId(value.infinityKey));
 value.infinityKey=undefined;assert.throws(()=>managerPoolId(value),/AGGREGATOR_INFINITY_KEY_REQUIRED/);
});
test('identity-only adjacency preserves the whole directory without fetching or renewing states',async()=>{
 const other:Pool={...pool,pool:a};let stateReads=0;
 const redis={isReady:true,mGet:async(keys:string[])=>keys.map(key=>{
   if(key.includes(':state:')){stateReads++;throw Error('UNEXPECTED_STATE_READ');}
   return key.endsWith(':generation')?'0':stringifyCandidates([pool,other]);
 })};
 const store=new (MysqlRedisPoolStore as any)({},redis,redis,redis) as MysqlRedisPoolStore;
 const ready:any[]=[];const rows=await store.adjacent(56,[a,b],batch=>{ready.push(...batch);},undefined,true);
 assert.deepEqual(new Set(rows.map(r=>recordId(r.pool))),new Set([pool,other].map(recordId)));
 assert.equal(stateReads,0);assert.ok(ready.length);assert.ok(rows.every(r=>r.observedAt===0&&!r.snapshot));
});
test('known identities expose Redis state before an unrelated SQL miss completes',async()=>{
 const other:Pool={...pool,pool:a},ready:any[]=[];let release!:()=>void,queries=0;
 const gate=new Promise<void>(r=>release=r),cached=stringifyCandidates({observedAt:100,snapshot});
 const redis={isReady:true,mGet:async()=>[cached,null]};
 const db={getConnection:async()=>({execute:async()=>{queries++;await gate;return [[]];},release(){}})};
 const store=new (MysqlRedisPoolStore as any)(db,redis,redis,redis) as MysqlRedisPoolStore;
 const running=store.byIdentity(56,[pool,other],rows=>{ready.push(...rows);});
 await new Promise<void>(r=>setImmediate(r));
 assert.deepEqual(ready,[{pool,observedAt:100,snapshot}]);assert.equal(queries,1);
 release();const result=await running;assert.equal(result.length,2);
 assert.equal(result.find(r=>r.pool.pool===other.pool)?.observedAt,0);
});
test('cached adjacency does not wait for SQL on another token and never renews depth',async()=>{
 let release!:()=>void;const gate=new Promise<void>(r=>release=r),ready:any[]=[];
 const redis={isReady:true,mGet:async(keys:string[])=>keys.map(key=>
   key===`${CANDIDATE_CACHE_REVISION}:adj:56:${a}`?stringifyCandidates([pool]):
     key.includes(':state:')?stringifyCandidates({snapshot,observedAt:123}):null),
   multi:()=>{const tx={eval(){return tx;},exec:async()=>[]};return tx;}};
 const db={getConnection:async()=>({execute:async()=>{await gate;return [[]];},release(){}})};
 const store=new (MysqlRedisPoolStore as any)(db,redis,redis,redis) as MysqlRedisPoolStore;
 const running=store.adjacent(56,[a,b],rows=>{ready.push(...rows);});
 await new Promise<void>(r=>setImmediate(r));assert.deepEqual(ready,[{pool,snapshot,observedAt:123}]);
 release();assert.deepEqual(await running,ready);
 const memory=new MemoryPoolStore();await memory.put(56,ready);
 await memory.put(56,[{pool,observedAt:0},{pool,observedAt:100,snapshot}]);
 assert.equal(recordId((await memory.byIdentity(56,[pool]))[0].pool),recordId(pool));
 assert.equal((await memory.byIdentity(56,[pool]))[0].observedAt,123);
});

test('directory filtering reads only relevant states without truncating shared identity indices',async()=>{
 const other:Pool={...pool,pool:a,key:{...pool.key,currency1:'0x0000000000000000000000000000000000000003'}};
 for(const warm of [false,true]){
  const indices=new Map<string,string>(),readStates:string[]=[];
  const index=`${CANDIDATE_CACHE_REVISION}:adj:56:${a}`;
  if(warm)indices.set(index,stringifyCandidates([pool,other]));
  const redis={isReady:true,mGet:async(keys:string[])=>keys.map(key=>{
    if(key.includes(':state:')){readStates.push(key);return stringifyCandidates({snapshot,observedAt:123});}
    return indices.get(key)??null;
   }),multi:()=>{
    const tx={eval(_code:string,args:{keys:string[];arguments:string[]}){indices.set(args.keys[0],args.arguments[1]);return tx;},exec:async()=>[]};return tx;
   }};
  const db={getConnection:async()=>({execute:async()=>[[pool,other].map(p=>({body:stringifyCandidates(p)}))],release(){}})};
  const store=new (MysqlRedisPoolStore as any)(db,redis,redis,redis) as MysqlRedisPoolStore;
  const ready:any[]=[];
  assert.deepEqual(await store.adjacent(56,[a],rows=>{ready.push(...rows);},p=>p.pool===pool.pool),[{pool,snapshot,observedAt:123}]);
  assert.deepEqual(ready,[{pool,snapshot,observedAt:123}]);assert.equal(readStates.length,1);
  assert.ok(readStates[0].endsWith(recordId(pool)));
  await store.flushCacheFills();assert.equal(JSON.parse(indices.get(index)!).length,2);
  assert.deepEqual((await store.adjacent(56,[a])).map(r=>r.pool),[pool,other]);
 }
});

test('RPC isolation uses separate Redis keys, survives business TTL, deletes on recovery and rejects malformed state',async()=>{
 const rows=new Map<string,string>(),ttl:number[]=[];
 const redis={isReady:true,mGet:async(keys:string[])=>keys.map(k=>rows.get(k)??null),
  set:async(k:string,v:string,o:{PX:number})=>{rows.set(k,v);ttl.push(o.PX);},del:async(k:string)=>rows.delete(k)};
 const store=new (MysqlRedisPoolStore as any)({},redis,redis,redis) as MysqlRedisPoolStore;
 const key=rpcHealthKey(56,'https://rpc.test/secret'),value={version:1 as const,until:Date.now()+300000,failures:3,step:2,kind:'access' as const};
 await store.saveRpcHealth(key,value);assert.deepEqual(await store.loadRpcHealth([key]),[value]);
 assert.ok(ttl[0]>=7*86400000);assert.ok(key.startsWith('candidate:rpc-health:'));assert.doesNotMatch(key,/secret|rpc.test/);
 await store.saveRpcHealth(key,undefined);assert.deepEqual(await store.loadRpcHealth([key]),[undefined]);
 rows.set(key,JSON.stringify({...value,step:100}));await assert.rejects(store.loadRpcHealth([key]),/RECORD_INVALID/);
});

test('overlapping state reads share individual keys, keep every pool and discard settled entries',async()=>{
 let release!:()=>void;const gate=new Promise<void>(r=>release=r),calls:string[][]=[];
 const other:Pool={...pool,pool:a},third:Pool={...pool,pool:'0x0000000000000000000000000000000000000003'};
 const redis={isReady:true,mGet:async(keys:string[])=>{calls.push(keys);await gate;return keys.map(()=>stringifyCandidates({snapshot,observedAt:123}));}};
 const store=new (MysqlRedisPoolStore as any)({},redis,redis,redis) as MysqlRedisPoolStore;
 const x=store.byIdentity(56,[pool,other]),y=store.byIdentity(56,[other,third]);
 await new Promise<void>(r=>setImmediate(r));
 assert.equal(calls.flat().length,3);assert.equal(new Set(calls.flat()).size,3);
 release();const [left,right]=await Promise.all([x,y]);
 assert.deepEqual(left.map(r=>r.pool),[pool,other]);assert.deepEqual(right.map(r=>r.pool),[other,third]);
 assert.ok([...left,...right].every(r=>r.observedAt===123&&r.snapshot?.reserve1===20n));
 assert.equal(store.activity().sharedReads.state.pending,0);assert.equal(store.activity().sharedReads.state.joined,1);
 await store.byIdentity(56,[other]);assert.equal(calls.flat().length,4,'in-flight sharing is not another TTL cache');
});

test('history uses its own connection, merges concurrent reads and recovers after a failed read',async()=>{
 let calls=0,release!:()=>void;const gate=new Promise<void>(r=>release=r);
 const route={observedAt:123,expiresAt:456,legs:[]};let fail=true;
 const bulk={isReady:true,mGet:async()=>{throw Error('WRONG_CONNECTION');}};
 const history={isReady:true,mGet:async()=>{calls++;await gate;if(fail)throw Error('TEMPORARY');return [JSON.stringify(route),null];}};
 const store=new (MysqlRedisPoolStore as any)({},bulk,history,bulk) as MysqlRedisPoolStore;
 const pending=Promise.allSettled(Array.from({length:20},()=>store.historical('pair')));
 await new Promise<void>(r=>setImmediate(r));assert.equal(calls,1);release();
 assert.ok((await pending).every(r=>r.status==='rejected'));assert.equal(store.activity().sharedReads.history.pending,0);
 fail=false;assert.deepEqual(await store.historical('pair'),[route,undefined]);assert.equal(calls,2);
 assert.equal(store.activity().sharedReads.history.pending,0);
});

test('SQL state misses share the same lookup and cache fill while callers retain their pool metadata',async()=>{
 let release!:()=>void;const gate=new Promise<void>(r=>release=r);let queries=0,fills=0;
 const redis={isReady:true,mGet:async(keys:string[])=>keys.map(()=>null),multi:()=>{
  const values:string[]=[];const tx={eval(_code:string,args:{arguments:string[]}){values.push(args.arguments[1]);assert.equal(args.arguments[2],'5');return tx;},exec:async()=>{fills++;return values;}};return tx;
 }};
 const db={getConnection:async()=>({execute:async()=>{queries++;await gate;return [[{pool_id:recordId(pool),body:stringifyCandidates(snapshot),observed_at:123}]];},release(){}})};
 const store=new (MysqlRedisPoolStore as any)(db,redis,redis,redis) as MysqlRedisPoolStore;
 const other={...pool,sourceIndex:99n};const a=store.byIdentity(56,[pool]),b=store.byIdentity(56,[other]);
 await new Promise<void>(r=>setImmediate(r));assert.equal(queries,1);release();
 const [left,right]=await Promise.all([a,b]);await store.flushCacheFills();assert.equal(fills,1);
 assert.deepEqual(left,[{pool,snapshot,observedAt:123}]);assert.deepEqual(right,[{pool:other,snapshot,observedAt:123}]);
 assert.equal(store.activity().sharedReads.sqlState.pending,0);
});

test('SQL depth is delivered before a blocked fill, stays shared until failure, then retries without renewing observedAt',async()=>{
 let rejectFill!:(e:Error)=>void,queries=0,fills=0;const reports:any[]=[],ready:any[]=[];
 const gate=new Promise<never>((_,reject)=>rejectFill=reject);
 const reads={isReady:true,mGet:async(keys:string[])=>keys.map(()=>null)};
 const writes={isReady:true,multi:()=>{const tx={eval(){return tx;},exec:()=>{fills++;return fills===1?gate:Promise.resolve([1]);}};return tx;}};
 const db={end:async()=>{},getConnection:async()=>({execute:async()=>{queries++;return [[{pool_id:recordId(pool),body:stringifyCandidates(snapshot),observed_at:123}]];},release(){}})};
 const store=new (MysqlRedisPoolStore as any)(db,reads,reads,writes,(code:string,details:any)=>reports.push({code,...details})) as MysqlRedisPoolStore;
 assert.deepEqual(await store.byIdentity(56,[pool],rows=>{ready.push(...rows);}),[{pool,snapshot,observedAt:123}]);
 await new Promise<void>(r=>setImmediate(r));assert.equal(fills,1);assert.equal(ready.length,1);
 const joined=await Promise.all(Array.from({length:10},()=>store.byIdentity(56,[pool])));
 assert.equal(queries,1);assert.ok(joined.every(rows=>rows[0].observedAt===123));
 rejectFill(Error('REDIS_CONNECTION_RESET'));await store.flushCacheFills();
 assert.equal(store.activity().sharedReads.sqlState.pending,0);assert.equal(store.activity().cacheFills.pending,0);
 assert.equal(store.activity().cacheFills.failed,1);assert.ok(reports.some(r=>r.code==='REDIS_CACHE_FILL_FAILED'&&r.stage==='state-fill'));
 assert.equal((await store.byIdentity(56,[pool]))[0].observedAt,123);await store.flushCacheFills();assert.equal(queries,2);assert.equal(fills,2);
 await store.close();
});

test('directory misses share SQL, decoding and fill, preserve caller filters, and release after failure',async()=>{
 const other:Pool={...pool,pool:a,key:{...pool.key,currency1:'0x0000000000000000000000000000000000000003'}};
 let queries=0,fills=0,release!:()=>void;const gate=new Promise<void>(r=>release=r);
 const reads={isReady:true,mGet:async(keys:string[])=>keys.map(k=>k.includes(':state:')?stringifyCandidates({snapshot,observedAt:123}):null)};
 const writes={isReady:true,multi:()=>{const tx={eval(){return tx;},exec:async()=>{fills++;await gate;throw Error('REDIS_CONNECTION_RESET');}};return tx;}};
 const db={getConnection:async()=>({execute:async()=>{queries++;return [[pool,other].map(p=>({body:stringifyCandidates(p)}))];},release(){}})};
 const store=new (MysqlRedisPoolStore as any)(db,reads,reads,writes) as MysqlRedisPoolStore;
 const first=await Promise.all([store.adjacent(56,[a]),store.adjacent(56,[a],undefined,p=>p.pool===pool.pool),store.adjacent(56,[a])]);
 assert.deepEqual(first.map(r=>r.length),[2,1,2]);assert.equal(queries,1);
 await new Promise<void>(r=>setImmediate(r));assert.equal(fills,1);
 assert.equal((await store.adjacent(56,[a])).length,2);assert.equal(queries,1,'late join while filling also shares SQL');
 release();await store.flushCacheFills();assert.equal(store.activity().sharedReads.directory.pending,0);
 assert.equal((await store.adjacent(56,[a])).length,2);await store.flushCacheFills();assert.equal(queries,2);
});

test('index generation changes start a new lookup immediately; unrelated keys are not queued',async()=>{
 let generation='0',queries=0,release!:()=>void;const gate=new Promise<void>(r=>release=r);
 const reads={isReady:true,mGet:async(keys:string[])=>keys.map(k=>k.endsWith(':generation')?generation:k.includes(':state:')?stringifyCandidates({snapshot,observedAt:123}):null)};
 const writes={isReady:true,multi:()=>{const tx={eval(){return tx;},exec:()=>gate};return tx;}};
 const db={getConnection:async()=>({execute:async()=>{queries++;return [[{body:stringifyCandidates(pool)}]];},release(){}})};
 const store=new (MysqlRedisPoolStore as any)(db,reads,reads,writes) as MysqlRedisPoolStore;
 await store.adjacent(56,[a]);generation='1';await store.adjacent(56,[a]);await store.adjacent(56,[b]);
 assert.equal(queries,3);assert.equal(store.activity().sharedReads.directory.pending,3);
 release();await store.flushCacheFills();assert.equal(store.activity().sharedReads.directory.pending,0);
});

test('SQL failures propagate, release the single flight and allow a subsequent successful query',async()=>{
 let fail=true,queries=0;
 const reads={isReady:true,mGet:async(keys:string[])=>keys.map(()=>null)};
 const writes={isReady:true,multi:()=>{const tx={eval(){return tx;},exec:async()=>[]};return tx;}};
 const db={getConnection:async()=>({execute:async()=>{queries++;if(fail)throw Error('SQL_FAILED');return [[]];},release(){}})};
 const store=new (MysqlRedisPoolStore as any)(db,reads,reads,writes) as MysqlRedisPoolStore;
 const failed=await Promise.allSettled([store.adjacent(56,[a]),store.adjacent(56,[a])]);
 assert.ok(failed.every(r=>r.status==='rejected'));assert.equal(queries,1);assert.equal(store.activity().sharedReads.directory.pending,0);
 fail=false;assert.deepEqual(await store.adjacent(56,[a]),[]);await store.flushCacheFills();assert.equal(queries,2);
});

test('closing the store clears a deferred fill without issuing Redis work or leaving a shared result',async()=>{
 let fills=0,ended=0;
 const reads={isReady:true,mGet:async(keys:string[])=>keys.map(()=>null)};
 const writes={isReady:true,multi:()=>{fills++;throw Error('UNEXPECTED_WRITE');}};
 const db={end:async()=>{ended++;},getConnection:async()=>({execute:async()=>[[{pool_id:recordId(pool),body:stringifyCandidates(snapshot),observed_at:123}]],release(){}})};
 const store=new (MysqlRedisPoolStore as any)(db,reads,reads,writes) as MysqlRedisPoolStore;
 assert.equal((await store.byIdentity(56,[pool]))[0].observedAt,123);
 await store.close();assert.equal(fills,0);assert.equal(ended,1);assert.equal(store.activity().cacheFills.pending,0);
 assert.equal(store.activity().sharedReads.sqlState.pending,0);assert.equal(store.activity().cacheFills.completed,0);
});

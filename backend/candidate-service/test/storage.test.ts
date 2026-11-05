import test from 'node:test';
import assert from 'node:assert/strict';
import { MysqlRedisPoolStore,MemoryPoolStore,CANDIDATE_CACHE_REVISION,recordId } from '../storage';
import { stringifyCandidates } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { Pool } from '../../../src/ecosystems/evm/domains/swap-aggregator/types';
import {poolIdentity} from '../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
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
test('known identities expose Redis state before an unrelated SQL miss completes',async()=>{
 const other:Pool={...pool,pool:a},ready:any[]=[];let release!:()=>void,queries=0;
 const gate=new Promise<void>(r=>release=r),cached=stringifyCandidates({observedAt:100,snapshot});
 const redis={mGet:async()=>[cached,null]};
 const db={getConnection:async()=>({execute:async()=>{queries++;await gate;return [[]];},release(){}})};
 const store=new (MysqlRedisPoolStore as any)(db,redis) as MysqlRedisPoolStore;
 const running=store.byIdentity(56,[pool,other],rows=>{ready.push(...rows);});
 await new Promise<void>(r=>setImmediate(r));
 assert.deepEqual(ready,[{pool,observedAt:100,snapshot}]);assert.equal(queries,1);
 release();const result=await running;assert.equal(result.length,2);
 assert.equal(result.find(r=>r.pool.pool===other.pool)?.observedAt,0);
});
test('cached adjacency does not wait for SQL on another token and never renews depth',async()=>{
 let release!:()=>void;const gate=new Promise<void>(r=>release=r),ready:any[]=[];
 const redis={mGet:async(keys:string[])=>keys.map(key=>
   key===`${CANDIDATE_CACHE_REVISION}:adj:56:${a}`?stringifyCandidates([pool]):
     key.includes(':state:')?stringifyCandidates({snapshot,observedAt:123}):null),
   multi:()=>{const tx={eval(){return tx;},exec:async()=>[]};return tx;}};
 const db={getConnection:async()=>({execute:async()=>{await gate;return [[]];},release(){}})};
 const store=new (MysqlRedisPoolStore as any)(db,redis) as MysqlRedisPoolStore;
 const running=store.adjacent(56,[a,b],rows=>{ready.push(...rows);});
 await new Promise<void>(r=>setImmediate(r));assert.deepEqual(ready,[{pool,snapshot,observedAt:123}]);
 release();assert.deepEqual(await running,ready);
 const memory=new MemoryPoolStore();await memory.put(56,ready);
 await memory.put(56,[{pool,observedAt:0},{pool,observedAt:100,snapshot}]);
 assert.equal(recordId((await memory.byIdentity(56,[pool]))[0].pool),recordId(pool));
 assert.equal((await memory.byIdentity(56,[pool]))[0].observedAt,123);
});

test('RPC isolation uses separate Redis keys, survives business TTL, deletes on recovery and rejects malformed state',async()=>{
 const rows=new Map<string,string>(),ttl:number[]=[];
 const redis={mGet:async(keys:string[])=>keys.map(k=>rows.get(k)??null),
  set:async(k:string,v:string,o:{PX:number})=>{rows.set(k,v);ttl.push(o.PX);},del:async(k:string)=>rows.delete(k)};
 const store=new (MysqlRedisPoolStore as any)({},redis) as MysqlRedisPoolStore;
 const key=rpcHealthKey(56,'https://rpc.test/secret'),value={version:1 as const,until:Date.now()+300000,failures:3,step:2,kind:'access' as const};
 await store.saveRpcHealth(key,value);assert.deepEqual(await store.loadRpcHealth([key]),[value]);
 assert.ok(ttl[0]>=7*86400000);assert.ok(key.startsWith('candidate:rpc-health:'));assert.doesNotMatch(key,/secret|rpc.test/);
 await store.saveRpcHealth(key,undefined);assert.deepEqual(await store.loadRpcHealth([key]),[undefined]);
 rows.set(key,JSON.stringify({...value,step:100}));await assert.rejects(store.loadRpcHealth([key]),/RECORD_INVALID/);
});

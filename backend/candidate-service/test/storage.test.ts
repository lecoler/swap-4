import test from 'node:test';
import assert from 'node:assert/strict';
import { MysqlRedisPoolStore,MemoryPoolStore,CANDIDATE_CACHE_REVISION,recordId } from '../storage';
import { stringifyCandidates } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { Pool } from '../../../src/ecosystems/evm/domains/swap-aggregator/types';
import {poolIdentity} from '../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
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
 const db={execute:async()=>{queries++;await gate;return [[]];}};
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
 const db={execute:async()=>{await gate;return [[]];}};
 const store=new (MysqlRedisPoolStore as any)(db,redis) as MysqlRedisPoolStore;
 const running=store.adjacent(56,[a,b],rows=>{ready.push(...rows);});
 await new Promise<void>(r=>setImmediate(r));assert.deepEqual(ready,[{pool,snapshot,observedAt:123}]);
 release();assert.deepEqual(await running,ready);
 const memory=new MemoryPoolStore();await memory.put(56,ready);
 await memory.put(56,[{pool,observedAt:0},{pool,observedAt:100,snapshot}]);
 assert.equal(recordId((await memory.byIdentity(56,[pool]))[0].pool),recordId(pool));
 assert.equal((await memory.byIdentity(56,[pool]))[0].observedAt,123);
});

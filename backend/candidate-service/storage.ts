import { createPool, type Pool as MysqlPool, type RowDataPacket } from 'mysql2/promise';
import { createClient } from 'redis';
import { readFile } from 'node:fs/promises';
import { parseCandidates, stringifyCandidates } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { Pool, PoolSnapshot } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { poolIdentity } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { createStaticDiscoveryCache } from '../../src/ecosystems/evm/domains/swap-aggregator/static-discovery-cache';
import { CANDIDATE_CACHE_MS } from '../../src/ecosystems/evm/config/timing';
import type { CandidateGroup } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { HistoryRoute, HistoryWrite, HistoryStore } from '../../src/ecosystems/evm/domains/swap-aggregator/history-route';
import { parseRpcHealth, type RpcHealthRecord, type RpcHealthStore } from './rpc-health';
import { StorageOperations,MYSQL_STATEMENT_LIMIT } from './storage-io';
import { RedisChannel,SharedReads,StorageProcessing,type RedisClient } from './redis-io';
import type { Reporter } from './diagnostics';

export interface PoolRecord { pool: Pool; observedAt: number; snapshot?: PoolSnapshot }
export type ReadyRows=(rows:PoolRecord[])=>void|Promise<void>;
export type PoolFilter=(pool:Pool)=>boolean;
type StoredState=Pick<PoolRecord,'snapshot'|'observedAt'>;
export interface PoolStore {
  adjacent(chainId:number,tokens:readonly string[],onReady?:ReadyRows,filter?:PoolFilter):Promise<PoolRecord[]>;
  byIdentity(chainId:number,pools:readonly Pool[],onReady?:ReadyRows):Promise<PoolRecord[]>;
  put(chainId:number,rows:readonly PoolRecord[]):Promise<void>;
  candidates(key:string):Promise<CandidateGroup[]|undefined>;
  saveCandidates(key:string,groups:CandidateGroup[],ttlMs:number):Promise<void>;
}
// Memoize deterministic identity hashing, never depth or a quote. Key by values,
// not object reference: an edited PoolKey must not reuse the previous identity.
const recordIds=createStaticDiscoveryCache<string>(20000);
export const recordId=(p:Pool)=>{
  const prefix=`${p.protocol}:${p.source.toLowerCase()}:`;
  const identity=p.protocol===2?JSON.stringify(p.key):
    p.protocol===4||p.protocol===5?JSON.stringify(p.infinityKey):p.pool;
  return recordIds(prefix+identity,()=>prefix+poolIdentity(p).toLowerCase());
};
export const CANDIDATE_CACHE_REVISION='candidate:v2:native-bridge-1:cache-5s';
const BATCH_SIZE=256, CACHE_SECONDS=CANDIDATE_CACHE_MS/1000;
const chunks=<T>(rows:readonly T[])=>Array.from({length:Math.ceil(rows.length/BATCH_SIZE)},(_,i)=>rows.slice(i*BATCH_SIZE,(i+1)*BATCH_SIZE));
const placeholders=(count:number)=>Array(count).fill('?').join(',');
const hasState=(row:PoolRecord)=>!!row.snapshot&&row.snapshot.state!==3&&row.observedAt>0;
/** Identity-only or failed observations never erase a successful snapshot. */
export function mergeRecord(old:PoolRecord|undefined,row:PoolRecord):PoolRecord {
  if(hasState(row)&&(!old||!hasState(old)||row.observedAt>old.observedAt))return row;
  return old??{pool:row.pool,observedAt:0};
}
export class MemoryPoolStore implements PoolStore, HistoryStore {
  private history=new Map<string,HistoryRoute>();
  private rows=new Map<string,PoolRecord>();
  private groups=new Map<string,{expires:number;value:CandidateGroup[]}>();
  constructor(private maxEntries=10000){}
  prune(now=Date.now()){
    for(const [key,entry] of this.groups)if(entry.expires<=now)this.groups.delete(key);
    for(const [key,entry] of this.history)if(entry.expiresAt<=now)this.history.delete(key);
  }
  activity(){return {poolRows:this.rows.size,candidateEntries:this.groups.size,historyEntries:this.history.size};}
  async adjacent(chainId:number,tokens:readonly string[],_onReady?:ReadyRows,filter?:PoolFilter) {
    const set=new Set(tokens.map(t=>t.toLowerCase()));
    return [...this.rows].filter(([key,r])=>key.startsWith(`${chainId}:`)&&(set.has(r.pool.key.currency0.toLowerCase())||set.has(r.pool.key.currency1.toLowerCase()))&&(!filter||filter(r.pool))).map(([,r])=>r);
  }
  async byIdentity(chainId:number,pools:readonly Pool[]) {
    return pools.map(p=>this.rows.get(`${chainId}:${recordId(p)}`)).filter((r):r is PoolRecord=>!!r);
  }
  async put(chainId:number,rows:readonly PoolRecord[]) {
    for(const r of rows){const id=`${chainId}:${recordId(r.pool)}`,old=this.rows.get(id);
      this.rows.delete(id);this.rows.set(id,mergeRecord(old,r));}
    while(this.rows.size>this.maxEntries)this.rows.delete(this.rows.keys().next().value!);
  }
  async candidates(key:string){const entry=this.groups.get(key);if(entry&&entry.expires>Date.now())return entry.value;this.groups.delete(key);}
  async saveCandidates(key:string,value:CandidateGroup[],ttlMs:number){this.groups.set(key,{value,expires:Date.now()+ttlMs});while(this.groups.size>256)this.groups.delete(this.groups.keys().next().value!);}
  async historical(key:string){return ['direct','derived'].map(kind=>{const k=`${key}:${kind}`,r=this.history.get(k);if(r&&r.expiresAt>Date.now())return r;this.history.delete(k);return undefined;});}
  async saveHistorical(rows:readonly HistoryWrite[]){
    for(const {key,route} of rows)if(route.expiresAt>Date.now()&&(!this.history.has(key)||this.history.get(key)!.observedAt<route.observedAt)){
      this.history.delete(key);this.history.set(key,route);
    }
    while(this.history.size>2048)this.history.delete(this.history.keys().next().value!);
  }
}

// Late SQL fills must not replace a new index or a newer depth observation.
const FILL_INDEX="if (redis.call('GET',KEYS[2]) or '0')==ARGV[1] then return redis.call('SET',KEYS[1],ARGV[2],'EX',ARGV[3]) end return false";
const FILL_STATE="local old=redis.call('GET',KEYS[1]); if old and cjson.decode(old).observedAt>=tonumber(ARGV[1]) then return old end; redis.call('SET',KEYS[1],ARGV[2],'EX',ARGV[3]); return ARGV[2]";
// The record's absolute expiresAt remains authoritative; SET PX gives the key
// only its remaining lifetime, without extending a historical quote's validity.
export const FILL_HISTORY="local old=redis.call('GET',KEYS[1]); if old and cjson.decode(old).observedAt>=tonumber(ARGV[1]) then return 0 end; redis.call('SET',KEYS[1],ARGV[2],'PX',ARGV[3]); return 1";
export class MysqlRedisPoolStore implements PoolStore, HistoryStore, RpcHealthStore {
  private writtenIdentities=new Map<string,string>();
  private operations=new StorageOperations();
  private bulk:RedisChannel;
  private history:RedisChannel;
  private processing=new StorageProcessing();
  private adjacencyReads=new SharedReads<{pools?:Pool[];generation:string}>();
  private stateReads=new SharedReads<StoredState|undefined>();
  private sqlStateReads=new SharedReads<StoredState|undefined>();
  private historyReads=new SharedReads<(HistoryRoute|undefined)[]>();
  private candidateReads=new SharedReads<CandidateGroup[]|undefined>();
  private constructor(private db:MysqlPool,private redis:RedisClient,private historyRedis:RedisClient,report:Reporter=()=>{}){
    this.bulk=new RedisChannel('bulk',redis,this.operations,report);
    this.history=new RedisChannel('history',historyRedis,this.operations,report);
  }
  activity(){
    const bulk=this.bulk.activity(),history=this.history.activity();
    return {...this.operations.activity(),writtenIdentities:this.writtenIdentities.size,redisReconnecting:bulk.reconnecting+history.reconnecting,
      redisChannels:{bulk,history},sharedReads:{adjacency:this.adjacencyReads.activity(),state:this.stateReads.activity(),sqlState:this.sqlStateReads.activity(),
        history:this.historyReads.activity(),candidates:this.candidateReads.activity()},processing:this.processing.activity()};
  }
  static async connect(mysqlUrl:string,redisUrl:string,onError:Reporter,caFile?:string) {
    let db:MysqlPool|undefined,redis:RedisClient|undefined,history:RedisClient|undefined;
    try{
      db=createPool({uri:mysqlUrl,connectionLimit:8,waitForConnections:true,queueLimit:128,connectTimeout:3000,maxPreparedStatements:MYSQL_STATEMENT_LIMIT,
        ...(caFile?{ssl:{ca:await readFile(caFile),rejectUnauthorized:true}}:{})});
      redis=createClient({url:redisUrl,socket:{connectTimeout:3000},disableOfflineQueue:true});
      history=redis.duplicate();
      redis.on('error',()=>onError('REDIS_CONNECTION',{reason:'NETWORK_ERROR',lane:'bulk'}));
      history.on('error',()=>onError('REDIS_CONNECTION',{reason:'NETWORK_ERROR',lane:'history'}));
      const connected=await Promise.allSettled([redis.connect(),history.connect()]);
      if(connected.some(r=>r.status==='rejected'))throw Error('REDIS_CONNECT_FAILED');
      const store=new MysqlRedisPoolStore(db,redis,history,onError);
      await store.operations.mysql(db,c=>c.execute('SELECT 1'));return store;
    }catch{
      if(db)await Promise.allSettled([db.end()]);if(redis?.isOpen)redis.destroy();if(history?.isOpen)history.destroy();
      throw Error('CANDIDATE_STORAGE_UNAVAILABLE');
    }
  }
  private indexKey(chainId:number,token:string){return `${CANDIDATE_CACHE_REVISION}:adj:${chainId}:${token.toLowerCase()}`;}
  private stateKey(chainId:number,pool:Pool){return `${CANDIDATE_CACHE_REVISION}:state:${chainId}:${recordId(pool)}`;}
  private async cacheStates(chainId:number,rows:readonly PoolRecord[]){
    if(!rows.length)return [];
    const tx=this.redis.multi();
    await this.processing.map('state-encode',rows,row=>tx.eval(FILL_STATE,{keys:[this.stateKey(chainId,row.pool)],
      arguments:[String(row.observedAt),stringifyCandidates({snapshot:row.snapshot,observedAt:row.observedAt}),String(CACHE_SECONDS)]}));
    const values=await this.bulk.run('state-fill',rows.length,()=>tx.exec());
    return this.processing.map('state-decode',rows,(row,i)=>({pool:row.pool,...parseCandidates(String(values[i])) as StoredState}));
  }
  async adjacent(chainId:number,tokens:readonly string[],onReady?:ReadyRows,filter?:PoolFilter) {
    const pools=new Map<string,Pool>(),rows=new Map<string,PoolRecord>();
    const consume=(found:PoolRecord[])=>{
      for(const row of found)rows.set(recordId(row.pool),mergeRecord(rows.get(recordId(row.pool)),row));
      return onReady?.(found);
    };
    for(const group of chunks([...new Set(tokens.map(t=>t.toLowerCase()))])){
      const keys=group.map(t=>this.indexKey(chainId,t));
      const cached=await this.adjacencyReads.read(keys,async fresh=>{
        const values=await this.bulk.run('adjacency',fresh.length*2,()=>this.redis.mGet(fresh.flatMap(key=>[key,`${key}:generation`])));
        return this.processing.map('adjacency-decode',fresh,(_,i)=>({pools:values[2*i]?parseCandidates(values[2*i]!) as Pool[]:undefined,generation:values[2*i+1]??'0'}));
      });
      const missing:{token:string;key:string;generation:string}[]=[];
      for(let i=0;i<group.length;i++){
        const value=cached[i];
        if(value.pools)await this.processing.map('adjacency-merge',value.pools,pool=>pools.set(recordId(pool),pool));
        else missing.push({token:group[i],key:keys[i],generation:value.generation});
      }
      // Cached adjacency and states are useful before a missing token's SQL
      // lookup completes. Both reads proceed independently.
      const cachedStates=this.byIdentity(chainId,[...pools.values()].filter(p=>!filter||filter(p)),consume);
      if(!missing.length){await cachedStates;continue;}
      await Promise.all([cachedStates,(async()=>{
      const tokens=missing.map(m=>m.token),params=placeholders(tokens.length);
      const [found]=await this.operations.mysql(this.db,c=>c.execute<RowDataPacket[]>(`SELECT body FROM candidate_pools WHERE chain_id=? AND token0 IN (${params})
        UNION SELECT body FROM candidate_pools WHERE chain_id=? AND token1 IN (${params})`,[chainId,...tokens,chainId,...tokens]));
      const data=await this.processing.map('adjacency-decode',found,r=>parseCandidates(String(r.body)) as Pool),tx=this.redis.multi();
      await this.processing.map('adjacency-merge',data,p=>pools.set(recordId(p),p));
      await this.processing.map('index-encode',missing,({token,key,generation})=>tx.eval(FILL_INDEX,{keys:[key,`${key}:generation`],arguments:[generation,
        stringifyCandidates(data.filter(p=>p.key.currency0.toLowerCase()===token||p.key.currency1.toLowerCase()===token)),String(CACHE_SECONDS)]}));
      // Keep the shared adjacency index complete; only this request's state
      // lookup is scoped. Another pair must still see all stored identities.
      await Promise.all([this.bulk.run('index-fill',missing.length*2,()=>tx.exec()),this.byIdentity(chainId,data.filter(p=>!filter||filter(p)),consume)]);
      })()]);
    }
    return [...rows.values()];
  }
  async byIdentity(chainId:number,input:readonly Pool[],onReady?:ReadyRows) {
    const pools=new Map(input.map(p=>[recordId(p),p])),rows=new Map<string,PoolRecord>();
    for(const group of chunks([...pools.values()])){
      const cached=await this.stateReads.read(group.map(p=>this.stateKey(chainId,p)),async keys=>{
        const values=await this.bulk.run('state',keys.length,()=>this.redis.mGet(keys));
        return this.processing.map('state-decode',values,value=>value?parseCandidates(value) as StoredState:undefined);
      }),missing:Pool[]=[];
      const ready:PoolRecord[]=[];
      group.forEach((pool,i)=>{
        const value=cached[i];
        if(value){const row={pool,...value};rows.set(recordId(pool),row);ready.push(row);}
        else {rows.set(recordId(pool),{pool,observedAt:0});missing.push(pool);}
      });
      if(ready.length)await onReady?.(ready);
      if(!missing.length)continue;
      const prefix=`${chainId}:`,values=await this.sqlStateReads.read(missing.map(p=>prefix+recordId(p)),async keys=>{
        const ids=keys.map(k=>k.slice(prefix.length));
        const [found]=await this.operations.mysql(this.db,c=>c.execute<RowDataPacket[]>(`SELECT pool_id,body,observed_at FROM candidate_pool_states WHERE chain_id=? AND pool_id IN (${placeholders(ids.length)})`,[chainId,...ids]));
        const states=await this.processing.map('state-decode',found,r=>({pool:pools.get(String(r.pool_id))!,snapshot:parseCandidates(String(r.body)) as PoolSnapshot,observedAt:Number(r.observed_at)}));
        const saved=new Map((await this.cacheStates(chainId,states)).map(r=>[recordId(r.pool),{snapshot:r.snapshot,observedAt:r.observedAt}]));
        return ids.map(id=>saved.get(id));
      });
      const saved=missing.flatMap((pool,i)=>values[i]?[{pool,...values[i]!}]:[]);
      for(const row of saved)rows.set(recordId(row.pool),row);
      if(saved.length)await onReady?.(saved);
    }
    return [...rows.values()];
  }
  async put(chainId:number,rows:readonly PoolRecord[]) {
    const unique=new Map<string,PoolRecord>();for(const row of rows)unique.set(recordId(row.pool),mergeRecord(unique.get(recordId(row.pool)),row));
    for(const batch of chunks([...unique.values()].sort((a,b)=>recordId(a.pool).localeCompare(recordId(b.pool))))){
      const identities=batch.map(r=>({pool:r.pool,body:stringifyCandidates(r.pool),id:`${chainId}:${recordId(r.pool)}`}));
      const changed=identities.filter(r=>this.writtenIdentities.get(r.id)!==r.body),states=batch.filter(hasState);
      let saved:PoolRecord[]=[];
      await this.operations.mysql(this.db,async connection=>{
        if(changed.length)await connection.execute(`INSERT INTO candidate_pools(chain_id,pool_id,token0,token1,body) VALUES ${changed.map(()=>'(?,?,?,?,?)').join(',')}
          ON DUPLICATE KEY UPDATE body=VALUES(body)`,changed.flatMap(({pool:p,body})=>[chainId,recordId(p),p.key.currency0.toLowerCase(),p.key.currency1.toLowerCase(),body]));
        // observed_at is assigned last; stale writes cannot replace newer state.
        if(states.length){
          await connection.execute(`INSERT INTO candidate_pool_states(chain_id,pool_id,body,observed_at) VALUES ${states.map(()=>'(?,?,?,?)').join(',')}
            ON DUPLICATE KEY UPDATE body=IF(observed_at<VALUES(observed_at),VALUES(body),body),observed_at=GREATEST(observed_at,VALUES(observed_at))`,
          states.flatMap(r=>[chainId,recordId(r.pool),stringifyCandidates(r.snapshot),r.observedAt]));
          const [found]=await connection.execute<RowDataPacket[]>(`SELECT pool_id,body,observed_at FROM candidate_pool_states WHERE chain_id=? AND pool_id IN (${placeholders(states.length)})`,[chainId,...states.map(r=>recordId(r.pool))]);
          saved=found.map(r=>({pool:unique.get(String(r.pool_id))!.pool,snapshot:parseCandidates(String(r.body)) as PoolSnapshot,observedAt:Number(r.observed_at)}));
        }
      },true);
      if(changed.length){
        const keys=new Set(changed.flatMap(({pool:p})=>[this.indexKey(chainId,p.key.currency0),this.indexKey(chainId,p.key.currency1)])),tx=this.redis.multi();
        // Generation guards write ordering; it is not cached query data.
        for(const key of keys)tx.incr(`${key}:generation`).expire(`${key}:generation`,7200).del(key);
        await this.bulk.run('index-invalidate',keys.size*2,()=>tx.exec());
      }
      await this.cacheStates(chainId,saved);
      // A failed Redis update leaves identities unacknowledged, so a later retry
      // invalidates their indices even when the SQL transaction already committed.
      for(const r of identities){this.writtenIdentities.delete(r.id);this.writtenIdentities.set(r.id,r.body);}
      while(this.writtenIdentities.size>20000)this.writtenIdentities.delete(this.writtenIdentities.keys().next().value!);
    }
  }
  async candidates(key:string){return (await this.candidateReads.read([key],async([fresh])=>{
    const data=await this.bulk.run('candidates',1,()=>this.redis.get(`${CANDIDATE_CACHE_REVISION}:groups:${fresh}`));return [data?parseCandidates(data) as CandidateGroup[]:undefined];
  }))[0];}
  async saveCandidates(key:string,groups:CandidateGroup[],ttlMs:number){
    const expiresAt=Date.now()+ttlMs,[data]=await this.processing.map('candidates-encode',[groups],stringifyCandidates);
    const remaining=expiresAt-Date.now();if(remaining<=0)return;
    await this.bulk.run('candidates-write',1,()=>this.redis.set(`${CANDIDATE_CACHE_REVISION}:groups:${key}`,data,{PX:Math.floor(remaining)}));
  }
  async historical(key:string){return (await this.historyReads.read([key],async([fresh])=>[
    (await this.history.run('history',2,()=>this.historyRedis.mGet([`${fresh}:direct`,`${fresh}:derived`]))).map(data=>data?JSON.parse(data) as HistoryRoute:undefined),
  ]))[0];}
  async loadRpcHealth(keys:string[]){
    if(!keys.length)return [];
    return (await this.bulk.run('rpc-health',keys.length,()=>this.redis.mGet(keys))).map(parseRpcHealth);
  }
  async saveRpcHealth(key:string,value:RpcHealthRecord|undefined){
    // Node health is operational state, not a pool/quote cache. Never store URLs.
    if(!value){await this.bulk.run('rpc-health-write',1,()=>this.redis.del(key));return;}
    await this.bulk.run('rpc-health-write',1,()=>this.redis.set(key,JSON.stringify(value),{PX:Math.max(7*86400000,value.until-Date.now()+86400000)}));
  }
  async saveHistorical(rows:readonly HistoryWrite[]){
    const current=rows.filter(r=>r.route.expiresAt>Date.now());if(!current.length)return;
    const tx=this.historyRedis.multi();
    for(const {key,route} of current)tx.eval(FILL_HISTORY,{keys:[key],arguments:[String(route.observedAt),JSON.stringify(route),String(Math.max(1,route.expiresAt-Date.now()))]});
    await this.history.run('history-write',current.length,()=>tx.exec());
  }
  async close(){this.bulk.close();this.history.close();await this.db.end();}
}

import { type Address, type Hex } from 'viem';
import { AggregatorClient, type AggregatorRpc } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { managerPoolId } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { Pool } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { SourcePool } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import { candidateTiming } from '../../src/ecosystems/evm/config/timing';
import { type PoolRecord, recordId, mergeRecord } from './storage';
import { WorkPriority, rpcPriority } from './work';
import type { CandidateChain } from './chains';
import {poolEncoding} from './pool-record';
import { METRIC_READER_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/metric';
import type {CandidateComputer} from './compute';
import {prepareTask} from './preparation';
import {forEachSlice} from './cpu-slices';
const ZERO = '0x0000000000000000000000000000000000000000';
const hintId = (p:SourcePool) => `${p.manager ?? ''}:${p.id}`.toLowerCase();
const rawId = (p:Pool) => p.protocol === 2 || p.protocol === 4 || p.protocol === 5 ? managerPoolId(p) : p.pool;
const asHint = (p:Pool):SourcePool => ({ id: rawId(p), protocol: p.protocol as SourcePool['protocol'], manager: p.protocol >= 2 ? p.source : undefined,
  token0: p.key.currency0, token1: p.key.currency1, key: p.key, infinityKey: p.infinityKey, observations: [], sources: [], queriedTokens: [] });
export {addressIdentityHint} from './pool-identity';
import {PoolIdentity,addressIdentityHint} from './pool-identity';
export class PoolState extends PoolIdentity {
  readonly client: AggregatorClient;
  private records = new Map<string, PoolRecord>();
  private identities = new Map<string, Pool>();
  private negatives = new Map<string, number>();
  private prepared=new Map<string,Pool>();
  private pending = new Map<string, {promise:Promise<PoolRecord | undefined>;priority:WorkPriority;at:number}>();
  activity(now=Date.now()){
    let oldestMs=0;for(const job of this.pending.values())oldestMs=Math.max(oldestMs,now-job.at);
    return {records:this.records.size,identities:this.identities.size,negatives:this.negatives.size,pending:this.pending.size,oldestMs};
  }
  constructor(chain:CandidateChain, rpc:AggregatorRpc,public computer?:CandidateComputer) { super(chain);this.client = new AggregatorClient(chain.deployment, rpc); }
  seed(rows:readonly PoolRecord[]) {
 for (const r of rows) {
 const key = recordId(r.pool),old=this.records.get(key),merged=mergeRecord(old,r);
 if(old===merged)continue;
 this.records.set(key,merged);
    this.identities.set(hintId(asHint(r.pool)), r.pool);
}
    while (this.records.size > 20000) this.records.delete(this.records.keys().next().value!);
    while (this.identities.size > 20000) this.identities.delete(this.identities.keys().next().value!);
  }
  identify(hints:readonly SourcePool[], known:readonly Pool[] = [],check:()=>void=()=>{}):Pool[] {
    const pools = new Map<string, Pool>();
    for (const p of known){check();if (this.valid(p))pools.set(recordId(p), p);}
    for (const hint of hints) { check();const pool = this.identities.get(hintId(hint)) ?? this.resolve(hint);if (pool)pools.set(recordId(pool), pool); }
    this.seed([...pools.values()].map((pool) => ({ pool, observedAt: 0 })));
    return [...pools.values()];
  }
  async identifyAsync(hints:readonly SourcePool[],known:readonly Pool[]=[],signal=AbortSignal.timeout(5000)):Promise<Pool[]>{
    if(!this.computer?.prepare)return this.identify(hints,known,()=>signal.throwIfAborted());
    // Keep previously verified partial hints on the I/O owner. Worker-local
    // identity history is optional and may disappear on thread replacement.
    const ready:Pool[]=[],missing:Pool[]=[],unresolved:SourcePool[]=[];
    await forEachSlice(hints,batch=>{for(const hint of batch){const pool=this.identities.get(hintId(hint));if(pool)ready.push(pool);else unresolved.push(hint);}},signal);
    await forEachSlice(known,batch=>{for(const pool of batch){
      if(this.verified.has(pool)){ready.push(pool);continue;}
      const saved=this.prepared.get(poolEncoding(pool));
      if(saved){this.acceptIdentity(pool);ready.push(saved);}else missing.push(pool);
    }},signal);
    const pools=missing.length||unresolved.length?await prepareTask(this.computer,{kind:'identity',input:{chainId:this.chain.profile.chainId,metric:!!this.chain.deployment.metric},hints:unresolved,known:missing},signal):[];
    await forEachSlice(pools,batch=>{for(const pool of batch)this.prepared.set(poolEncoding(pool),this.acceptIdentity(pool));},signal);
    // Worker clones have new references. Mark the matching original inputs as
    // verified too, so their next internal use needs neither encoding nor IPC.
    await forEachSlice(missing,batch=>{for(const pool of batch)if(this.prepared.has(poolEncoding(pool)))this.acceptIdentity(pool);},signal);
    while(this.prepared.size>20000)this.prepared.delete(this.prepared.keys().next().value!);
    const all=new Map<string,Pool>();
    await forEachSlice([...ready,...pools],batch=>{for(const pool of batch)all.set(recordId(pool),pool);this.seed(batch.map(pool=>({pool,observedAt:0})));},signal);
    return [...all.values()];
  }
  async read(hints:SourcePool[], known:readonly Pool[], options:{
    urgent?:boolean;cachedOnly?:boolean;onReady?:(rows:PoolRecord[])=>void|Promise<void>;signal?:AbortSignal;
  }={}):Promise<PoolRecord[]> {
    const verified=await this.identifyAsync(hints,known,options.signal);
    const all = [...verified.map(asHint), ...hints];
    const ttl = candidateTiming(this.chain.profile.chainId).depthMs, unique = [...new Map(all.map((p) => [hintId(p), p])).values()];
    const tasks:Promise<PoolRecord | undefined>[] = [], ready:PoolRecord[]=[], missing:SourcePool[] = [], resolvers:((r:PoolRecord | undefined) => void)[] = [], rejecters:((e:unknown) => void)[] = [];
    const priority=new WorkPriority(options.urgent);
    for (const hint of unique) {
      const pool = this.identities.get(hintId(hint));if (!pool && !addressIdentityHint(hint)) continue;
      if (pool) this.identities.set(hintId(hint), pool);
      // Reuse complete, fresh, same-source V2/V3 state. TVL or an isolated
      // liquidity observation is not a pricing snapshot.
      const observed = pool && this.sourceRecord(hint, pool, ttl);if (observed) this.seed([observed]);
      const cached = pool && this.records.get(recordId(pool));
      if (cached?.snapshot && Date.now() >= cached.observedAt && Date.now() - cached.observedAt < ttl) { ready.push(cached);continue; }
      if(options.cachedOnly)continue;
      const id = hintId(hint), prior = this.pending.get(id);
      if (prior) { if(options.urgent)prior.priority.promote();tasks.push(prior.promise);continue; }
      if (Date.now() - (this.negatives.get(id) ?? 0) < ttl) { tasks.push(Promise.resolve(undefined));continue; }
      missing.push(hint);const job = new Promise<PoolRecord | undefined>((resolve, reject) => { resolvers.push(resolve);rejecters.push(reject); }).finally(() => this.pending.delete(id));
      this.pending.set(id, {promise:job,priority,at:Date.now()});tasks.push(job);
    }
    if (missing.length) void rpcPriority.run(priority,()=>this.readBatch(missing)).then((rows) => rows.forEach((r, i) => resolvers[i](r)), (error) => rejecters.forEach((reject) => reject(error)));
    // Subscribe immediately, including rejection handlers, before yielding to
    // the consumer. Ready snapshots never wait behind unrelated pending pools.
    const pending=Promise.allSettled(tasks.map(async task=>{
      const row=await task;if(row)await options.onReady?.([row]);return row;
    }));
    const cached=Promise.resolve(ready.length?options.onReady?.(ready):undefined);
    const [rows]=await Promise.all([pending,cached]);
    const failed=rows.find(r=>r.status==='rejected');
    if(failed?.status==='rejected')throw failed.reason;
    return [...ready,...rows.flatMap(r=>r.status==='fulfilled'&&r.value?[r.value]:[])];
  }
  private async readBatch(hints:SourcePool[]):Promise<(PoolRecord | undefined)[]> {
    if(hints.some(h=>h.protocol===3)) {
      const metric=hints.filter(h=>h.protocol===3),ordinary=hints.filter(h=>h.protocol!==3);
      const rows=await this.client.call<{valid:boolean;token0:Address;token1:Address;balance0:bigint;balance1:bigint}[]>(
        this.chain.deployment.metric!.adapter,METRIC_READER_ABI,'readPools',[metric.map(h=>h.id)]);
      const at=Date.now(), found=new Map<string,PoolRecord|undefined>();
      metric.forEach((h,i)=>{const r=rows[i],pool=this.identities.get(hintId(h));
        const reversed=!!pool&&r?.token0.toLowerCase()===pool.key.currency1;
        if(!r?.valid||!pool||(reversed?r.token1.toLowerCase()!==pool.key.currency0:r.token0.toLowerCase()!==pool.key.currency0||r.token1.toLowerCase()!==pool.key.currency1)){this.negatives.set(hintId(h),at);return;}
        // Metric can sell from one-sided inventory. Depth is an availability
        // flag here; balances with different units must not rank oracle pools.
        found.set(hintId(h),{pool,observedAt:at,snapshot:{state:r.balance0||r.balance1?1:2,depth:r.balance0||r.balance1?1n:0n,
          reserve0:reversed?r.balance1:r.balance0,reserve1:reversed?r.balance0:r.balance1,sqrtPriceX96:0n,tick:0,lpFee:0,protocolFee:0}});
      });
      // Metric inventory is not a constant-product or CL snapshot; formulaAmount
      // deliberately leaves this protocol to the actual pool swap quotation.
      this.seed([...found.values()].filter((r):r is PoolRecord=>!!r));
      while(this.negatives.size>20000)this.negatives.delete(this.negatives.keys().next().value!);
      if(ordinary.length)(await this.readBatch(ordinary)).forEach((r,i)=>found.set(hintId(ordinary[i]),r));
      return hints.map(h=>found.get(hintId(h)));
    }
    const jobs:{ protocol: Pool['protocol'];source: Address;ids: Hex[] }[] = [], jobPools:Pool[][] = [], jobOwners:number[][] = [];
    const queries:{ protocol: 0 | 1;source: Address;reader: Address;id: Hex }[] = [], identityOwners:number[] = [];
    hints.forEach((h, i) => {
      const cached = this.identities.get(hintId(h));
      if (!cached) { queries.push({ protocol: h.protocol as 0 | 1, source: ZERO, reader: ZERO, id: h.id });identityOwners.push(i);return; }
        let at = jobs.findIndex((j) => j.source === cached.source && j.protocol === cached.protocol);
        if (at < 0) { at = jobs.length;jobs.push({ protocol: cached.protocol, source: cached.source, ids: [] });jobPools.push([]);jobOwners.push([]); }
        jobs[at].ids.push(rawId(cached));jobPools[at].push(cached);jobOwners[at].push(i);
    });
    const at = Date.now(), result = await this.client.readPoolsWithIdentity(queries, jobs), rows:(PoolRecord | undefined)[] = hints.map(() => undefined);
    const identified:{owner:number;hint:SourcePool;record:PoolRecord}[]=[];
    result.identities.forEach((row, i) => {
      const owner = identityOwners[i], hint = hints[owner];
      if (!row.valid || !hint.queriedTokens.some((t) => [row.key.currency0.toLowerCase(), row.key.currency1.toLowerCase()].includes(t.toLowerCase()))) return;
      const pool:Pool = { protocol: queries[i].protocol, source: row.source, reader: ZERO, sourceIndex: 0n, pool: hint.id as Address, key: row.key };
      identified.push({owner,hint,record:{pool,snapshot:row.snapshot,observedAt:row.readAt}});
    });
    const valid=new Set((await this.identifyAsync([],identified.map(r=>r.record.pool))).map(recordId));
    for(const row of identified)if(valid.has(recordId(row.record.pool))){rows[row.owner]=row.record;this.identities.set(hintId(row.hint),row.record.pool);}
    result.depths.forEach((batch, j) => batch[2]?.forEach((snapshot, i) => rows[jobOwners[j][i]] = { pool: jobPools[j][i], snapshot, observedAt: at }));
    rows.forEach((r, i) => { if (!r || r.snapshot?.state === 3) this.negatives.set(hintId(hints[i]), Date.now()); });
    while (this.negatives.size > 20000) this.negatives.delete(this.negatives.keys().next().value!);
    this.seed(rows.filter((r):r is PoolRecord => !!r));return rows;
  }
  private sourceRecord(h:SourcePool, pool:Pool, ttl:number):PoolRecord | undefined {
    if (pool.protocol === 1) {
      for (const l of h.observations.filter((o) => o.metric === 'liquidity')) {
        const at = l.updatedAt ?? l.fetchedAt;if (Date.now() < at || Date.now() - at >= ttl) continue;
        const get = (metric:string) => h.observations.find((o) => o.metric === metric && o.source === l.source && o.fetchedAt === l.fetchedAt && o.updatedAt === l.updatedAt)?.value;
        const price = get('sqrtPriceX96'), tick = get('tick'), fee = get('lpFee');
        if (!price || !tick || !fee || ![l.value, price, fee].every((v) => /^\d+$/.test(v)) || ! /^-?\d+$/.test(tick)) continue;
        const depth = BigInt(l.value), sqrtPriceX96 = BigInt(price), lpFee = Number(fee), t = Number(tick);
        if (depth >= 1n << 128n || sqrtPriceX96 <= 0n || sqrtPriceX96 >= 1n << 160n || !Number.isSafeInteger(t) || Math.abs(t) > 887272 || lpFee !== pool.key.fee) continue;
        return { pool, observedAt: at, snapshot: { state: depth ? 1 : 2, depth, reserve0: 0n, reserve1: 0n, sqrtPriceX96, tick: t, lpFee, protocolFee: 0 } };
      } return;
    }
    if (pool.protocol !== 0) return;
    for (const a of h.observations.filter((o) => o.metric === 'reserve0')) {
      const b = h.observations.find((o) => o.metric === 'reserve1' && o.source === a.source && o.fetchedAt === a.fetchedAt && o.updatedAt === a.updatedAt);
      const at = a.updatedAt ?? a.fetchedAt;
      if (!b || Date.now() < at || Date.now() - at >= ttl || ![a.value, b.value].every((v) => /^\d+$/.test(v))) continue;
      const reserve0 = BigInt(a.value), reserve1 = BigInt(b.value);if (reserve0 >= 1n << 112n || reserve1 >= 1n << 112n) continue;
      let depth = reserve0 * reserve1, next = (depth + 1n) / 2n;while (next < depth) { depth = next;next = (depth + reserve0 * reserve1 / depth) / 2n; }
      return { pool, observedAt: at, snapshot: { state: reserve0 && reserve1 ? 1 : 2, depth, reserve0, reserve1,
        sqrtPriceX96: 0n, tick: 0, lpFee: this.chain.profile.v2FeePips[pool.source.toLowerCase()], protocolFee: 0 } };
    }
  }

}
export { candidateRpc } from './rpc';

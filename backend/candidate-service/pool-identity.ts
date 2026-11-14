import {type Address} from 'viem';
import {bindCandidatePools} from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import {computeV2PoolAddress,computeV3PoolAddress,managerPoolId,orderedTokens} from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type {Pool} from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type {SourcePool} from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import {createStaticDiscoveryCache} from '../../src/ecosystems/evm/domains/swap-aggregator/static-discovery-cache';
import type {CandidateChain} from './chains';
import {recordId,poolEncoding,immutablePool} from './pool-record';
const ZERO='0x0000000000000000000000000000000000000000';
const rawId=(p:Pool)=>p.protocol===2||p.protocol===4||p.protocol===5?managerPoolId(p):p.pool;
export const addressIdentityHint=(h:SourcePool)=>h.sources.includes('goplus')&&(h.protocol===0||h.protocol===1)&&/^0x[\da-f]{40}$/i.test(h.id)&&h.queriedTokens.length>0;
/** Pure deterministic validation; no state snapshots, RPC or storage clients. */
export class PoolIdentity {
 private validation=createStaticDiscoveryCache<boolean>(20000);
 protected verified=new WeakSet<Pool>();
 protected acceptIdentity(pool:Pool){this.verified.add(immutablePool(pool));return pool;}
 constructor(readonly chain:CandidateChain){}
 identify(hints:readonly SourcePool[],known:readonly Pool[]=[],check:()=>void=()=>{}):Pool[]{
  const pools=new Map<string,Pool>();
  for(const pool of known){check();if(this.valid(pool))pools.set(recordId(pool),pool);}
  for(const hint of hints){check();const pool=this.resolve(hint);if(pool)pools.set(recordId(pool),pool);}
  return [...pools.values()];
 }
  protected resolve(h:SourcePool):Pool | undefined {
    const p = this.chain.profile;
    if (!h.token0 || !h.token1 || h.token0.toLowerCase() === h.token1.toLowerCase()) return;
    const [currency0, currency1] = orderedTokens(h.token0, h.token1), base = { sourceIndex: 0n, reader: ZERO as Address };
    if(h.protocol===3) {
      const metric=this.chain.deployment.metric;
      if(!metric||h.manager?.toLowerCase()!==metric.factory.toLowerCase()||!/^0x[\da-f]{40}$/i.test(h.id))return;
      return {...base,protocol:3,source:metric.factory,pool:h.id as Address,key:{currency0,currency1,fee:0,tickSpacing:0,hooks:ZERO}};
    }
    if (h.protocol === 2 || h.protocol === 4 || h.protocol === 5) {
      const source = h.protocol === 2 ? p.sources.v4Sources.find((s) => s.manager.toLowerCase() === h.manager?.toLowerCase()) :
        p.sources.infinitySources?.find((s) => s.protocol === h.protocol && s.manager.toLowerCase() === h.manager?.toLowerCase());
      const k = h.protocol === 2 ? h.key : h.infinityKey;
      if (!source || !k || k.currency0.toLowerCase() !== currency0 || k.currency1.toLowerCase() !== currency1) return;
      const pool:Pool = { ...base, protocol: h.protocol, source: source.manager, reader: 'stateView' in source ? source.stateView : source.manager, pool: ZERO,
        key: h.protocol === 2 ? h.key! : { ...h.infinityKey!, tickSpacing: 0 }, infinityKey: h.infinityKey };
      return rawId(pool).toLowerCase() === h.id.toLowerCase() && this.valid(pool) ? pool : undefined;
    }
    if (h.protocol === undefined || h.protocol === 0) for (const s of p.sources.v2Sources) {
      const hash = p.initCodeHashes[s.factory.toLowerCase()];if (!hash) continue;
      const pool:Pool = { ...base, protocol: 0, source: s.factory, pool: h.id as Address, key: { currency0, currency1, hooks: ZERO, fee: 0, tickSpacing: 0 } };
      if (computeV2PoolAddress(s.factory, currency0, currency1, hash).toLowerCase() === h.id.toLowerCase() && this.valid(pool)) return pool;
    }
    if (h.protocol === undefined || h.protocol === 1) for (const s of p.sources.v3Sources) {
      const hash = p.initCodeHashes[s.factory.toLowerCase()];if (!hash) continue;
      for (const fee of h.fee === undefined ? s.feeTiers : [h.fee]) {
        const pool:Pool = { ...base, protocol: 1, source: s.factory, pool: h.id as Address, key: { currency0, currency1, hooks: ZERO, fee, tickSpacing: 0 } };
        if (computeV3PoolAddress(s.factory, currency0, currency1, fee, hash, s.poolDeployer, s.poolType).toLowerCase() === h.id.toLowerCase() && this.valid(pool)) return pool;
      }
    }
  }
  valid(pool:Pool) {
    if(this.verified.has(pool))return true;
    const valid=this.validation(poolEncoding(pool),()=>this.validateIdentity(pool));
    if(valid)this.acceptIdentity(pool);
    return valid;
  }
  private validateIdentity(pool:Pool) {
    try {
 bindCandidatePools([pool], this.chain.deployment, { context: { recipient: this.chain.deployment.contracts.PathQuoter, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } });
      const hash = this.chain.profile.initCodeHashes[pool.source.toLowerCase()];
      if(pool.protocol===3)return /^0x[\da-f]{40}$/i.test(pool.pool)&&pool.pool!==ZERO&&pool.key.currency0!==ZERO&&pool.key.currency0.toLowerCase()<pool.key.currency1.toLowerCase();
      if (pool.protocol === 0 && hash) return computeV2PoolAddress(pool.source, pool.key.currency0, pool.key.currency1, hash).toLowerCase() === pool.pool.toLowerCase();
      if (pool.protocol === 1 && hash) {
 const s = this.chain.profile.sources.v3Sources.find((s) => s.factory.toLowerCase() === pool.source.toLowerCase())!;
        return computeV3PoolAddress(pool.source, pool.key.currency0, pool.key.currency1, pool.key.fee, hash, s.poolDeployer, s.poolType).toLowerCase() === pool.pool.toLowerCase();
}
      return pool.protocol >= 2;
    } catch { return false; }
  }
}

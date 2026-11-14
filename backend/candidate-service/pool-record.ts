import type {Pool,PoolSnapshot} from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import {poolIdentity} from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import {createStaticDiscoveryCache} from '../../src/ecosystems/evm/domains/swap-aggregator/static-discovery-cache';
import {stringifyCandidates} from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
export interface PoolRecord {pool:Pool;observedAt:number;snapshot?:PoolSnapshot}
// Static identity only. Depth/expiry are owned by PoolRecord and never memoized
// here. Weak entries live only as long as the immutable internal pool object.
const encodings=new WeakMap<Pool,string>(),immutableIds=new WeakMap<Pool,string>();
export const poolEncoding=(p:Pool)=>encodings.get(p)??stringifyCandidates([
  p.protocol,p.source,p.reader,p.sourceIndex,p.pool,
  p.key.currency0,p.key.currency1,p.key.fee,p.key.tickSpacing,p.key.hooks,
  p.infinityKey&&[p.infinityKey.currency0,p.infinityKey.currency1,p.infinityKey.hooks,p.infinityKey.poolManager,p.infinityKey.fee,p.infinityKey.parameters]
]);
export function immutablePool(p:Pool){
  if(!encodings.has(p)){
    const encoded=poolEncoding(p);
    Object.freeze(p.key);if(p.infinityKey)Object.freeze(p.infinityKey);Object.freeze(p);
    encodings.set(p,encoded);
  }
  return p;
}
// Memoize deterministic identity hashing, never depth or a quote. Key by values,
// not object reference: an edited PoolKey must not reuse the previous identity.
const recordIds=createStaticDiscoveryCache<string>(20000);
export const recordId=(p:Pool)=>{
  const saved=immutableIds.get(p);if(saved!==undefined)return saved;
  const prefix=`${p.protocol}:${p.source.toLowerCase()}:`;
  const identity=p.protocol===2?JSON.stringify(p.key):
    p.protocol===4||p.protocol===5?JSON.stringify(p.infinityKey):p.pool;
  const id=recordIds(prefix+identity,()=>prefix+poolIdentity(p).toLowerCase());
  if(encodings.has(p))immutableIds.set(p,id);
  return id;
};

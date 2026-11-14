import type {Pool,PoolSnapshot} from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import {poolIdentity} from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import {createStaticDiscoveryCache} from '../../src/ecosystems/evm/domains/swap-aggregator/static-discovery-cache';
export interface PoolRecord {pool:Pool;observedAt:number;snapshot?:PoolSnapshot}
// Memoize deterministic identity hashing, never depth or a quote. Key by values,
// not object reference: an edited PoolKey must not reuse the previous identity.
const recordIds=createStaticDiscoveryCache<string>(20000);
export const recordId=(p:Pool)=>{
  const prefix=`${p.protocol}:${p.source.toLowerCase()}:`;
  const identity=p.protocol===2?JSON.stringify(p.key):
    p.protocol===4||p.protocol===5?JSON.stringify(p.infinityKey):p.pool;
  return recordIds(prefix+identity,()=>prefix+poolIdentity(p).toLowerCase());
};

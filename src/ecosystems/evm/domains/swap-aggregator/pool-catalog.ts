import { keccak256, toHex, type Address } from 'viem';
import type { AggregatorChainProfile } from './config/profiles';
import type { DiscoveryRequest, Pool } from './types';
import { candidatePoolKey, orderedTokens } from './pool-address';

/** Generated identities only. Reserves, prices and winning routes never belong here. */
export interface PoolCatalogFile {
  chainId: number;
  verifiedAt: string;
  blockNumber: string;
  scope: string;
  tokens: Address[];
  pools: Omit<Pool, 'sourceIndex'>[];
}
export function poolCatalogScope(profile: AggregatorChainProfile, request = profile.sources): string {
  return keccak256(toHex(JSON.stringify([profile.chainId, request.v2Sources, request.v3Sources, request.v4Sources,
    request.infinitySources ?? [], profile.initCodeHashes, profile.catalogRevision ?? '']).toLowerCase()));
}

export function indexPoolCatalog(file: PoolCatalogFile, profile: AggregatorChainProfile, request: DiscoveryRequest | AggregatorChainProfile['sources'] = profile.sources) {
  if (file.chainId !== profile.chainId || file.scope !== poolCatalogScope(profile, request)) return undefined;
  const byPair = new Map<string, Pool[]>();
  for (const entry of file.pools) {
    const sources = entry.protocol === 0 ? request.v2Sources : entry.protocol === 1 ? request.v3Sources
      : entry.protocol === 2 ? request.v4Sources : request.infinitySources ?? [];
    const index = sources.findIndex((s) => ('factory' in s ? s.factory : s.manager).toLowerCase() === entry.source.toLowerCase()
      && (!('protocol' in s) || s.protocol === entry.protocol));
    if (index < 0) continue;
    const key = orderedTokens(entry.key.currency0, entry.key.currency1).join(':');
    const pools = byPair.get(key) ?? [];
    pools.push({ ...entry, sourceIndex: BigInt(index) });byPair.set(key, pools);
  }
  const ids = new Set(file.pools.map((p) => candidatePoolKey({ ...p, sourceIndex: 0n })));
  return {
    pair: (a: Address, b: Address) => byPair.get(orderedTokens(a, b).join(':')),
    // Unlisted pairs use discovery normally. HTTP/classifier/fixed-leg identities
    // are merged separately and must never pass through this probe-only filter.
    filter: (probes: readonly Pool[]) => probes.filter((p) => !byPair.has(orderedTokens(p.key.currency0, p.key.currency1).join(':')) || ids.has(candidatePoolKey(p))),
  };
}
export type PoolCatalog = NonNullable<ReturnType<typeof indexPoolCatalog>>;

const loaders: Record<number, () => Promise<{ default: unknown }>> = {
  860621: () => import('./pool-catalogs/pgp.json'),
  196: () => import('./pool-catalogs/xlayer.json'),
  42161: () => import('./pool-catalogs/arbitrum.json'),
  56: () => import('./pool-catalogs/bsc.json'),
  8453: () => import('./pool-catalogs/base.json'),
  1: () => import('./pool-catalogs/ethereum.json'),
  4663: () => import('./pool-catalogs/robinhood.json'),
};
const loaded = new Map<number, Promise<PoolCatalogFile | undefined>>();
const indices = new Map<number, { scope: string; value: PoolCatalog | undefined }>();
export async function loadPoolCatalog(profile: AggregatorChainProfile, request: AggregatorChainProfile['sources'] = profile.sources) {
  const scope = poolCatalogScope(profile, request), cached = indices.get(profile.chainId);
  if (cached?.scope === scope) return cached.value;
  let pending = loaded.get(profile.chainId);
  if (!pending) {
    pending = loaders[profile.chainId]?.().then((module) => module.default as PoolCatalogFile).catch(() => {
      loaded.delete(profile.chainId);return undefined;
    }) ?? Promise.resolve(undefined);
    loaded.set(profile.chainId, pending);
  }
  const file = await pending;
  if (!file) return undefined;
  const value = indexPoolCatalog(file, profile, request);
  indices.set(profile.chainId, { scope, value });return value;
}

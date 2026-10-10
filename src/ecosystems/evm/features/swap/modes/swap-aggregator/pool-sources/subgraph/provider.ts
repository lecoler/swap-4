import type { Address } from 'viem';
import { computeV4PoolId } from '../../../../../../domains/swap-aggregator/pool-address';
import { ZERO_ADDRESS } from '../../../../../../config/chain-addresses';
import { addr, id, keyOf, mergePools, pair, unique } from '../identity';
import { sourceScope } from '../scope';
import type { PoolSourceRequest, SourcePool, SourceProfile } from '../types';
import type { SubgraphSource } from './types';

/** A bounded query per protocol, not one HTTP request per pool. */
export function subgraphQuery(request: PoolSourceRequest, profile: SourceProfile, source: SubgraphSource): string {
  const scope = sourceScope(request, profile);
  const normalize = (a: Address) => source.protocol !== 2 && a === ZERO_ADDRESS ? profile.wrappedNative.toLowerCase() as Address : a;
  const endpoints = unique(scope.endpoints.map(normalize)).filter((t) => !scope.blocked.has(t));
  const common = unique([...scope.common].map(normalize)).filter((t) => !scope.blocked.has(t));
  const entity = source.protocol === 0 ? 'pairs' : 'pools', depth = source.protocol === 0 ? 'reserveUSD' : 'totalValueLockedUSD';
  const fields = `id token0 { id } token1 { id } ${depth} ${source.protocol === 0 ? 'reserve0 reserve1'
    : `${source.feeField} liquidity ${source.protocol === 2 ? 'tickSpacing hooks' : ''}`}`;
  const query = (alias: string, where: string, first: number) => `${alias}:${entity}(first:${first},where:{${where}},orderBy:${depth},orderDirection:desc){${fields}}`;
  // Exact pair filters avoid the broad common-token OR + TVL sort that
  // exceeded the five-second source budget in the Ethereum V3 probe.
  const pairs = new Set<string>();
  const add = (a: Address, b: Address) => {
    if (a !== b && pair(a, b) !== pair(ZERO_ADDRESS, profile.wrappedNative)) pairs.add(pair(a, b));
  };
  for (const a of endpoints) for (const b of [...endpoints, ...common]) add(a, b);
  for (const a of common) for (const b of common) add(a, b);
  const queries = [...pairs].map((value, i) => {
    const [a, b] = value.split(':');return query(`pair${i}`, `token0:"${a}",token1:"${b}"`, 8);
  });
  for (const [i, token] of endpoints.entries()) if (!scope.common.has(token) && !scope.hot.has(token) && !scope.funding.has(token)) {
    queries.push(query(`endpoint${i}a`, `token0:"${token}"`, 16), query(`endpoint${i}b`, `token1:"${token}"`, 16));
  }
  return `{_meta { hasIndexingErrors block { timestamp } } ${queries.join(' ')}}`;
}

export function parseSubgraphPools(text: string, request: PoolSourceRequest, profile: SourceProfile, source: SubgraphSource, fetchedAt: number): SourcePool[] {
  const b = JSON.parse(text);
  if (source.chainId !== request.chainId || !b?.data || b.errors?.length || b.data._meta?.hasIndexingErrors) throw new Error('SUBGRAPH_QUERY_FAILED');
  const rows = Object.entries(b.data).filter(([name]) => name !== '_meta');
  if (!rows.length || rows.some(([, value]) => !Array.isArray(value))) throw new Error('INVALID_SUBGRAPH_RESPONSE');
  const pools: SourcePool[] = [], scope = sourceScope(request, profile);
  const timestamp = Number(b.data._meta?.block?.timestamp) * 1000;
  for (const r of rows.flatMap(([, value]) => value as Record<string, unknown>[])) {
    const identity = id(r?.id), token0 = addr((r?.token0 as { id?: unknown })?.id), token1 = addr((r?.token1 as { id?: unknown })?.id);
    if (!identity || !token0 || !token1 || token0 >= token1 || scope.blocked.has(token0) || scope.blocked.has(token1)
      || identity.length !== (source.protocol === 2 ? 66 : 42)) continue;
    let key;
    if (source.protocol === 2) {
      if (!source.manager || !profile.managers.some((m) => m.toLowerCase() === source.manager)) continue;
      key = keyOf(token0, token1, r[source.feeField], r.tickSpacing, r.hooks);
      // Some V4 subgraphs report the current LP fee. Recover the dynamic flag only
      // when the complete key hashes to the indexed PoolId.
      if (!key || computeV4PoolId(key) !== identity) key = keyOf(token0, token1, 0x800000, r.tickSpacing, r.hooks);
      if (!key || computeV4PoolId(key) !== identity) continue;
    }
    const rawFee = r[source.feeField], fee = rawFee == null ? undefined : Number(rawFee);
    if (source.protocol === 1 && (!Number.isInteger(fee) || fee! < 0 || fee! > 1_000_000)) continue;
    const observations: SourcePool['observations'] = [];
    for (const [metric, field] of (source.protocol === 0 ? [['usd', 'reserveUSD'], ['reserve0', 'reserve0'], ['reserve1', 'reserve1']]
      : [['usd', 'totalValueLockedUSD'], ['liquidity', 'liquidity']]) as ['usd' | 'reserve0' | 'reserve1' | 'liquidity', string][]) {
      const value = r[field];
      if (typeof value === 'string' && /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value)))
        observations.push({ source: 'subgraph', metric, value, fetchedAt, updatedAt: Number.isFinite(timestamp) && timestamp > 0 ? timestamp : undefined });
    }
    pools.push({ id: identity, protocol: source.protocol, manager: source.manager, token0, token1, key,
      fee: key?.fee ?? fee, queriedTokens: scope.endpoints, sources: ['subgraph'], observations });
  }
  return mergePools([pools]);
}

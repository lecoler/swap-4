import { parseUnits, type Address } from 'viem';
import { computeV2PoolAddress, computeV3PoolAddress, computeV4PoolId, isInfinity } from '../../../../../../domains/swap-aggregator/pool-address';
import { ZERO_ADDRESS } from '../../../../../../config/chain-addresses';
import { addr, id, keyOf, mergePools, pair, unique } from '../identity';
import { sourceScope } from '../scope';
import type { PoolSourceRequest, SourcePool, SourceProfile } from '../types';
import type { SubgraphSource } from './types';

/** A bounded query per protocol, not one HTTP request per pool. */
export function subgraphQuery(request: PoolSourceRequest, profile: SourceProfile, source: SubgraphSource): string {
  return subgraphRequest(request, profile, source).query;
}

/** One complete POST per protocol; upgraded proxies may reuse its common-to-common roots. */
export function subgraphRequest(request: PoolSourceRequest, profile: SourceProfile, source: SubgraphSource): {
  query: string; extensions?: { commonPools: number };
} {
  const scope = sourceScope(request, profile);
  const normalize = (a: Address) => source.protocol <= 1 && a === ZERO_ADDRESS ? profile.wrappedNative.toLowerCase() as Address : a;
  const endpoints = unique(scope.endpoints.map(normalize)).filter((t) => !scope.blocked.has(t));
  const common = unique([...scope.common].map(normalize)).filter((t) => !scope.blocked.has(t));
  const bin = source.protocol === 5, token0Field = bin ? 'tokenX' : 'token0', token1Field = bin ? 'tokenY' : 'token1';
  const messari = source.schema === 'messari-v3';
  const entity = source.protocol === 0 ? 'pairs' : bin ? 'lbpairs' : messari ? 'liquidityPools' : 'pools';
  const depth = source.protocol === 0 ? 'reserveUSD' : bin ? 'reserveX' : 'totalValueLockedUSD';
  // Infinity identities use the existing batched on-chain reader. Bin has no USD TVL field.
  const fields = messari ? 'id inputTokens { id } totalValueLockedUSD fees { feeType feePercentage }'
    : bin ? 'id token0:tokenX { id } token1:tokenY { id } reserve0:reserveX reserve1:reserveY'
    : `id token0 { id } token1 { id } ${depth} ${source.protocol === 0 ? 'reserve0 reserve1'
      : source.protocol === 4 ? 'liquidity' : `${source.feeField} liquidity ${source.protocol === 2 ? 'tickSpacing hooks' : ''}`}`;
  const query = (alias: string, where: string, first: number, order = depth) => `${alias}:${entity}(first:${first},where:{${where}},orderBy:${order},orderDirection:desc){${fields}}`;
  // Build the same endpoint/common pair scope for address and pair queries.
  const pairs = new Set<string>();
  const add = (a: Address, b: Address) => {
    if (a !== b && pair(a, b) !== pair(ZERO_ADDRESS, profile.wrappedNative)) pairs.add(pair(a, b));
  };
  for (const a of endpoints) for (const b of [...endpoints, ...common]) add(a, b);
  for (const a of common) for (const b of common) add(a, b);
  const lookup = source.protocol === 0 ? source.v2PoolLookup : source.protocol === 1 ? source.v3PoolLookup : undefined;
  const fees = source.protocol === 1 ? source.v3PoolLookup?.feeTiers : undefined;
  const reusable = (value: string) => value.split(':').every((token) => common.includes(token as Address));
  const poolIds = (values: string[]) => lookup ? unique(values.flatMap((value) => {
    const [a, b] = value.split(':') as [Address, Address];
    return (fees ? fees.map((fee) => computeV3PoolAddress(lookup.factory, a, b, fee, lookup.initCodeHash, source.v3PoolLookup?.poolDeployer))
      : [computeV2PoolAddress(lookup.factory, a, b, lookup.initCodeHash)]).map((address) => address.toLowerCase() as Address);
  })).sort() : [];
  // ID lookup avoids the slow currency-set scan. Endpoint discovery below
  // still finds unknown counterpart tokens and fees in this same request.
  const shared: string[] = [];
  const sortedPairs = [...pairs].sort();
  const known = (alias: string, values: string[]) => `${alias}:${entity}(first:1000,where:{id_in:${JSON.stringify(poolIds(values))}}){${fields}}`;
  const commonPairs = sortedPairs.filter(reusable), scopedPairs = sortedPairs.filter((value) => !reusable(value));
  if (lookup && commonPairs.length) shared.push(known('common0', commonPairs));
  const queries = lookup ? (scopedPairs.length || !shared.length ? [known('known', scopedPairs)] : []) : sortedPairs.flatMap((value, i) => {
    const [a, b] = value.split(':') as [Address, Address];
    const sharedPair = reusable(value);
    const field = query(sharedPair ? `common${shared.length}` : `pair${i}`, messari ? `inputTokens_contains:["${a}","${b}"]` : `${token0Field}:"${a}",${token1Field}:"${b}"`, 8);
    if (sharedPair) { shared.push(field);return []; }
    return [field];
  });
  for (const [i, token] of endpoints.entries()) if (!scope.common.has(token) && !scope.hot.has(token) && !scope.funding.has(token)) {
    if (messari) queries.push(query(`endpoint${i}`, `inputTokens_contains:["${token}"]`, 32));
    else queries.push(query(`endpoint${i}a`, `${token0Field}:"${token}"`, 16), query(`endpoint${i}b`, `${token1Field}:"${token}"`, 16, bin ? 'reserveY' : depth));
  }
  const commonFields = shared.join(' '), scopedFields = queries.join(' ');
  const body = { query: `{_meta { hasIndexingErrors block { timestamp } } ${[commonFields, scopedFields].filter(Boolean).join(' ')}}` };
  // The query already contains both parts; send only its common-prefix length.
  return shared.length ? { ...body, extensions: { commonPools: commonFields.length } } : body;
}

export function parseSubgraphPools(text: string, request: PoolSourceRequest, profile: SourceProfile, source: SubgraphSource, fetchedAt: number): SourcePool[] {
  const b = JSON.parse(text);
  if (source.chainId !== request.chainId || !b?.data || b.errors?.length || b.data._meta?.hasIndexingErrors) throw new Error('SUBGRAPH_QUERY_FAILED');
  const rows = Object.entries(b.data).filter(([name]) => name !== '_meta');
  if (!rows.length || rows.some(([, value]) => !Array.isArray(value))) throw new Error('INVALID_SUBGRAPH_RESPONSE');
  const pools: SourcePool[] = [], scope = sourceScope(request, profile);
  const timestamp = Number(b.data._meta?.block?.timestamp) * 1000;
  for (const r of rows.flatMap(([, value]) => value as Record<string, unknown>[])) {
    const tokens = source.schema === 'messari-v3' && Array.isArray(r.inputTokens) && r.inputTokens.length === 2 ? r.inputTokens : [r.token0, r.token1];
    const identity = id(r?.id), token0 = addr((tokens[0] as { id?: unknown })?.id), token1 = addr((tokens[1] as { id?: unknown })?.id);
    if (!identity || !token0 || !token1 || token0 >= token1 || scope.blocked.has(token0) || scope.blocked.has(token1)
      || identity.length !== (source.protocol >= 2 ? 66 : 42)) continue;
    if (isInfinity(source.protocol) && (!source.manager || !profile.infinitySources?.some((s) => s.protocol === source.protocol
      && s.manager.toLowerCase() === source.manager))) continue;
    let key;
    if (source.protocol === 2) {
      if (!source.manager || !profile.managers.some((m) => m.toLowerCase() === source.manager)) continue;
      key = keyOf(token0, token1, r[source.feeField], r.tickSpacing, r.hooks);
      // Some V4 subgraphs report the current LP fee. Recover the dynamic flag only
      // when the complete key hashes to the indexed PoolId.
      if (!key || computeV4PoolId(key) !== identity) key = keyOf(token0, token1, 0x800000, r.tickSpacing, r.hooks);
      if (!key || computeV4PoolId(key) !== identity) continue;
    }
    const rawFee = r[source.feeField];
    const percent = source.schema === 'messari-v3' && Array.isArray(r.fees)
      ? r.fees.find((f) => f?.feeType === 'FIXED_TRADING_FEE')?.feePercentage : undefined;
    // Messari percentages: 0.01% => fee 100. Never sum LP/protocol components
    // or round a value into a different V3 pool identity.
    const fee = source.schema === 'messari-v3'
      ? typeof percent === 'string' && /^\d+(?:\.\d{1,4})?$/.test(percent) ? Number(parseUnits(percent, 4)) : undefined
      : rawFee == null ? undefined : Number(rawFee);
    if (source.protocol === 1 && (!Number.isInteger(fee) || fee! < 0 || fee! > 1_000_000)) continue;
    if (source.schema === 'messari-v3' && source.v3PoolLookup) {
      const lookup = source.v3PoolLookup;
      if (computeV3PoolAddress(lookup.factory, token0, token1, fee!, lookup.initCodeHash, lookup.poolDeployer).toLowerCase() !== identity) continue;
    }
    const observations: SourcePool['observations'] = [];
    for (const [metric, field] of (source.protocol === 5 ? [['reserve0', 'reserve0'], ['reserve1', 'reserve1']]
      : source.protocol === 0 ? [['usd', 'reserveUSD'], ['reserve0', 'reserve0'], ['reserve1', 'reserve1']]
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

import type { Address } from 'viem';
import { ZERO_ADDRESS } from '../../../../../config/chain-addresses';
import { matchesCommonRoutePrefix } from '../../../../../domains/swap-aggregator/route-policy';
import { addr, mergePairs } from './identity';
import type { TransitSample } from './transit';
import type { PoolSourceRequest, SourcePair, SourceProfile } from './types';

export function parseQuote3Pairs(text: string, sample: TransitSample, request: PoolSourceRequest, profile: SourceProfile): SourcePair[] {
  const body = JSON.parse(text);
  if (body?.chainId !== profile.chainId || !Array.isArray(body.dexs)) throw new Error('INVALID_QUOTE3_RESPONSE');
  const normal = (a: Address) => a === ZERO_ADDRESS ? profile.wrappedNative.toLowerCase() as Address : a;
  const blocked = new Set((request.marketContext?.blocked ?? []).map((a) => normal(a.toLowerCase() as Address)));
  const boundary = { enabled: false, tokenIn: ZERO_ADDRESS, tokenOut: ZERO_ADDRESS } as const;
  const result: SourcePair[] = [];
  for (const row of body.dexs) {
    if (!Array.isArray(row?.bestPath)) continue;
    const addresses = row.bestPath.map(addr) as (Address | undefined)[];
    if (addresses.some((a) => !a)) continue;
    const path = (addresses as Address[]).map(normal).filter((a, i, all) => !i || a !== all[i - 1]);
    if (path.length < 2 || path[0] !== normal(sample.tokenIn) || path[path.length - 1] !== normal(sample.tokenOut)
      || path.length - 1 + (request.marketContext?.fixedHops ?? 0) > 4
      || new Set(path).size !== path.length || path.some((a) => blocked.has(a))) continue;
    if (!matchesCommonRoutePrefix(path, { tokenIn: sample.tokenIn, tokenOut: sample.tokenOut,
      wrappedNative: profile.wrappedNative, commonTokens: profile.common, first: boundary, last: boundary })) continue;
    // Deliberately ignore amounts, ratios, exchange labels and all execution fields.
    path.slice(1).forEach((b, i) => result.push({ token0: path[i], token1: b }));
  }
  return mergePairs([result]);
}

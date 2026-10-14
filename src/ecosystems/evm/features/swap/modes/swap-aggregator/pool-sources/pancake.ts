import { addr, id, mergePools, unique } from './identity';
import type { PoolSourceRequest, SourcePool, SourceProfile } from './types';

export function pancakePair(request: PoolSourceRequest) {
  const addressA = addr(request.marketContext?.input ?? request.tokenIn);
  const addressB = addr(request.marketContext?.output ?? request.tokenOut);
  if (!addressA || !addressB || addressA === addressB
    || request.marketContext?.blocked.some((t) => t.toLowerCase() === addressA || t.toLowerCase() === addressB)) return;
  return { addressA, addressB };
}

/** Pool hints only. CREATE2 / manager identity and current depth remain owned by discovery. */
export function parsePancakePools(text: string, request: PoolSourceRequest, profile: SourceProfile, fetchedAt: number): SourcePool[] {
  const body = JSON.parse(text), endpoints = pancakePair(request);
  if (body?.chainId !== profile.chainId || !Number.isSafeInteger(body.updatedAt) || body.updatedAt <= 0 || !Array.isArray(body.pools))
    throw new Error('INVALID_PANCAKE_RESPONSE');
  if (!endpoints) return [];
  const pools: SourcePool[] = [];
  for (const row of body.pools) {
    const protocol = row?.protocol === 'v2' ? 0 : row?.protocol === 'v3' ? 1
      : row?.protocol === 'infinityCl' ? 4 : row?.protocol === 'infinityBin' ? 5 : undefined;
    if (protocol === undefined) continue;
    const token0 = addr(row.token0?.address), token1 = addr(row.token1?.address);
    const infinity = protocol === 4 || protocol === 5;
    const identity = id(infinity ? row.id : row.address), manager = infinity ? addr(row.poolManager) : undefined;
    if (!token0 || !token1 || token0 >= token1 || !identity || identity.length !== (infinity ? 66 : 42)) continue;
    if (infinity && !profile.infinitySources?.some((s) => s.protocol === protocol && s.manager.toLowerCase() === manager)) continue;
    if (protocol === 1 && (!Number.isInteger(row.fee) || row.fee < 0 || row.fee >= 1_000_000)) continue;
    const observations: SourcePool['observations'] = [];
    for (const metric of ['reserve0', 'reserve1', 'liquidity'] as const) {
      const value = row[metric];
      if (typeof value === 'string' && /^\d+$/.test(value)) observations.push({
        source: 'pancake', metric, value, fetchedAt, updatedAt: body.updatedAt,
      });
    }
    // Infinity fee can be a current/composite fee. Missing hook parameters cannot
    // form a PoolKey; retain the PoolId for the existing batched identity reader.
    pools.push({ id: identity, protocol, manager, token0, token1, fee: protocol === 1 ? row.fee : undefined,
      queriedTokens: unique([endpoints.addressA, endpoints.addressB]), sources: ['pancake'], observations });
  }
  return mergePools([pools]);
}

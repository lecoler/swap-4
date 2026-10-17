import { addr, id, mergePools, unique } from './identity';
import { toHex, type Address, type Hex } from 'viem';
import { computeInfinityPoolId } from '../../../../../domains/swap-aggregator/pool-address';
import type { InfinityKey } from '../../../../../domains/swap-aggregator/types';
import type { PoolSourceRequest, SourcePool, SourceProfile } from './types';

const ZERO = '0x0000000000000000000000000000000000000000';
function infinityKeyOf(row: { dynamic?: unknown; fee?: unknown; hooks?: unknown; hooksRegistrationBitmap?: unknown;
  tickSpacing?: unknown; binStep?: unknown }, protocol: 4 | 5, currency0: Address, currency1: Address,
  poolManager: Address, poolId: Hex): InfinityKey | undefined {
  if (typeof row.dynamic !== 'boolean') return;
  const hooks = row.hooks === undefined ? ZERO : addr(row.hooks);
  const step = protocol === 4 ? row.tickSpacing : row.binStep;
  const fee = row.dynamic ? 0x800000 : row.fee;
  const bitmap = row.hooksRegistrationBitmap ?? 0;
  if (!hooks || typeof step !== 'number' || !Number.isInteger(step) || step <= 0 || step > (protocol === 4 ? 32767 : 65535)
    || typeof fee !== 'number' || !Number.isInteger(fee) || fee < 0 || !row.dynamic && fee > 1_000_000
    || !(typeof bitmap === 'number' && Number.isInteger(bitmap) && bitmap >= 0 && bitmap <= 65535
      || typeof bitmap === 'string' && /^0x[\da-f]{1,4}$/i.test(bitmap))) return;
  const key = { currency0, currency1, hooks, poolManager, fee,
    parameters: toHex(BigInt(step) << 16n | BigInt(bitmap), { size: 32 }) };
  // Missing zero-valued fields or composite fee observations are accepted only
  // when the reconstructed key hashes to the exact advertised pool identity.
  return computeInfinityPoolId(key) === poolId ? key : undefined;
}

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
    const infinityKey = infinity ? infinityKeyOf(row, protocol, token0, token1, manager!, identity) : undefined;
    // Unresolved identities remain hints; no extra request is made here.
    pools.push({ id: identity, protocol, manager, token0, token1, infinityKey, fee: protocol === 1 ? row.fee : infinityKey?.fee,
      queriedTokens: unique([endpoints.addressA, endpoints.addressB]), sources: ['pancake'], observations });
  }
  return mergePools([pools]);
}

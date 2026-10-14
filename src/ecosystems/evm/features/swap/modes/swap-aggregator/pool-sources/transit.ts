import type { Address } from 'viem';
import { computeV4PoolId } from '../../../../../domains/swap-aggregator/pool-address';
import { addr, id, keyOf, mergePools, unique } from './identity';
import type { PoolSourceRequest, SourcePool, SourceProfile } from './types';

export interface TransitSample { tokenIn: Address; tokenOut: Address; decimalsIn: number; decimalsOut: number; amountIn: string }
export function transitSample(request: PoolSourceRequest, profile: SourceProfile, amounts = profile.transit?.sampleAmounts): TransitSample | undefined {
  const tokenIn = addr(request.marketContext?.input ?? request.tokenIn), tokenOut = addr(request.marketContext?.output ?? request.tokenOut);
  const decimals = { ...profile.tokenDecimals, ...request.tokenDecimals };
  if (!tokenIn || !tokenOut || tokenIn === tokenOut || request.marketContext?.blocked.some((t) => [tokenIn, tokenOut].includes(t))) return;
  const decimalsIn = decimals[tokenIn], decimalsOut = decimals[tokenOut];
  if (![decimalsIn, decimalsOut].every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) return;
  const amountIn = amounts?.[tokenIn] ?? (10n ** BigInt(decimalsIn)).toString();
  if (!/^[1-9]\d*$/.test(amountIn) || BigInt(amountIn) >= 1n << 256n) return;
  return { tokenIn, tokenOut, decimalsIn, decimalsOut, amountIn };
}
export function parseTransitPools(text: string, sample: TransitSample, profile: SourceProfile): SourcePool[] {
  const b = JSON.parse(text);
  if (b?.schemaVersion !== 1 || b.chainId !== profile.chainId || addr(b.tokenIn) !== sample.tokenIn
    || addr(b.tokenOut) !== sample.tokenOut || !['ready', 'empty'].includes(b.status) || b.coverage !== 'partial' || !Array.isArray(b.pools)) throw new Error('INVALID_TRANSIT_RESPONSE');
  const pools: SourcePool[] = [];
  for (const r of b.pools) {
    const identity = id(r?.id), token0 = addr(r?.token0), token1 = addr(r?.token1), protocol = r?.protocol;
    if (!identity || !token0 || !token1 || token0 >= token1 || ![0, 1, 2].includes(protocol)) continue;
    const manager = protocol === 2 ? addr(r.manager) : undefined;
    if (protocol === 2 ? identity.length !== 66 || !manager || !profile.managers.some((m) => m.toLowerCase() === manager)
      : identity.length !== 42 || !addr(r.factory)) continue;
    const key = r.key && keyOf(r.key.currency0, r.key.currency1, r.key.fee, r.key.tickSpacing, r.key.hooks);
    if (r.key && (!key || key.currency0 !== token0 || key.currency1 !== token1 || computeV4PoolId(key) !== identity)) continue;
    const fee = Number.isInteger(r.fee) && r.fee >= 0 && r.fee <= 1_000_000 ? r.fee as number : undefined;
    // Explicit projection: no upstream calldata, spender, HookData or quote amounts.
    pools.push({ id: identity, protocol, manager, token0, token1, key, fee: key?.fee ?? fee,
      queriedTokens: unique([sample.tokenIn, sample.tokenOut]), observations: [], sources: ['transit'] });
  }
  return mergePools([pools]);
}

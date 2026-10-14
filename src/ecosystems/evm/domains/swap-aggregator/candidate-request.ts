import type { Address } from 'viem';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { getAggregatorProfile } from './config/profiles';
import type { Boundary, DiscoveryRequest } from './types';

export const EMPTY_BOUNDARY: Boundary = {
  enabled: false,
  internalMarket: false,
  tokenIn: ZERO_ADDRESS,
  tokenOut: ZERO_ADDRESS,
  pool: {
    protocol: 0,
    source: ZERO_ADDRESS,
    reader: ZERO_ADDRESS,
    pool: ZERO_ADDRESS,
    key: { currency0: ZERO_ADDRESS, currency1: ZERO_ADDRESS, fee: 0, tickSpacing: 0, hooks: ZERO_ADDRESS },
    sourceIndex: 0n,
  },
  adapter: ZERO_ADDRESS,
  data: '0x',
};

export function createDiscoveryRequest(
  chainId: number,
  tokenIn: Address,
  tokenOut: Address,
  options: { intermediates?: readonly Address[]; maxHops?: bigint } = {},
): DiscoveryRequest {
  const profile = getAggregatorProfile(chainId);
  return {
    ...profile.sources,
    tokenIn,
    tokenOut,
    intermediates: options.intermediates ?? profile.intermediates,
    maxHops: options.maxHops ?? BigInt(profile.maxHops),
    wrappedNative: profile.wrappedNative,
  };
}

import type { Address } from 'viem';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { ROBINHOOD_AGGREGATOR_PROFILE } from './config/robinhood/profile';
import { ROBINHOOD_AGGREGATOR_SOURCES } from './config/robinhood/sources';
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

export function createRobinhoodDiscoveryRequest(
  tokenIn: Address,
  tokenOut: Address,
  options: { intermediates?: readonly Address[]; maxHops?: bigint } = {},
): DiscoveryRequest {
  return {
    ...ROBINHOOD_AGGREGATOR_SOURCES,
    tokenIn,
    tokenOut,
    intermediates: options.intermediates ?? ROBINHOOD_AGGREGATOR_PROFILE.intermediates,
    maxHops: options.maxHops ?? BigInt(ROBINHOOD_AGGREGATOR_PROFILE.maxHops),
    wrappedNative: ROBINHOOD_AGGREGATOR_PROFILE.wrappedNative,
  };
}

// The outer endpoints always describe the user's whole trade. Boundary tokens
// constrain one leg and must never overwrite those original endpoints.
export function buildCandidateCall(
  request: DiscoveryRequest,
  constraints: { first?: Boundary; last?: Boundary } = {},
) {
  const first = constraints.first?.enabled ? constraints.first : undefined;
  const last = constraints.last?.enabled ? constraints.last : undefined;
  if (first?.internalMarket || last?.internalMarket) {
    return { functionName: 'findCandidatesWithInternal', args: [request, first ?? EMPTY_BOUNDARY, last ?? EMPTY_BOUNDARY] } as const;
  }
  if (first && last) return { functionName: 'findCandidatesWithBoundaryPools', args: [request, first, last] } as const;
  if (first) return { functionName: 'findCandidatesWithFirstPool', args: [request, first] } as const;
  if (last) return { functionName: 'findCandidatesWithLastPool', args: [request, last] } as const;
  return { functionName: 'findCandidates', args: [request] } as const;
}

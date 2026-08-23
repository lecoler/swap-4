import { encodeAbiParameters, keccak256, zeroHash } from 'viem';
import type { RouteFiOnchainRoute, RouteFiOnchainRouteLeg } from '../../../routefi/onchain/types';

export function hashUnifiedV7RouteLegs(
  legs: readonly RouteFiOnchainRouteLeg[],
): RouteFiOnchainRoute {
  let legsHash: `0x${string}` = zeroHash;
  let poolHopCount = 0;
  for (const leg of legs) {
    poolHopCount += leg.poolHops;
    legsHash = keccak256(encodeAbiParameters([
      { type: 'bytes32' },
      { type: 'uint8' },
      { type: 'bytes32' },
      { type: 'address' },
      { type: 'address' },
      { type: 'address' },
      { type: 'address' },
      { type: 'uint24' },
      { type: 'bytes32' },
      { type: 'uint8' },
    ], [
      legsHash,
      leg.protocolType,
      leg.venueKey,
      leg.adapter,
      leg.tokenIn,
      leg.tokenOut,
      leg.pool,
      leg.fee,
      keccak256(leg.adapterData),
      leg.poolHops,
    ]));
  }
  if (poolHopCount > 255) throw new Error('UNIFIED_ROUTE_HOPS_EXCEEDED');
  return {
    legs: [...legs],
    poolHopCount,
    routeHash: keccak256(encodeAbiParameters(
      [{ type: 'uint8' }, { type: 'bytes32' }],
      [poolHopCount, legsHash],
    )),
  };
}

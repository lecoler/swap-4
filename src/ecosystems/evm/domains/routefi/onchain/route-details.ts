import { ZERO_ADDRESS } from '../../../config/chains';
import type { Address } from '../../trading/types';
import { decodeRouteFiAdapterData, type RouteFiDecodedV4Pool } from './adapter-data';
import {
  ProtocolType,
  routeFiProtocolLabel,
  type RouteFiVenuePresentation,
} from './protocol-label';
import type { RouteFiOnchainRoute } from './types';

export interface RouteFiAdvancedRouteDetails {
  routeHash: `0x${string}`;
  poolHopCount: number;
  legs: RouteFiAdvancedRouteLegDetail[];
}

export interface RouteFiAdvancedRouteLegDetail {
  index: number;
  protocolType: number;
  protocolLabel: string;
  protocolIconSrc?: string;
  venueKey: `0x${string}`;
  adapter: Address;
  tokenIn: Address;
  tokenOut: Address;
  poolAddress?: Address;
  poolId?: `0x${string}`;
  fee: number;
  poolHops: number;
  decoded?: RouteFiDecodedV4Pool;
  decodeStatus: 'none' | 'ok' | 'error';
  decodeError?: string;
}

function isZeroAddress(address: Address): boolean {
  return address.toLowerCase() === ZERO_ADDRESS;
}

function shouldShowPoolAddress(protocolType: number, pool: Address): boolean {
  return protocolType !== ProtocolType.NATIVE_BRIDGE && !isZeroAddress(pool);
}

export function buildRouteFiAdvancedRouteDetails(
  route: RouteFiOnchainRoute,
  presentation?: RouteFiVenuePresentation,
): RouteFiAdvancedRouteDetails {
  return {
    routeHash: route.routeHash,
    poolHopCount: route.poolHopCount,
    legs: route.legs.map((leg, index) => {
      const decoded = decodeRouteFiAdapterData(leg);
      const decodedPool = decoded.kind === 'pancake-infinity' || decoded.kind === 'uniswap-v4' ? decoded : undefined;

      return {
        index,
        protocolType: leg.protocolType,
        protocolLabel: routeFiProtocolLabel(leg, presentation),
        protocolIconSrc:
          presentation?.venueMetadata?.[leg.venueKey.toLowerCase()]?.iconSrc,
        venueKey: leg.venueKey,
        adapter: leg.adapter,
        tokenIn: leg.tokenIn,
        tokenOut: leg.tokenOut,
        // V4/Infinity 的 leg.pool 可能是 address(0)；native bridge 不是池子，不能展示 pool。
        poolAddress: shouldShowPoolAddress(leg.protocolType, leg.pool) ? leg.pool : undefined,
        poolId: decodedPool?.poolId,
        fee: leg.fee,
        poolHops: leg.poolHops,
        decoded: decodedPool,
        decodeStatus: decoded.kind === 'decode-error' ? 'error' : decoded.kind === 'none' ? 'none' : 'ok',
        decodeError: decoded.kind === 'decode-error' ? decoded.message : undefined,
      };
    }),
  };
}

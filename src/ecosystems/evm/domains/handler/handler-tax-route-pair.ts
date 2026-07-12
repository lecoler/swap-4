import { decodeAbiParameters, encodeAbiParameters, parseAbiParameters } from 'viem';
import { ProtocolType } from '../routefi/onchain/protocol-label';
import type { RouteFiOnchainRoute, RouteFiOnchainRouteLeg } from '../routefi/onchain/types';

const ZERO_ROUTE_HASH = `0x${'0'.repeat(64)}` as const;
const V2_PATH_PARAMETERS = parseAbiParameters('address[] path');
const V3_PATH_PARAMETERS = parseAbiParameters('bytes path');
const V3_SINGLE_HOP_HEX_LENGTH = 86;

export type HandlerTaxReverseRouteFailure =
  | 'unsupported-route-shape'
  | 'unsupported-protocol'
  | 'invalid-adapter-data'
  | 'route-token-mismatch'
  | 'route-fee-mismatch';

export type HandlerTaxReverseRouteResult =
  | { ok: true; route: RouteFiOnchainRoute }
  | { ok: false; reason: HandlerTaxReverseRouteFailure };

type HandlerTaxReverseRouteError = Extract<HandlerTaxReverseRouteResult, { ok: false }>;

function sameAddress(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

function reverseV2AdapterData(leg: RouteFiOnchainRouteLeg): HandlerTaxReverseRouteError | `0x${string}` {
  try {
    const [path] = decodeAbiParameters(V2_PATH_PARAMETERS, leg.adapterData);
    if (path.length !== 2) return { ok: false, reason: 'invalid-adapter-data' };
    if (!sameAddress(path[0], leg.tokenIn) || !sameAddress(path[1], leg.tokenOut)) {
      return { ok: false, reason: 'route-token-mismatch' };
    }
    return encodeAbiParameters(V2_PATH_PARAMETERS, [[path[1], path[0]]]);
  } catch {
    return { ok: false, reason: 'invalid-adapter-data' };
  }
}

function reverseV3AdapterData(leg: RouteFiOnchainRouteLeg): HandlerTaxReverseRouteError | `0x${string}` {
  try {
    const [path] = decodeAbiParameters(V3_PATH_PARAMETERS, leg.adapterData);
    const raw = path.slice(2);
    if (raw.length !== V3_SINGLE_HOP_HEX_LENGTH) return { ok: false, reason: 'invalid-adapter-data' };

    const tokenIn = `0x${raw.slice(0, 40)}`;
    const feeHex = raw.slice(40, 46);
    const tokenOut = `0x${raw.slice(46)}`;
    if (!sameAddress(tokenIn, leg.tokenIn) || !sameAddress(tokenOut, leg.tokenOut)) {
      return { ok: false, reason: 'route-token-mismatch' };
    }
    if (Number.parseInt(feeHex, 16) !== leg.fee) return { ok: false, reason: 'route-fee-mismatch' };

    const reversedPath = `0x${raw.slice(46)}${feeHex}${raw.slice(0, 40)}` as const;
    return encodeAbiParameters(V3_PATH_PARAMETERS, [reversedPath]);
  } catch {
    return { ok: false, reason: 'invalid-adapter-data' };
  }
}

function isFailure(
  value: HandlerTaxReverseRouteError | `0x${string}`,
): value is HandlerTaxReverseRouteError {
  return typeof value !== 'string';
}

export function reverseHandlerTaxRoute(buyRoute: RouteFiOnchainRoute): HandlerTaxReverseRouteResult {
  if (buyRoute.legs.length !== 1 || buyRoute.poolHopCount !== 1 || buyRoute.legs[0]?.poolHops !== 1) {
    return { ok: false, reason: 'unsupported-route-shape' };
  }

  const leg = buyRoute.legs[0];
  const adapterData = leg.protocolType === ProtocolType.PANCAKE_V2
    ? reverseV2AdapterData(leg)
    : leg.protocolType === ProtocolType.PANCAKE_V3
      ? reverseV3AdapterData(leg)
      : { ok: false, reason: 'unsupported-protocol' } as const;
  if (isFailure(adapterData)) return adapterData;

  return {
    ok: true,
    route: {
      legs: [{
        ...leg,
        tokenIn: leg.tokenOut,
        tokenOut: leg.tokenIn,
        adapterData,
      }],
      poolHopCount: 1,
      routeHash: ZERO_ROUTE_HASH,
    },
  };
}

export function areHandlerTaxRoutesPaired(
  buyRoute: RouteFiOnchainRoute,
  sellRoute: RouteFiOnchainRoute,
): boolean {
  if (/^0x0{64}$/i.test(buyRoute.routeHash) || /^0x0{64}$/i.test(sellRoute.routeHash)) return false;
  const reversed = reverseHandlerTaxRoute(buyRoute);
  if (!reversed.ok || sellRoute.legs.length !== 1 || sellRoute.poolHopCount !== reversed.route.poolHopCount) return false;

  const expected = reversed.route.legs[0];
  const actual = sellRoute.legs[0];
  return actual.protocolType === expected.protocolType
    && actual.fee === expected.fee
    && actual.poolHops === expected.poolHops
    && sameAddress(actual.venueKey, expected.venueKey)
    && sameAddress(actual.adapter, expected.adapter)
    && sameAddress(actual.tokenIn, expected.tokenIn)
    && sameAddress(actual.tokenOut, expected.tokenOut)
    && sameAddress(actual.pool, expected.pool)
    && actual.adapterData.toLowerCase() === expected.adapterData.toLowerCase();
}

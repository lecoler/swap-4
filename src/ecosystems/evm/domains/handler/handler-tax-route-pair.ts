import { decodeAbiParameters, encodeAbiParameters, parseAbiParameters } from 'viem';
import { ProtocolType } from '../routefi/onchain/protocol-label';
import type { RouteFiOnchainRoute, RouteFiOnchainRouteLeg } from '../routefi/onchain/types';

const ZERO_ROUTE_HASH = `0x${'0'.repeat(64)}` as const;
const V2_PATH_PARAMETERS = parseAbiParameters('address[] path');
const V3_PATH_PARAMETERS = parseAbiParameters('bytes path');
const V3_SINGLE_HOP_HEX_LENGTH = 86;
const MAX_ROUTE_LEGS = 4;
const HANDLER_TAX_SUPPORTED_PROTOCOLS = new Set<number>([
  ProtocolType.PANCAKE_V2,
  ProtocolType.PANCAKE_V3,
  ProtocolType.INFINITY,
  ProtocolType.UNISWAP_V4,
]);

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

export type HandlerTaxRouteFamily =
  | 'paired-route-candidate'
  | 'independent-route-candidate'
  | 'unsupported';

export interface HandlerTaxRouteClassification {
  readonly family: HandlerTaxRouteFamily;
  readonly independentProtocolTypes: readonly number[];
}

function sameAddress(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

export function inspectHandlerTaxBuyRoute(
  route: RouteFiOnchainRoute,
  tokenIn: string,
  tokenOut: string,
): HandlerTaxRouteClassification {
  if (
    route.legs.length === 0
    || route.legs.length > MAX_ROUTE_LEGS
    || route.poolHopCount <= 0
    || /^0x0{64}$/i.test(route.routeHash)
    || !sameAddress(route.legs[0].tokenIn, tokenIn)
    || !sameAddress(route.legs[route.legs.length - 1].tokenOut, tokenOut)
  ) return { family: 'unsupported', independentProtocolTypes: [] };

  let poolHopCount = 0;
  const independentProtocolTypes = new Set<number>();
  for (let index = 0; index < route.legs.length; index += 1) {
    const leg = route.legs[index];
    poolHopCount += leg.poolHops;
    if (!HANDLER_TAX_SUPPORTED_PROTOCOLS.has(leg.protocolType)) {
      return { family: 'unsupported', independentProtocolTypes: [] };
    }
    if (leg.protocolType === ProtocolType.INFINITY || leg.protocolType === ProtocolType.UNISWAP_V4) {
      independentProtocolTypes.add(leg.protocolType);
    }
    if (index + 1 < route.legs.length && !sameAddress(leg.tokenOut, route.legs[index + 1].tokenIn)) {
      return { family: 'unsupported', independentProtocolTypes: [] };
    }
  }
  if (poolHopCount !== route.poolHopCount) {
    return { family: 'unsupported', independentProtocolTypes: [] };
  }
  return independentProtocolTypes.size
    ? {
        family: 'independent-route-candidate',
        independentProtocolTypes: [...independentProtocolTypes],
      }
    : { family: 'paired-route-candidate', independentProtocolTypes: [] };
}

export function classifyHandlerTaxBuyRoute(
  route: RouteFiOnchainRoute,
  tokenIn: string,
  tokenOut: string,
): HandlerTaxRouteFamily {
  return inspectHandlerTaxBuyRoute(route, tokenIn, tokenOut).family;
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
  const legCount = buyRoute.legs.length;
  if (
    legCount === 0
    || legCount > MAX_ROUTE_LEGS
    || buyRoute.poolHopCount !== legCount
    || buyRoute.legs.some((leg) => leg.poolHops !== 1)
  ) {
    return { ok: false, reason: 'unsupported-route-shape' };
  }

  for (let index = 0; index + 1 < legCount; index += 1) {
    if (!sameAddress(buyRoute.legs[index].tokenOut, buyRoute.legs[index + 1].tokenIn)) {
      return { ok: false, reason: 'route-token-mismatch' };
    }
  }

  const reversedLegs: RouteFiOnchainRouteLeg[] = [];
  for (const leg of [...buyRoute.legs].reverse()) {
    const adapterData = leg.protocolType === ProtocolType.PANCAKE_V2
      ? reverseV2AdapterData(leg)
      : leg.protocolType === ProtocolType.PANCAKE_V3
        ? reverseV3AdapterData(leg)
        : { ok: false, reason: 'unsupported-protocol' } as const;
    if (isFailure(adapterData)) return adapterData;
    reversedLegs.push({
      ...leg,
      tokenIn: leg.tokenOut,
      tokenOut: leg.tokenIn,
      adapterData,
    });
  }

  return {
    ok: true,
    route: {
      legs: reversedLegs,
      poolHopCount: buyRoute.poolHopCount,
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
  if (
    !reversed.ok
    || sellRoute.legs.length !== reversed.route.legs.length
    || sellRoute.poolHopCount !== reversed.route.poolHopCount
  ) return false;

  return sellRoute.legs.every((actual, index) => {
    const expected = reversed.route.legs[index];
    return actual.protocolType === expected.protocolType
      && actual.fee === expected.fee
      && actual.poolHops === expected.poolHops
      && sameAddress(actual.venueKey, expected.venueKey)
      && sameAddress(actual.adapter, expected.adapter)
      && sameAddress(actual.tokenIn, expected.tokenIn)
      && sameAddress(actual.tokenOut, expected.tokenOut)
      && sameAddress(actual.pool, expected.pool)
      && actual.adapterData.toLowerCase() === expected.adapterData.toLowerCase();
  });
}

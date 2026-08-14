import { getAddress, isAddress, isHex } from 'viem';
import { routeFiProtocolLabel } from '../../../routefi/onchain/protocol-label';
import type {
  BscInternalAggregatorIntent,
  BscInternalAggregatorRoute,
  BscInternalAggregatorRouteLeg,
  Hex,
} from './bsc-internal-aggregator-types';

export const EMPTY_ROUTE_HASH = `0x${'00'.repeat(32)}` as Hex;

function sameAddress(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

export function bscInternalAggregatorPlatformLabel(
  kind: BscInternalAggregatorIntent['kind'],
): string {
  if (kind === 'fourmeme') return 'FourMeme';
  if (kind === 'openfour') return 'OpenFour';
  if (kind === 'flap') return 'Flap';
  return 'Cheese';
}

export function buildBscInternalAggregatorProtocolLabels(
  route: BscInternalAggregatorRoute,
  intent: BscInternalAggregatorIntent,
): string[] {
  // RoutePath 按数组下标将 badge 绑定到每一跳；内盘与普通池必须逐腿投影，不能用一个聚合摘要占位。
  return route.legs.map((leg) => (
    leg.protocolType === 7
      ? bscInternalAggregatorPlatformLabel(intent.kind)
      : routeFiProtocolLabel(leg)
  ));
}

function assertUint(value: number, max: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) {
    throw new Error(`BSC_INTERNAL_AGGREGATOR_${label}_OUT_OF_RANGE`);
  }
}

function assertLegShape(leg: BscInternalAggregatorRouteLeg): void {
  assertUint(leg.protocolType, 255, 'PROTOCOL_TYPE');
  assertUint(leg.fee, 0xff_ffff, 'FEE');
  assertUint(leg.poolHops, 255, 'POOL_HOPS');
  if (leg.poolHops <= 0) throw new Error('BSC_INTERNAL_AGGREGATOR_POOL_HOPS_INVALID');
  for (const address of [leg.adapter, leg.tokenIn, leg.tokenOut, leg.pool]) {
    if (!isAddress(address)) throw new Error('BSC_INTERNAL_AGGREGATOR_ROUTE_ADDRESS_INVALID');
  }
  if (!isHex(leg.venueKey) || leg.venueKey.length !== 66 || !isHex(leg.adapterData)) {
    throw new Error('BSC_INTERNAL_AGGREGATOR_ROUTE_BYTES_INVALID');
  }
}

export function buildBscInternalMarketLeg(
  intent: BscInternalAggregatorIntent,
): BscInternalAggregatorRouteLeg {
  const isSell = intent.direction === 'sell';
  return {
    protocolType: 7,
    venueKey: intent.venueKey,
    adapter: getAddress(intent.adapterAddress),
    tokenIn: getAddress(isSell ? intent.mainTokenAddress : intent.settlementRouteTokenAddress),
    tokenOut: getAddress(isSell ? intent.settlementRouteTokenAddress : intent.mainTokenAddress),
    pool: getAddress(intent.mainTokenAddress),
    fee: 0,
    adapterData: intent.adapterData,
    poolHops: 1,
  };
}

export function validateBscInternalAggregatorOrdinaryLegs(
  legs: readonly BscInternalAggregatorRouteLeg[],
  intent: BscInternalAggregatorIntent,
): BscInternalAggregatorRouteLeg[] {
  if (!legs.length) throw new Error('BSC_INTERNAL_AGGREGATOR_NO_ORDINARY_ROUTE');
  const normalized = legs.map((leg) => ({ ...leg }));
  for (let index = 0; index < normalized.length; index += 1) {
    const leg = normalized[index]!;
    assertLegShape(leg);
    if (leg.protocolType === 7) throw new Error('BSC_INTERNAL_AGGREGATOR_DUPLICATE_INTERNAL_LEG');
    if (sameAddress(leg.tokenIn, intent.mainTokenAddress) || sameAddress(leg.tokenOut, intent.mainTokenAddress)) {
      throw new Error('BSC_INTERNAL_AGGREGATOR_MAIN_TOKEN_IN_ORDINARY_ROUTE');
    }
    const next = normalized[index + 1];
    if (next && !sameAddress(leg.tokenOut, next.tokenIn)) {
      throw new Error('BSC_INTERNAL_AGGREGATOR_ROUTE_DISCONNECTED');
    }
  }
  const expectedInput = intent.direction === 'sell'
    ? intent.settlementRouteTokenAddress
    : intent.routeInputTokenAddress;
  const expectedOutput = intent.direction === 'sell'
    ? intent.routeOutputTokenAddress
    : intent.settlementRouteTokenAddress;
  if (!sameAddress(normalized[0]!.tokenIn, expectedInput)) {
    throw new Error('BSC_INTERNAL_AGGREGATOR_ROUTE_INPUT_CHANGED');
  }
  if (!sameAddress(normalized[normalized.length - 1]!.tokenOut, expectedOutput)) {
    throw new Error('BSC_INTERNAL_AGGREGATOR_SETTLEMENT_CHANGED');
  }
  return normalized;
}

export function appendBscInternalMarketLeg(input: {
  intent: BscInternalAggregatorIntent;
  ordinaryLegs?: readonly BscInternalAggregatorRouteLeg[];
}): BscInternalAggregatorRoute {
  const direct = sameAddress(
    input.intent.direction === 'sell'
      ? input.intent.routeOutputTokenAddress
      : input.intent.routeInputTokenAddress,
    input.intent.settlementRouteTokenAddress,
  );
  const ordinaryLegs = direct
    ? []
    : validateBscInternalAggregatorOrdinaryLegs(input.ordinaryLegs ?? [], input.intent);
  const internalLeg = buildBscInternalMarketLeg(input.intent);
  const legs = input.intent.direction === 'sell'
    ? [internalLeg, ...ordinaryLegs]
    : [...ordinaryLegs, internalLeg];
  const poolHopCount = legs.reduce((sum, leg) => sum + leg.poolHops, 0);
  assertUint(poolHopCount, 255, 'POOL_HOP_COUNT');
  return { legs, poolHopCount, routeHash: EMPTY_ROUTE_HASH };
}

export function buildBscInternalOnlyRoute(
  intent: BscInternalAggregatorIntent,
): BscInternalAggregatorRoute {
  return {
    legs: [buildBscInternalMarketLeg(intent)],
    poolHopCount: 1,
    routeHash: EMPTY_ROUTE_HASH,
  };
}

export function validateBscInternalOnlyRoute(
  route: BscInternalAggregatorRoute,
  intent: BscInternalAggregatorIntent,
  expectedHash?: Hex,
): BscInternalAggregatorRoute {
  if (route.legs.length !== 1 || route.poolHopCount !== 1) {
    throw new Error('BSC_INTERNAL_AGGREGATOR_INTERNAL_ONLY_ROUTE_INVALID');
  }
  const [actual] = route.legs;
  const expected = buildBscInternalMarketLeg(intent);
  assertLegShape(actual!);
  if (
    actual!.protocolType !== expected.protocolType
    || !sameAddress(actual!.adapter, expected.adapter)
    || !sameAddress(actual!.tokenIn, expected.tokenIn)
    || !sameAddress(actual!.tokenOut, expected.tokenOut)
    || !sameAddress(actual!.pool, expected.pool)
    || actual!.venueKey.toLowerCase() !== expected.venueKey.toLowerCase()
    || actual!.adapterData.toLowerCase() !== expected.adapterData.toLowerCase()
    || actual!.fee !== expected.fee
    || actual!.poolHops !== expected.poolHops
    || !isHex(route.routeHash)
    || route.routeHash.length !== 66
    || (expectedHash && route.routeHash.toLowerCase() !== expectedHash.toLowerCase())
  ) throw new Error('BSC_INTERNAL_AGGREGATOR_INTERNAL_ONLY_ROUTE_CHANGED');
  return route;
}

export function validateBscInternalAggregatorRoute(
  route: BscInternalAggregatorRoute,
  intent: BscInternalAggregatorIntent,
  expectedHash?: Hex,
): BscInternalAggregatorRoute {
  if (!route.legs.length) throw new Error('BSC_INTERNAL_AGGREGATOR_ROUTE_EMPTY');
  assertUint(route.poolHopCount, 255, 'POOL_HOP_COUNT');
  if (!isHex(route.routeHash) || route.routeHash.length !== 66) {
    throw new Error('BSC_INTERNAL_AGGREGATOR_ROUTE_HASH_INVALID');
  }
  let internalCount = 0;
  let hopCount = 0;
  route.legs.forEach((leg, index) => {
    assertLegShape(leg);
    hopCount += leg.poolHops;
    const next = route.legs[index + 1];
    if (next && !sameAddress(leg.tokenOut, next.tokenIn)) {
      throw new Error('BSC_INTERNAL_AGGREGATOR_ROUTE_DISCONNECTED');
    }
    if (leg.protocolType !== 7) return;
    internalCount += 1;
    const expectedInternalIndex = intent.direction === 'sell' ? 0 : route.legs.length - 1;
    const expectedInternalInput = intent.direction === 'sell'
      ? intent.mainTokenAddress
      : intent.settlementRouteTokenAddress;
    const expectedInternalOutput = intent.direction === 'sell'
      ? intent.settlementRouteTokenAddress
      : intent.mainTokenAddress;
    if (
      index !== expectedInternalIndex
      || !sameAddress(leg.adapter, intent.adapterAddress)
      || !sameAddress(leg.tokenIn, expectedInternalInput)
      || !sameAddress(leg.tokenOut, expectedInternalOutput)
      || !sameAddress(leg.pool, intent.mainTokenAddress)
      || leg.venueKey.toLowerCase() !== intent.venueKey.toLowerCase()
      || leg.adapterData.toLowerCase() !== intent.adapterData.toLowerCase()
      || leg.fee !== 0
      || leg.poolHops !== 1
    ) throw new Error('BSC_INTERNAL_AGGREGATOR_INTERNAL_LEG_CHANGED');
  });
  if (internalCount !== 1) throw new Error('BSC_INTERNAL_AGGREGATOR_INTERNAL_LEG_COUNT_INVALID');
  if (hopCount !== route.poolHopCount) throw new Error('BSC_INTERNAL_AGGREGATOR_POOL_HOP_COUNT_CHANGED');
  if (!sameAddress(route.legs[0]!.tokenIn, intent.routeInputTokenAddress)) {
    throw new Error('BSC_INTERNAL_AGGREGATOR_ROUTE_INPUT_CHANGED');
  }
  if (!sameAddress(route.legs[route.legs.length - 1]!.tokenOut, intent.routeOutputTokenAddress)) {
    throw new Error('BSC_INTERNAL_AGGREGATOR_ROUTE_OUTPUT_CHANGED');
  }
  if (expectedHash && route.routeHash.toLowerCase() !== expectedHash.toLowerCase()) {
    throw new Error('BSC_INTERNAL_AGGREGATOR_ROUTE_HASH_CHANGED');
  }
  return route;
}

export function projectBscInternalAggregatorRouteTokens(
  route: BscInternalAggregatorRoute,
): string[] {
  const result: string[] = [];
  for (const address of [route.legs[0]?.tokenIn, ...route.legs.map((leg) => leg.tokenOut)]) {
    if (!address || sameAddress(result[result.length - 1] ?? '', address)) continue;
    result.push(address);
  }
  return result;
}

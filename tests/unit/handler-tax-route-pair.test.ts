import { decodeAbiParameters, encodeAbiParameters, parseAbiParameters } from 'viem';
import { describe, expect, it } from 'vitest';
import {
  areHandlerTaxRoutesPaired,
  inspectHandlerTaxBuyRoute,
  reverseHandlerTaxRoute,
} from '../../src/ecosystems/evm/domains/handler/handler-tax-route-pair';
import { ProtocolType } from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';
import type { RouteFiOnchainRoute } from '../../src/ecosystems/evm/domains/routefi/onchain/types';
import type { Address } from '../../src/ecosystems/evm/domains/routefi/types';

const TOKEN_A = '0x1111111111111111111111111111111111111111';
const TOKEN_B = '0x2222222222222222222222222222222222222222';
const TOKEN_C = '0x5555555555555555555555555555555555555555';
const POOL = '0x3333333333333333333333333333333333333333';
const ADAPTER = '0x4444444444444444444444444444444444444444';
const POOL_B = '0x6666666666666666666666666666666666666666';
const ADAPTER_B = '0x7777777777777777777777777777777777777777';
const ZERO_HASH = `0x${'0'.repeat(64)}` as const;
const V2_PATH = parseAbiParameters('address[] path');
const V3_PATH = parseAbiParameters('bytes path');

function route(protocolType: number, adapterData: `0x${string}`): RouteFiOnchainRoute {
  return {
    legs: [{
      protocolType,
      venueKey: `0x${'1'.repeat(64)}`,
      adapter: ADAPTER,
      tokenIn: TOKEN_A,
      tokenOut: TOKEN_B,
      pool: POOL,
      fee: protocolType === ProtocolType.PANCAKE_V3 ? 2500 : 25,
      adapterData,
      poolHops: 1,
    }],
    poolHopCount: 1,
    routeHash: `0x${'2'.repeat(64)}`,
  };
}

function encodeV2Path(tokens: readonly Address[] = [TOKEN_A, TOKEN_B]): `0x${string}` {
  return encodeAbiParameters(V2_PATH, [[...tokens]]);
}

function encodeV3Path(tokenIn: Address = TOKEN_A, tokenOut: Address = TOKEN_B, fee = 2500): `0x${string}` {
  const packed = `${tokenIn}${fee.toString(16).padStart(6, '0')}${tokenOut.slice(2)}` as `0x${string}`;
  return encodeAbiParameters(V3_PATH, [packed]);
}

function multiLegRoute(): RouteFiOnchainRoute {
  return {
    legs: [
      route(ProtocolType.PANCAKE_V3, encodeV3Path()).legs[0],
      {
        ...route(ProtocolType.PANCAKE_V2, encodeV2Path([TOKEN_B, TOKEN_C])).legs[0],
        adapter: ADAPTER_B,
        tokenIn: TOKEN_B,
        tokenOut: TOKEN_C,
        pool: POOL_B,
        adapterData: encodeV2Path([TOKEN_B, TOKEN_C]),
      },
    ],
    poolHopCount: 2,
    routeHash: `0x${'8'.repeat(64)}`,
  };
}

describe('reverseHandlerTaxRoute', () => {
  it('reverses a single-pool V2 route and its address path', () => {
    const source = route(ProtocolType.PANCAKE_V2, encodeV2Path());
    const result = reverseHandlerTaxRoute(source);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.route).toMatchObject({ poolHopCount: 1, routeHash: ZERO_HASH });
    expect(result.route.legs[0]).toMatchObject({
      protocolType: ProtocolType.PANCAKE_V2,
      adapter: ADAPTER,
      tokenIn: TOKEN_B,
      tokenOut: TOKEN_A,
      pool: POOL,
      fee: 25,
      poolHops: 1,
    });
    const [path] = decodeAbiParameters(V2_PATH, result.route.legs[0].adapterData);
    expect(path.map((address) => address.toLowerCase())).toEqual([TOKEN_B, TOKEN_A]);
  });

  it('reverses a single-pool V3 route and its packed path', () => {
    const source = route(ProtocolType.PANCAKE_V3, encodeV3Path());
    const result = reverseHandlerTaxRoute(source);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.route.legs[0]).toMatchObject({
      protocolType: ProtocolType.PANCAKE_V3,
      tokenIn: TOKEN_B,
      tokenOut: TOKEN_A,
      pool: POOL,
      fee: 2500,
    });
    const [path] = decodeAbiParameters(V3_PATH, result.route.legs[0].adapterData);
    expect(path.toLowerCase()).toBe(`${TOKEN_B}0009c4${TOKEN_A.slice(2)}`);
  });

  it('reverses a continuous mixed V2/V3 route in reverse leg order', () => {
    const result = reverseHandlerTaxRoute(multiLegRoute());

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.route).toMatchObject({ poolHopCount: 2, routeHash: ZERO_HASH });
    expect(result.route.legs).toHaveLength(2);
    expect(result.route.legs[0]).toMatchObject({
      protocolType: ProtocolType.PANCAKE_V2,
      adapter: ADAPTER_B,
      tokenIn: TOKEN_C,
      tokenOut: TOKEN_B,
      pool: POOL_B,
    });
    expect(result.route.legs[1]).toMatchObject({
      protocolType: ProtocolType.PANCAKE_V3,
      adapter: ADAPTER,
      tokenIn: TOKEN_B,
      tokenOut: TOKEN_A,
      pool: POOL,
    });
    const [v2Path] = decodeAbiParameters(V2_PATH, result.route.legs[0].adapterData);
    const [v3Path] = decodeAbiParameters(V3_PATH, result.route.legs[1].adapterData);
    expect(v2Path.map((address) => address.toLowerCase())).toEqual([TOKEN_C, TOKEN_B]);
    expect(v3Path.toLowerCase()).toBe(`${TOKEN_B}0009c4${TOKEN_A.slice(2)}`);
  });

  it.each([
    ['empty route', { ...route(0, encodeV2Path()), legs: [] }],
    ['discontinuous legs', { ...multiLegRoute(), legs: [multiLegRoute().legs[1], multiLegRoute().legs[0]] }],
    ['more than four legs', { ...multiLegRoute(), legs: Array.from({ length: 5 }, () => multiLegRoute().legs[0]), poolHopCount: 5 }],
    ['multi-hop leg', { ...route(0, encodeV2Path()), legs: [{ ...route(0, encodeV2Path()).legs[0], poolHops: 2 }], poolHopCount: 2 }],
    ['unknown protocol', route(ProtocolType.INFINITY, '0x')],
    ['V2 multi-token path', route(ProtocolType.PANCAKE_V2, encodeV2Path([TOKEN_A, POOL, TOKEN_B]))],
    ['V3 malformed path', route(ProtocolType.PANCAKE_V3, encodeAbiParameters(V3_PATH, ['0x1234']))],
    ['V2 token mismatch', route(ProtocolType.PANCAKE_V2, encodeV2Path([POOL, TOKEN_B]))],
    ['V3 fee mismatch', route(ProtocolType.PANCAKE_V3, encodeV3Path(TOKEN_A, TOKEN_B, 500))],
  ])('rejects %s', (_label, source) => {
    expect(reverseHandlerTaxRoute(source)).toMatchObject({ ok: false });
  });
});

describe('inspectHandlerTaxBuyRoute', () => {
  it('preserves the actual scoped protocol types for independent tax selection', () => {
    expect(inspectHandlerTaxBuyRoute(
      route(ProtocolType.UNISWAP_V4, '0x'),
      TOKEN_A,
      TOKEN_B,
    )).toEqual({
      family: 'independent-route-candidate',
      independentProtocolTypes: [ProtocolType.UNISWAP_V4],
    });
    expect(inspectHandlerTaxBuyRoute(
      route(ProtocolType.INFINITY, '0x'),
      TOKEN_A,
      TOKEN_B,
    )).toEqual({
      family: 'independent-route-candidate',
      independentProtocolTypes: [ProtocolType.INFINITY],
    });
  });

  it('keeps a V2/V4 mixed route scoped to V4 without treating V2 as independent', () => {
    const source = multiLegRoute();
    source.legs[1] = {
      ...source.legs[1],
      protocolType: ProtocolType.UNISWAP_V4,
      adapterData: '0x',
    };

    expect(inspectHandlerTaxBuyRoute(source, TOKEN_A, TOKEN_C)).toEqual({
      family: 'independent-route-candidate',
      independentProtocolTypes: [ProtocolType.UNISWAP_V4],
    });
  });

  it('classifies V2/V3 routes as paired candidates and rejects unknown protocols', () => {
    expect(inspectHandlerTaxBuyRoute(multiLegRoute(), TOKEN_A, TOKEN_C)).toEqual({
      family: 'paired-route-candidate',
      independentProtocolTypes: [],
    });
    expect(inspectHandlerTaxBuyRoute(
      route(ProtocolType.CUSTOM_ROUTER, '0x'),
      TOKEN_A,
      TOKEN_B,
    )).toEqual({
      family: 'unsupported',
      independentProtocolTypes: [],
    });
  });
});

describe('areHandlerTaxRoutesPaired', () => {
  it('accepts only the hashed reverse of the same V2 pool route', () => {
    const buyRoute = route(ProtocolType.PANCAKE_V2, encodeV2Path());
    const reversed = reverseHandlerTaxRoute(buyRoute);
    expect(reversed.ok).toBe(true);
    if (!reversed.ok) return;
    const sellRoute = { ...reversed.route, routeHash: `0x${'9'.repeat(64)}` as `0x${string}` };

    expect(areHandlerTaxRoutesPaired(buyRoute, sellRoute)).toBe(true);
    expect(areHandlerTaxRoutesPaired(buyRoute, {
      ...sellRoute,
      legs: [{ ...sellRoute.legs[0], pool: '0x7777777777777777777777777777777777777777' }],
    })).toBe(false);
    expect(areHandlerTaxRoutesPaired(buyRoute, {
      ...sellRoute,
      legs: [{ ...sellRoute.legs[0], adapterData: encodeV2Path() }],
    })).toBe(false);
    expect(areHandlerTaxRoutesPaired(buyRoute, { ...sellRoute, routeHash: ZERO_HASH })).toBe(false);
  });

  it('accepts a hashed multi-leg route only when every pool is reversed in reverse order', () => {
    const buyRoute = multiLegRoute();
    const reversed = reverseHandlerTaxRoute(buyRoute);
    expect(reversed.ok).toBe(true);
    if (!reversed.ok) return;
    const sellRoute = { ...reversed.route, routeHash: `0x${'9'.repeat(64)}` as `0x${string}` };

    expect(areHandlerTaxRoutesPaired(buyRoute, sellRoute)).toBe(true);
    expect(areHandlerTaxRoutesPaired(buyRoute, {
      ...sellRoute,
      legs: [...sellRoute.legs].reverse(),
    })).toBe(false);
    expect(areHandlerTaxRoutesPaired(buyRoute, {
      ...sellRoute,
      legs: sellRoute.legs.map((leg, index) => index === 1 ? { ...leg, pool: POOL_B } : leg),
    })).toBe(false);
  });
});

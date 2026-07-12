import { decodeAbiParameters, encodeAbiParameters, parseAbiParameters } from 'viem';
import { describe, expect, it } from 'vitest';
import {
  areHandlerTaxRoutesPaired,
  reverseHandlerTaxRoute,
} from '../../src/ecosystems/evm/domains/handler/handler-tax-route-pair';
import { ProtocolType } from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';
import type { RouteFiOnchainRoute } from '../../src/ecosystems/evm/domains/routefi/onchain/types';
import type { Address } from '../../src/ecosystems/evm/domains/routefi/types';

const TOKEN_A = '0x1111111111111111111111111111111111111111';
const TOKEN_B = '0x2222222222222222222222222222222222222222';
const POOL = '0x3333333333333333333333333333333333333333';
const ADAPTER = '0x4444444444444444444444444444444444444444';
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

  it.each([
    ['empty route', { ...route(0, encodeV2Path()), legs: [] }],
    ['multiple legs', { ...route(0, encodeV2Path()), legs: [...route(0, encodeV2Path()).legs, ...route(0, encodeV2Path()).legs] }],
    ['multiple pool hops', { ...route(0, encodeV2Path()), poolHopCount: 2 }],
    ['unknown protocol', route(ProtocolType.INFINITY, '0x')],
    ['V2 multi-token path', route(ProtocolType.PANCAKE_V2, encodeV2Path([TOKEN_A, POOL, TOKEN_B]))],
    ['V3 malformed path', route(ProtocolType.PANCAKE_V3, encodeAbiParameters(V3_PATH, ['0x1234']))],
    ['V2 token mismatch', route(ProtocolType.PANCAKE_V2, encodeV2Path([POOL, TOKEN_B]))],
    ['V3 fee mismatch', route(ProtocolType.PANCAKE_V3, encodeV3Path(TOKEN_A, TOKEN_B, 500))],
  ])('rejects %s', (_label, source) => {
    expect(reverseHandlerTaxRoute(source)).toMatchObject({ ok: false });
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
});

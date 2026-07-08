import { describe, expect, it } from 'vitest';
import { encodeAbiParameters, parseAbiParameters } from 'viem';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { buildRouteFiAdvancedRouteDetails } from '../../src/ecosystems/evm/domains/routefi/onchain/route-details';
import { routeFiVenueKey } from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';
import type { RouteFiOnchainRoute } from '../../src/ecosystems/evm/domains/routefi/onchain/types';

const emptyBytes32 = `0x${'0'.repeat(64)}` as const;

function baseRoute(overrides: Partial<RouteFiOnchainRoute> = {}): RouteFiOnchainRoute {
  return {
    legs: [
      {
        protocolType: 1,
        venueKey: routeFiVenueKey('PANCAKE_V3'),
        adapter: '0x0000000000000000000000000000000000000010',
        tokenIn: '0x0000000000000000000000000000000000000002',
        tokenOut: '0x0000000000000000000000000000000000000003',
        pool: '0x0000000000000000000000000000000000000004',
        fee: 2500,
        adapterData: '0x',
        poolHops: 1,
      },
    ],
    poolHopCount: 1,
    routeHash: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    ...overrides,
  };
}

function encodeUniswapV4AdapterData() {
  return encodeAbiParameters(
    parseAbiParameters(
      '(bytes32 poolId, bytes32 venueKey, address poolManager, address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks, bytes hookData, bytes32 hookDataHash, bool quoteEnabled, bool swapEnabled, uint8 hookStatus, bytes extraData) pool, bool zeroForOne',
    ),
    [
      {
        poolId: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        venueKey: routeFiVenueKey('UNISWAP_V4'),
        poolManager: '0x0000000000000000000000000000000000000011',
        currency0: '0x0000000000000000000000000000000000000012',
        currency1: '0x0000000000000000000000000000000000000013',
        fee: 3000,
        tickSpacing: 60,
        hooks: '0x0000000000000000000000000000000000000014',
        hookData: '0x',
        hookDataHash: emptyBytes32,
        quoteEnabled: true,
        swapEnabled: true,
        hookStatus: 0,
        extraData: '0x',
      },
      true,
    ],
  );
}

describe('buildRouteFiAdvancedRouteDetails', () => {
  it('keeps v2 and v3 pool addresses from route legs', () => {
    const details = buildRouteFiAdvancedRouteDetails(baseRoute());

    expect(details.routeHash).toBe('0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    expect(details.poolHopCount).toBe(1);
    expect(details.legs[0]).toMatchObject({
      index: 0,
      protocolLabel: 'Pancake V3',
      poolAddress: '0x0000000000000000000000000000000000000004',
      decodeStatus: 'none',
    });
  });

  it('uses decoded poolId instead of zero pool for v4-like legs', () => {
    const details = buildRouteFiAdvancedRouteDetails(
      baseRoute({
        legs: [
          {
            protocolType: 4,
            venueKey: routeFiVenueKey('UNISWAP_V4'),
            adapter: '0x0000000000000000000000000000000000000010',
            tokenIn: '0x0000000000000000000000000000000000000002',
            tokenOut: '0x0000000000000000000000000000000000000003',
            pool: ZERO_ADDRESS,
            fee: 3000,
            adapterData: encodeUniswapV4AdapterData(),
            poolHops: 1,
          },
        ],
      }),
    );

    expect(details.legs[0].poolAddress).toBeUndefined();
    expect(details.legs[0]).toMatchObject({
      protocolLabel: 'Uniswap V4',
      poolId: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      decodeStatus: 'ok',
      decoded: {
        tickSpacing: 60,
        zeroForOne: true,
      },
    });
  });

  it('keeps base leg details when adapter data decoding fails', () => {
    const details = buildRouteFiAdvancedRouteDetails(
      baseRoute({
        legs: [
          {
            protocolType: 4,
            venueKey: routeFiVenueKey('UNISWAP_V4'),
            adapter: '0x0000000000000000000000000000000000000010',
            tokenIn: '0x0000000000000000000000000000000000000002',
            tokenOut: '0x0000000000000000000000000000000000000003',
            pool: ZERO_ADDRESS,
            fee: 3000,
            adapterData: '0x1234',
            poolHops: 1,
          },
        ],
      }),
    );

    expect(details.legs[0].poolAddress).toBeUndefined();
    expect(details.legs[0].protocolLabel).toBe('Uniswap V4');
    expect(details.legs[0].decodeStatus).toBe('error');
    expect(details.legs[0].decodeError).toBeTruthy();
  });

  it('treats native bridge as a route leg without a pool address', () => {
    const details = buildRouteFiAdvancedRouteDetails(
      baseRoute({
        legs: [
          {
            protocolType: 5,
            venueKey: routeFiVenueKey('NATIVE_BRIDGE'),
            adapter: '0x0000000000000000000000000000000000000010',
            tokenIn: ZERO_ADDRESS,
            tokenOut: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
            pool: '0x0000000000000000000000000000000000000004',
            fee: 0,
            adapterData: '0x',
            poolHops: 0,
          },
        ],
        poolHopCount: 0,
      }),
    );

    expect(details.legs[0]).toMatchObject({
      protocolType: 5,
      protocolLabel: 'Native Bridge',
      poolAddress: undefined,
      decodeStatus: 'none',
    });
  });
});

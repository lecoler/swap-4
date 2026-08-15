import { describe, expect, it } from 'vitest';
import { encodeAbiParameters, parseAbiParameters } from 'viem';
import { decodeRouteFiAdapterData } from '../../src/ecosystems/evm/domains/routefi/onchain/adapter-data';
import { routeFiVenueKey } from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';

const emptyBytes32 = `0x${'0'.repeat(64)}` as const;

function encodePancakeInfinityAdapterData() {
  return encodeAbiParameters(
    parseAbiParameters(
      '(bytes32 poolId, bytes32 venueKey, address poolManager, address currency0, address currency1, address hooks, uint24 fee, int24 tickSpacing, bytes32 parameters, bytes hookData, bytes32 hookDataHash, bool quoteEnabled, bool swapEnabled, uint8 hookStatus, bytes extraData) pool, bool zeroForOne',
    ),
    [
      {
        poolId: '0x1111111111111111111111111111111111111111111111111111111111111111',
        venueKey: routeFiVenueKey('PANCAKE_INFINITY'),
        poolManager: '0x0000000000000000000000000000000000000001',
        currency0: '0x0000000000000000000000000000000000000002',
        currency1: '0x0000000000000000000000000000000000000003',
        hooks: '0x0000000000000000000000000000000000000004',
        fee: 2500,
        tickSpacing: 50,
        parameters: emptyBytes32,
        hookData: '0x',
        hookDataHash: emptyBytes32,
        quoteEnabled: true,
        swapEnabled: true,
        hookStatus: 1,
        extraData: '0x',
      },
      true,
    ],
  );
}

function encodeUniswapV4AdapterData() {
  return encodeAbiParameters(
    parseAbiParameters(
      '(bytes32 poolId, bytes32 venueKey, address poolManager, address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks, bytes hookData, bytes32 hookDataHash, bool quoteEnabled, bool swapEnabled, uint8 hookStatus, bytes extraData) pool, bool zeroForOne',
    ),
    [
      {
        poolId: '0x2222222222222222222222222222222222222222222222222222222222222222',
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
        swapEnabled: false,
        hookStatus: 2,
        extraData: '0x',
      },
      false,
    ],
  );
}

describe('decodeRouteFiAdapterData', () => {
  it('does not decode v2 or v3 adapter data', () => {
    expect(decodeRouteFiAdapterData({ protocolType: 1, adapterData: '0x' })).toEqual({ kind: 'none' });
  });

  it('decodes pancake infinity adapter data', () => {
    const decoded = decodeRouteFiAdapterData({ protocolType: 2, adapterData: encodePancakeInfinityAdapterData() });

    expect(decoded).toEqual({
      kind: 'pancake-infinity',
      poolId: '0x1111111111111111111111111111111111111111111111111111111111111111',
      venueKey: routeFiVenueKey('PANCAKE_INFINITY'),
      poolManager: '0x0000000000000000000000000000000000000001',
      currency0: '0x0000000000000000000000000000000000000002',
      currency1: '0x0000000000000000000000000000000000000003',
      hooks: '0x0000000000000000000000000000000000000004',
      fee: 2500,
      tickSpacing: 50,
      quoteEnabled: true,
      swapEnabled: true,
      hookStatus: 1,
      zeroForOne: true,
    });
  });

  it('decodes uniswap v4 adapter data', () => {
    const decoded = decodeRouteFiAdapterData({ protocolType: 4, adapterData: encodeUniswapV4AdapterData() });

    expect(decoded).toEqual({
      kind: 'uniswap-v4',
      poolId: '0x2222222222222222222222222222222222222222222222222222222222222222',
      venueKey: routeFiVenueKey('UNISWAP_V4'),
      poolManager: '0x0000000000000000000000000000000000000011',
      currency0: '0x0000000000000000000000000000000000000012',
      currency1: '0x0000000000000000000000000000000000000013',
      hooks: '0x0000000000000000000000000000000000000014',
      fee: 3000,
      tickSpacing: 60,
      quoteEnabled: true,
      swapEnabled: false,
      hookStatus: 2,
      zeroForOne: false,
    });
  });

  it('returns a decode error instead of throwing malformed adapter data', () => {
    expect(decodeRouteFiAdapterData({ protocolType: 4, adapterData: '0x1234' })).toMatchObject({ kind: 'decode-error' });
  });
});

import { describe, expect, it } from 'vitest';
import { buildRouteFiProtocolLabels, buildRouteFiRouteLabel, routeFiProtocolLabel, routeFiVenueKey } from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';

describe('routeFiProtocolLabel', () => {
  it('uses venueKey to distinguish v2-like venues', () => {
    expect(routeFiProtocolLabel({ protocolType: 0, venueKey: routeFiVenueKey('FST_SWAP') })).toBe('FSTSwap');
    expect(routeFiProtocolLabel({ protocolType: 0, venueKey: routeFiVenueKey('PANCAKE_V2') })).toBe('Pancake V2');
    expect(routeFiProtocolLabel({ protocolType: 0, venueKey: routeFiVenueKey('PGP_V2') })).toBe('PGPSwap V2');
  });

  it('labels infinity and uniswap v4 by venue', () => {
    expect(routeFiProtocolLabel({ protocolType: 2, venueKey: routeFiVenueKey('PANCAKE_INFINITY') })).toBe('Pancake Infinity CL');
    expect(routeFiProtocolLabel({ protocolType: 4, venueKey: routeFiVenueKey('UNISWAP_V4') })).toBe('Uniswap V4');
  });

  it('labels configured Uniswap V2 and V3 venues by their formal venue keys', () => {
    expect(routeFiProtocolLabel({ protocolType: 0, venueKey: routeFiVenueKey('UNISWAP_V2') })).toBe('Uniswap V2');
    expect(routeFiProtocolLabel({ protocolType: 1, venueKey: routeFiVenueKey('UNISWAP_V3') })).toBe('Uniswap V3');
  });

  it('does not treat UNIV2 or UNIV3 aliases as registered venue labels', () => {
    expect(routeFiProtocolLabel({ protocolType: 0, venueKey: routeFiVenueKey('UNIV2') })).toBe('V2-like');
    expect(routeFiProtocolLabel({ protocolType: 1, venueKey: routeFiVenueKey('UNIV3') })).toBe('V3-like');
  });

  it('labels native bridge by protocol type without using DEX venue fallbacks', () => {
    expect(routeFiProtocolLabel({ protocolType: 5 })).toBe('Native Bridge');
    expect(routeFiProtocolLabel({ protocolType: 5, venueKey: routeFiVenueKey('PANCAKE_V2') })).toBe('Native Bridge');
  });

  it('keeps per-hop protocol labels aligned with route legs', () => {
    const legs = [
      { protocolType: 0, venueKey: routeFiVenueKey('FST_SWAP') },
      { protocolType: 2, venueKey: routeFiVenueKey('PANCAKE_INFINITY') },
    ];

    expect(buildRouteFiProtocolLabels(legs)).toEqual(['FSTSwap', 'Pancake Infinity CL']);
    expect(buildRouteFiRouteLabel(legs)).toBe('FSTSwap -> Pancake Infinity CL');
  });

  it('uses protocolType when venueKey is not recognized', () => {
    expect(routeFiProtocolLabel({ protocolType: 0, venueKey: `0x${'0'.repeat(64)}` })).toBe('V2-like');
    expect(routeFiProtocolLabel({ protocolType: 1 })).toBe('V3-like');
    expect(routeFiProtocolLabel({ protocolType: 2 })).toBe('Infinity CL');
    expect(routeFiProtocolLabel({ protocolType: 6 })).toBe('Algebra V3');
  });

  it('uses chain profile metadata without changing global BSC venue labels', () => {
    const xLayerPresentation = {
      venueMetadata: {
        [routeFiVenueKey('POTATO_V2')]: {
          label: 'PotatoSwap V2',
          iconSrc: '/assets/pools/potatoswap.webp',
        },
      },
      unknownVenueLabel: 'X Layer venue',
    };

    expect(
      routeFiProtocolLabel(
        { protocolType: 0, venueKey: routeFiVenueKey('POTATO_V2') },
        xLayerPresentation,
      ),
    ).toBe('PotatoSwap V2');
    expect(
      routeFiProtocolLabel(
        { protocolType: 6, venueKey: routeFiVenueKey('UNKNOWN_X_LAYER') },
        xLayerPresentation,
      ),
    ).toBe('X Layer venue');
    expect(routeFiProtocolLabel({
      protocolType: 0,
      venueKey: routeFiVenueKey('PANCAKE_V2'),
    })).toBe('Pancake V2');
  });
});

import { describe, expect, it } from 'vitest';
import { buildRouteFiProtocolLabels, buildRouteFiRouteLabel, routeFiProtocolLabel, routeFiVenueKey } from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';

describe('routeFiProtocolLabel', () => {
  it('uses venueKey to distinguish v2-like venues', () => {
    expect(routeFiProtocolLabel({ protocolType: 0, venueKey: routeFiVenueKey('FST_SWAP') })).toBe('FSTSwap');
    expect(routeFiProtocolLabel({ protocolType: 0, venueKey: routeFiVenueKey('PANCAKE_V2') })).toBe('Pancake V2');
  });

  it('labels infinity and uniswap v4 by venue', () => {
    expect(routeFiProtocolLabel({ protocolType: 2, venueKey: routeFiVenueKey('PANCAKE_INFINITY') })).toBe('Pancake Infinity CL');
    expect(routeFiProtocolLabel({ protocolType: 4, venueKey: routeFiVenueKey('UNISWAP_V4') })).toBe('Uniswap V4');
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
    expect(routeFiProtocolLabel({ protocolType: 0, venueKey: `0x${'0'.repeat(64)}` })).toBe('PancakeSwap V2');
    expect(routeFiProtocolLabel({ protocolType: 1 })).toBe('PancakeSwap V3');
    expect(routeFiProtocolLabel({ protocolType: 2 })).toBe('Pancake Infinity CL');
  });
});

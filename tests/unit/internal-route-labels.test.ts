import { describe, expect, it } from 'vitest';
import { buildBscInternalAggregatorProtocolLabels } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-route';
import type { BscInternalAggregatorIntent, BscInternalAggregatorRouteLeg } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-types';
import { routeFiVenueKey } from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';

describe('Unified internal route labels', () => {
  it.each(['fourmeme', 'openfour', 'flap', 'cheese'] as const)('preserves per-hop labels for %s', (kind) => {
    const address = '0x1111111111111111111111111111111111111111' as const;
    const external: BscInternalAggregatorRouteLeg = {
      protocolType: 1, venueKey: routeFiVenueKey('PANCAKE_V3'), adapter: address,
      tokenIn: address, tokenOut: address, pool: address, fee: 2500, adapterData: '0x', poolHops: 1,
    };
    const internal = { ...external, protocolType: 7 };
    const intent = { kind } as BscInternalAggregatorIntent;
    const label = { fourmeme: 'FourMeme', openfour: 'OpenFour', flap: 'Flap', cheese: 'Cheese' }[kind];
    const route = { legs: [external, internal], poolHopCount: 2, routeHash: '0x' as const };
    expect(buildBscInternalAggregatorProtocolLabels(route, intent)).toEqual(['Pancake V3', label]);
    expect(buildBscInternalAggregatorProtocolLabels({ ...route, legs: [internal, external] }, intent)).toEqual([label, 'Pancake V3']);
  });
});

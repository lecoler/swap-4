import { describe, expect, it } from 'vitest';
import { getOpenFourContracts, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF } from '../../src/ecosystems/evm/domains/quotes/internal/openfour-contracts';
import type { InternalPoolKind } from '../../src/ecosystems/evm/domains/quotes/internal/internal-pool-types';
import type { QuoteSourceId } from '../../src/ecosystems/evm/domains/quotes/quote-source';

describe('OpenFour contract config', () => {
  it('returns BSC OpenFour contracts only', () => {
    expect(getOpenFourContracts(56)).toEqual({
      contract: '0xebe7b6c1089d9f72ad07f34e36d898e44e5e27f3',
      helper: '0x97da82f56fef1a0b974587a48135fa9da2a4e905',
    });
    expect(getOpenFourContracts(1)).toBeUndefined();
  });

  it('exposes default options and supports source types', () => {
    const kind: InternalPoolKind = 'openfour';
    const sourceId: QuoteSourceId = 'openfour';

    expect(kind).toBe('openfour');
    expect(sourceId).toBe('openfour');
    expect(OPEN_FOUR_OPTIONS).toBe(0n);
    expect(OPEN_FOUR_PROOF).toBe('0x');
  });
});

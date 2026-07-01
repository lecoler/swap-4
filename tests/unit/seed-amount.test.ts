import { describe, expect, it } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { resolveSeedAmount, resolveSeedAmounts, resolveSeedAmountUnits } from '../../src/ecosystems/evm/features/swap/core/seed-amount';

function token(symbol: string, decimals = 18): Token {
  return {
    chainId: 56,
    address: '0x0000000000000000000000000000000000000000',
    symbol,
    decimals,
  };
}

describe('seed amount strategy', () => {
  it('uses small native token seed amounts', () => {
    expect(resolveSeedAmount(token('BNB'))).toBe('0.1');
    expect(resolveSeedAmountUnits(token('BNB'))).toBe('100000000000000000');
    expect(resolveSeedAmounts(token('BNB'))).toEqual(['0.1', '1', '5']);
  });

  it('uses stablecoin seed amounts', () => {
    expect(resolveSeedAmount(token('USDT', 6))).toBe('100');
    expect(resolveSeedAmountUnits(token('USDT', 6))).toBe('100000000');
    expect(resolveSeedAmounts(token('USDT', 6))).toEqual(['100', '1000', '5000']);
  });

  it('falls back to generic token seed amounts', () => {
    expect(resolveSeedAmount(token('W'))).toBe('1');
    expect(resolveSeedAmounts(token('W'))).toEqual(['1', '10', '100']);
  });
});

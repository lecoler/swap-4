import { describe, expect, it } from 'vitest';
import { resolveGoPlusPayloadTaxBps } from '../../src/ecosystems/evm/domains/risk/goplus-tax';

describe('GoPlus display tax', () => {
  it('keeps explicit zero, normalizes fractions and rejects invalid ranges', () => {
    expect(resolveGoPlusPayloadTaxBps({ buy_tax: '0', sell_tax: '0.031' }, 'buy')).toBe(0);
    expect(resolveGoPlusPayloadTaxBps({ buy_tax: '0', sell_tax: '0.031' }, 'sell')).toBe(310);
    expect(resolveGoPlusPayloadTaxBps({ buy_tax: '2' }, 'buy')).toBeUndefined();
  });
});

import { describe, expect, it } from 'vitest';
import {
  buildInternalTaxDetails,
  resolveFlapTokenTaxRates,
  resolveFourMemeTokenTaxRates,
} from '../../src/ecosystems/evm/domains/quotes/internal/internal-token-tax';

describe('internal token tax', () => {
  it('reads FourMeme token8 buy and sell percentage units as separate basis-point rates', () => {
    const rates = resolveFourMemeTokenTaxRates({
      template: 8n << 10n,
      buyRate: 1n,
      sellRate: 5n,
    });

    expect(rates).toEqual({
      buyTaxBps: 100,
      sellTaxBps: 500,
      transferTaxBps: 0,
    });
    expect(buildInternalTaxDetails(rates, false).taxRateText).toBe('1');
    expect(buildInternalTaxDetails(rates, true).taxRateText).toBe('5');
  });

  it('does not treat regular FourMeme tokens as tax tokens even when getters return data', () => {
    expect(resolveFourMemeTokenTaxRates({
      template: 1n,
      buyRate: 5n,
      sellRate: 5n,
    })).toBeUndefined();
  });

  it('reads Flap V8Safe buy and sell rates as separate basis-point values', () => {
    const rates = resolveFlapTokenTaxRates({
      buyTaxRate: 300n,
      sellTaxRate: 500n,
    });

    expect(rates).toEqual({
      buyTaxBps: 300,
      sellTaxBps: 500,
      transferTaxBps: 0,
    });
  });

  it('omits a tax row when the current contract rates are zero', () => {
    expect(resolveFlapTokenTaxRates({
      buyTaxRate: 0n,
      sellTaxRate: 0n,
    })).toBeUndefined();
  });
});

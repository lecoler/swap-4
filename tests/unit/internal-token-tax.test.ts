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

  it('prefers Flap current directional pool-state rates over the symmetric fallback', () => {
    const rates = resolveFlapTokenTaxRates({
      fallbackTaxRate: 500n,
      poolStateData: [0, 300n, 500n, 0n, 0n, 0n],
    });

    expect(rates).toEqual({
      buyTaxBps: 300,
      sellTaxBps: 500,
      transferTaxBps: 0,
    });
  });

  it('falls back to Flap getTokenV7 taxRate when directional state is unavailable', () => {
    expect(resolveFlapTokenTaxRates({ fallbackTaxRate: 100n })).toEqual({
      buyTaxBps: 100,
      sellTaxBps: 100,
      transferTaxBps: 0,
    });
  });

  it('omits a tax row when the current contract rates are zero', () => {
    expect(resolveFlapTokenTaxRates({
      fallbackTaxRate: 500n,
      poolStateData: [0, 0n, 0n, 0n, 0n, 0n],
    })).toBeUndefined();
  });
});

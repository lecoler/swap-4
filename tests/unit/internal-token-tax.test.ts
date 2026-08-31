import { describe, expect, it } from 'vitest';
import {
  buildFlapTaxDetails,
  buildInternalTaxDetails,
  resolveFlapTokenTaxRates,
  resolveFourMemeTokenTaxRates,
} from '../../src/ecosystems/evm/domains/quotes/internal/internal-token-tax';
import { resolveCheeseTokenTaxRates } from '../../src/ecosystems/evm/domains/quotes/internal/cheese-token-tax';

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
    expect(buildInternalTaxDetails(rates, false).autoSlippageTaxRateText).toBe('1');
  });

  it('reads FourMeme token9 buy and sell percentage units as separate basis-point rates', () => {
    const rates = resolveFourMemeTokenTaxRates({
      template: 9n << 10n,
      buyRate: 10n,
      sellRate: 10n,
    });

    expect(rates).toEqual({
      buyTaxBps: 1_000,
      sellTaxBps: 1_000,
      transferTaxBps: 0,
    });
    expect(buildInternalTaxDetails(rates, false).taxRateText).toBe('10');
    expect(buildInternalTaxDetails(rates, true).taxRateText).toBe('10');
  });

  it('marks regular FourMeme internal trades as a known zero-tax path', () => {
    expect(resolveFourMemeTokenTaxRates({
      template: 1n,
      buyRate: 5n,
      sellRate: 5n,
    })).toEqual({
      buyTaxBps: 0,
      sellTaxBps: 0,
      transferTaxBps: 0,
    });
    expect(buildInternalTaxDetails(resolveFourMemeTokenTaxRates({
      template: 1n,
      buyRate: undefined,
      sellRate: undefined,
    }), false)).toMatchObject({
      taxRateText: undefined,
      autoSlippageTaxRateText: '0',
      buyTaxBps: 0,
      sellTaxBps: 0,
    });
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

  it('matches Flap BSC total-tax display without changing raw slippage tax', () => {
    const rates = resolveFlapTokenTaxRates({
      buyTaxRate: 0n,
      sellTaxRate: 100n,
    });

    expect(buildFlapTaxDetails(rates, false)).toMatchObject({
      taxRateText: '1',
      autoSlippageTaxRateText: '0',
      buyTaxBps: 100,
      sellTaxBps: 100,
      transferTaxBps: 0,
    });
    expect(buildFlapTaxDetails(rates, true)).toMatchObject({
      taxRateText: '1',
      autoSlippageTaxRateText: '1',
      buyTaxBps: 100,
      sellTaxBps: 100,
      transferTaxBps: 0,
    });
  });

  it('keeps known zero rates for auto slippage while omitting the visible tax row', () => {
    const rates = resolveFlapTokenTaxRates({
      buyTaxRate: 0n,
      sellTaxRate: 0n,
    });
    expect(rates).toEqual({ buyTaxBps: 0, sellTaxBps: 0, transferTaxBps: 0 });
    expect(buildInternalTaxDetails(rates, false)).toMatchObject({
      taxRateText: undefined,
      autoSlippageTaxRateText: '0',
    });
  });

  it('keeps unknown tax reads distinct from a confirmed zero rate', () => {
    expect(resolveFlapTokenTaxRates({})).toBeUndefined();
  });

  it('marks Cheese non-tax templates as a known zero-tax path', () => {
    const rates = resolveCheeseTokenTaxRates({
      tokenType: 0,
      buyTaxBps: undefined,
      sellTaxBps: undefined,
    });

    expect(rates).toEqual({ buyTaxBps: 0, sellTaxBps: 0, transferTaxBps: 0 });
    expect(buildInternalTaxDetails(rates, false)).toMatchObject({
      taxRateText: undefined,
      autoSlippageTaxRateText: '0',
      buyTaxBps: 0,
      sellTaxBps: 0,
      transferTaxBps: 0,
    });
  });

  it('keeps failed Cheese tax-token reads distinct from a confirmed zero rate', () => {
    expect(resolveCheeseTokenTaxRates({
      tokenType: 3,
      buyTaxBps: undefined,
      sellTaxBps: undefined,
    })).toBeUndefined();
    expect(resolveCheeseTokenTaxRates({
      tokenType: 3,
      buyTaxBps: 100n,
      sellTaxBps: 200n,
    })).toEqual({ buyTaxBps: 100, sellTaxBps: 200, transferTaxBps: 0 });
  });

  it('recognizes the current Cheese token type 4 tax ABI', () => {
    expect(resolveCheeseTokenTaxRates({
      tokenType: 4,
      buyTaxBps: 100n,
      sellTaxBps: 100n,
    })).toEqual({ buyTaxBps: 100, sellTaxBps: 100, transferTaxBps: 0 });
  });
});

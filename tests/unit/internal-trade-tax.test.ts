import { describe, expect, it } from 'vitest';
import { parseInternalTaxRateBps, resolveInternalTradeTax } from '../../src/ecosystems/evm/domains/quotes/internal/internal-trade-tax';
import type { InternalQuoteDetails } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { TokenRiskSummary } from '../../src/ecosystems/evm/domains/risk/token-risk-model';
import { resolveEffectiveSlippage } from '../../src/ecosystems/evm/features/swap/page/auto-slippage';
import { resolveTotalTaxBps } from '../../src/ecosystems/evm/components/trade-tax-breakdown';
import { resolveAdditionalTokenTaxBps } from '../../src/ecosystems/evm/components/additional-token-tax';

const main: Token = { chainId: 56, address: '0x1111111111111111111111111111111111111111', symbol: 'MAIN', decimals: 18 };
const raised: Token = { ...main, address: '0x2222222222222222222222222222222222222222', symbol: 'RAISED' };
function risk(buyTax: string, sellTax: string): TokenRiskSummary {
  return { severity: 'low', flags: [], trusted: false, items: [], sources: [{
    id: 'goplus', status: 'success', severity: 'low', flags: [], items: [], taxFormat: 'fraction', buyTax, sellTax,
  }] };
}

describe('internal trade tax sources', () => {
  it.each(['fourmeme', 'flap', 'openfour', 'cheese'] as const)('%s uses official main-token rates and only third-party settlement-token rates', (kind) => {
    const details: InternalQuoteDetails = { kind, availableTokenAddress: main.address, buyTaxBps: 300, sellTaxBps: 500 };
    const buy = resolveInternalTradeTax({ details, tokenIn: raised, tokenOut: main,
      tokenInRisk: risk('0.01', '0.02'), tokenOutRisk: risk('0.99', '0.99') });
    expect(buy).toMatchObject({ mainSide: 'out', main: { buyTaxBps: 300, sellTaxBps: 500 },
      raised: { buyTaxBps: 100, sellTaxBps: 200 }, totalTaxBps: 494 });
    const sell = resolveInternalTradeTax({ details, tokenIn: main, tokenOut: raised,
      tokenInRisk: risk('0.99', '0.99'), tokenOutRisk: risk('0.01', '0.02') });
    expect(sell).toMatchObject({ mainSide: 'in', totalTaxBps: 595 });
  });

  it('keeps missing official data unknown, even when a third-party main-token report succeeds', () => {
    expect(resolveInternalTradeTax({ details: { kind: 'fourmeme', availableTokenAddress: main.address },
      tokenIn: raised, tokenOut: main, tokenInRisk: risk('0', '0'), tokenOutRisk: risk('0', '0') })?.totalTaxBps).toBeUndefined();
  });

  it('does not invent the opposite OpenFour rate from a direction-specific fee estimate', () => {
    const result = resolveInternalTradeTax({ details: { kind: 'openfour', availableTokenAddress: main.address, taxRateText: '3.99' },
      tokenIn: raised, tokenOut: main, tokenInRisk: risk('0', '0') });
    expect(result?.main).toEqual({ buyTaxBps: 399, sellTaxBps: undefined });
    expect(result?.totalTaxBps).toBe(399);
  });

  it.each(['', ' ', '%', '-0.001', '101', 'invalid'])('rejects invalid official rate %j', (value) => {
    expect(parseInternalTaxRateBps(value)).toBeUndefined();
  });

  it('does not reinterpret the previous buy estimate as a sell rate while reversing the pair', () => {
    const result = resolveInternalTradeTax({ details: { kind: 'openfour', availableTokenAddress: main.address,
      taxRateText: '3.99', buyTaxBps: 399, autoSlippageTaxBps: 399 },
    tokenIn: main, tokenOut: raised, tokenOutRisk: risk('0', '0') });
    expect(result?.main).toEqual({ buyTaxBps: 399, sellTaxBps: undefined });
    expect(result?.totalTaxBps).toBeUndefined();
  });

  it('combines official tax and additional account deduction once, with one market buffer', () => {
    const baseTax = { available: true, slippageBps: 600, evidence: { bps: 500, source: 'internal' as const } };
    const accountOutput = { status: 'ready' as const, snapshot: {
      identity: 'internal', taxBasis: 'additional' as const, dynamicDeductionBps: 200, marketBufferBps: 100, accountAutoSlippageBps: 300,
    } };
    expect(resolveTotalTaxBps({ baseEvidence: baseTax.evidence, accountOutput })).toBe(690);
    expect(resolveAdditionalTokenTaxBps({ legacyAuto: baseTax, accountOutput })).toBe(200);
    expect(resolveEffectiveSlippage({ autoSlippageEnabled: true, manualSlippageBps: 50, legacyAuto: baseTax, accountOutput }))
      .toMatchObject({ slippageBps: 790, source: 'account-simulation' });
    expect(resolveEffectiveSlippage({ autoSlippageEnabled: false, manualSlippageBps: 50, legacyAuto: baseTax, accountOutput }))
      .toMatchObject({ slippageBps: 50, source: 'manual' });
  });

  it('does not treat additional-only evidence as a complete total or bypass the slippage maximum', () => {
    const accountOutput = { status: 'ready' as const, snapshot: {
      identity: 'internal', taxBasis: 'additional' as const, dynamicDeductionBps: 2000, marketBufferBps: 100, accountAutoSlippageBps: 2100,
    } };
    expect(resolveTotalTaxBps({ accountOutput })).toBeUndefined();
    expect(resolveEffectiveSlippage({ autoSlippageEnabled: true, manualSlippageBps: 50,
      legacyAuto: { available: false, slippageBps: 50 }, accountOutput })).toMatchObject({ source: 'manual-fallback', slippageBps: 50 });
    expect(resolveEffectiveSlippage({ autoSlippageEnabled: true, manualSlippageBps: 50,
      legacyAuto: { available: true, slippageBps: 8000, evidence: { bps: 7900, source: 'internal' } }, accountOutput }))
      .toMatchObject({ blocked: 'slippage-too-high', slippageBps: 8420 });
  });
});

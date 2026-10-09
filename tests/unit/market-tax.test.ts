import { describe, expect, it } from 'vitest';
import { mapBscMarketDetails } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-market-details';
import { resolveInternalTradeTax } from '../../src/ecosystems/evm/domains/quotes/internal/internal-trade-tax';
import { resolveMarketTaxes } from '../../src/ecosystems/evm/domains/trading/market-tax';
import { selectMarketDetails, type TradeTaxPolicy } from '../../src/ecosystems/evm/domains/trading/market-details';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { InternalQuoteDetails } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { TokenRiskSummary } from '../../src/ecosystems/evm/domains/risk/token-risk-model';
import { resolveAutoSlippageState } from '../../src/ecosystems/evm/features/swap/page/auto-slippage';

const main: Token = { chainId: 56, address: '0x1111111111111111111111111111111111111111', symbol: 'MAIN', decimals: 18 };
const raised: Token = { ...main, address: '0x2222222222222222222222222222222222222222', symbol: 'RAISED', decimals: 6 };
const risk: TokenRiskSummary = { severity: 'low', flags: [], trusted: false, items: [], sources: [{
  id: 'goplus', status: 'success', severity: 'low', flags: [], items: [], taxFormat: 'fraction', buyTax: '0.01', sellTax: '0.02',
}] };

describe('standard market tax mapping', () => {
  it('only subtracts pool fees for the mode-confirmed route, including the exact-output input-fee basis', () => {
    const policy:TradeTaxPolicy = { id: 'scoped', showPathTax: true, probeTransferTax: true, tokens: {
      [main.address]: { source: 'official', routeScope: 'market:1', buyTaxBps: 1100, sellTaxBps: 1100, buyExactOutBasisBps: 990, sellExactOutBasisBps: 990 },
    } };
    const args = { policy, tokenIn: raised, tokenOut: main, tokenInRisk: risk, tokenOutRisk: risk };
    expect(resolveMarketTaxes(args).valuationTaxBps).toBeUndefined();
    expect(resolveMarketTaxes({ ...args, routeScopes: { [main.address]: 'market:other' } }).valuationTaxBps).toBeUndefined();
    expect(resolveMarketTaxes({ ...args, routeScopes: { [main.address]: 'market:1' } }).valuationTaxBps).toBe(1100);
    expect(resolveMarketTaxes({ ...args, routeScopes: { [main.address]: 'market:1' }, exactOutput: true }).valuationTaxBps).toBe(990);
    expect(resolveMarketTaxes({ ...args, routeScopes: { [main.address]: 'market:1' } }).tokenOut?.transferTaxBps).toBeUndefined();
  });
  it.each(['fourmeme', 'flap', 'openfour', 'cheese'] as const)('preserves %s buy/sell rates, independent settlement tax and auto slippage', (kind) => {
    for (const sell of [false, true]) {
      const context = { tokenIn: sell ? main : raised, tokenOut: sell ? raised : main,
        tokenInRisk: risk, tokenOutRisk: risk };
      const details: InternalQuoteDetails = { kind, availableTokenAddress: main.address, buyTaxBps: 300, sellTaxBps: 500 };
      const legacy = resolveInternalTradeTax({ ...context, details });
      const snapshot = mapBscMarketDetails(details, { ...context, revision: 'r1' });
      const result = resolveMarketTaxes({ ...context, policy: snapshot.taxPolicy });
      expect(result.evidence?.bps).toBe(legacy?.totalTaxBps);
      expect(result.policy).toMatchObject({ showPathTax: false, probeTransferTax: false });
      expect(sell ? result.tokenIn : result.tokenOut).toMatchObject({ buyTaxBps: 300, sellTaxBps: 500 });
      expect(resolveAutoSlippageState({ fallbackBps: 100, modeTaxEvidence: result.evidence }))
        .toEqual(resolveAutoSlippageState({ fallbackBps: 100, internalTaxBps: legacy?.totalTaxBps }));
    }
  });

  it.each(['fourmeme', 'openfour', 'cheese'] as const)('normalizes %s 0/1/100 percent without guessing', (kind) => {
    for (const value of [0, 1, 100]) {
      const snapshot = mapBscMarketDetails({ kind, availableTokenAddress: main.address, progressRate: value },
        { tokenIn: raised, tokenOut: main, revision: 'r1' });
      expect(snapshot.details[0].progressRate).toBe(value / 100);
    }
  });

  it('keeps missing official tax unknown and does not reinterpret a cached buy rate after reversal', () => {
    const snapshot = mapBscMarketDetails({ kind: 'openfour', availableTokenAddress: main.address,
      taxRateText: '3.99', autoSlippageTaxBps: 399 }, { tokenIn: raised, tokenOut: main, revision: 'r1' });
    const sell = resolveMarketTaxes({ policy: snapshot.taxPolicy, tokenIn: main, tokenOut: raised, tokenInRisk: risk, tokenOutRisk: risk });
    expect(sell.tokenIn).toMatchObject({ buyTaxBps: 399, sellTaxBps: undefined });
    expect(sell.evidence).toBeUndefined();
    expect(sell.thirdPartyTaxBps).toBeUndefined();
  });

  it('supports two official tokens independently of progress, platform or execution protocol', () => {
    const a = { ...main, chainId: 4663 }; const b = { ...raised, chainId: 4663 };
    const policy: TradeTaxPolicy = { id: 'external:r1', showPathTax: true, probeTransferTax: true, tokens: {
      [a.address]: { source: 'official', sellTaxBps: 300, sellBasisBps: 100, buyTaxBps: 200, transferTaxBps: 0 },
      [b.address]: { source: 'official', buyTaxBps: 500, buyBasisBps: 0, sellTaxBps: 700 },
    } };
    const taxes = resolveMarketTaxes({ policy, tokenIn: a, tokenOut: b });
    expect(taxes.evidence).toEqual({ bps: 100, source: 'internal' });
    expect(taxes.tokenOut?.buyTaxBps).toBe(500); // 展示费率与额外损耗基准不混用。
    expect(taxes.tokenIn?.transferTaxBps).toBe(0);
    const snapshot = { chainId: 4663, tokenAddresses: [a.address, b.address], sourceId: 'external:test', revision: 'r1',
      updatedAt: 1, status: 'ready' as const, details: [
        { tokenAddress: a.address, progressRate: 0 }, { tokenAddress: b.address, progressRate: 1 },
      ], taxPolicy: policy };
    expect(selectMarketDetails(snapshot, a, b)?.tokenAddress).toBe(b.address);
    expect(selectMarketDetails(snapshot, b, a)?.progressRate).toBe(0);
    expect(selectMarketDetails(snapshot, main, raised)).toBeUndefined();
    expect(resolveMarketTaxes({ policy, tokenIn: a, tokenOut: b })).toEqual(taxes);
  });

  it('preserves zero and rejects malformed rates without silently falling back to token risk', () => {
    const policy: TradeTaxPolicy = { id: 'test', showPathTax: false, probeTransferTax: false, tokens: {
      [main.address]: { source: 'official', buyTaxBps: 0, sellTaxBps: Number.NaN, transferTaxBps: -1 },
      [raised.address]: { source: 'official', buyTaxBps: 10_001, sellTaxBps: 0 },
    } };
    const buy = resolveMarketTaxes({ policy, tokenIn: raised, tokenOut: main, tokenInRisk: risk, tokenOutRisk: risk });
    expect(buy.evidence?.bps).toBe(0);
    expect(buy.tokenOut?.transferTaxBps).toBeUndefined();
    expect(resolveMarketTaxes({ policy, tokenIn: main, tokenOut: raised, tokenInRisk: risk, tokenOutRisk: risk }).evidence).toBeUndefined();
  });
});

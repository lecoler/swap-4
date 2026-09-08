import { describe, expect, it } from 'vitest';
import { reduceSwapQuote, type SwapQuoteState } from '../../src/ecosystems/evm/features/swap/page/use-swap-quote-state';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';

const preview = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT' as const, expectedAmountOut: '100' };
const quote: QuoteResult = { sourceId: 'external:fixture', requestKey: 'current', preview, routeLabel: 'fixture', routeTokens: [], raw: {} };
const ready: SwapQuoteState = {
  currentQuoteKey: 'current',
  previewKey: 'current',
  executablePreviewKey: 'current',
  preview,
  quoteResult: quote,
  finalQuote: { finalQuoteId: 'final', needApprove: false, swapTx: { to: '0x1111111111111111111111111111111111111111', data: '0x' } },
  estimatedQuoteActive: false,
  quotePollingActive: false,
};

describe('quote session invariants', () => {
  it('keeps the display snapshot while releasing amount-specific execution', () => {
    const next = reduceSwapQuote(ready, { type: 'input-changed' });
    expect(next.preview).toBe(preview);
    expect(next.previewKey).toBe('current');
    expect(next.executablePreviewKey).toBe('');
    expect(next.finalQuote).toBeUndefined();
    expect(next.quoteResult).toBeUndefined();
  });

  it('never lets a late result restore execution after the requested amount changed', () => {
    const next = reduceSwapQuote(ready, { type: 'request', key: 'new-amount' });
    expect(next.executablePreviewKey).toBe('');
    expect(reduceSwapQuote(next, { type: 'confirmed', result: quote })).toBe(next);
    const current = { ...quote, requestKey: 'new-amount' };
    expect(reduceSwapQuote(next, { type: 'confirmed', result: current })).toMatchObject({
      currentQuoteKey: 'new-amount', previewKey: 'new-amount', executablePreviewKey: 'new-amount', quoteResult: current,
    });
  });

  it('does not promote cached display data to executable data', () => {
    const next = reduceSwapQuote(ready, { type: 'request', key: 'cached', preview });
    expect(next.previewKey).toBe('cached');
    expect(next.executablePreviewKey).toBe('');
    expect(next.finalQuote).toBeUndefined();
  });

  it('clears all quote authority together when the pair or completed submission changes', () => {
    const next = reduceSwapQuote(ready, { type: 'clear', keepRate: false, keepInternal: false });
    expect(next).toEqual({
      currentQuoteKey: '',
      previewKey: '',
      executablePreviewKey: '',
      estimatedQuoteActive: false,
      quotePollingActive: false,
      quoteRate: undefined,
      lastInternalQuoteResult: undefined,
    });
    expect(reduceSwapQuote(next, { type: 'confirmed', result: quote })).toBe(next);
  });
});

import { describe, expect, it } from 'vitest';
import { deriveQuoteDisplayState, selectDisplayQuoteResult } from '../../src/ecosystems/evm/features/swap/quote/quote-display';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';

const internalQuote: QuoteResult = {
  sourceId: 'fourmeme',
  requestKey: 'internal_1',
  routeLabel: 'FourMeme',
  routeTokens: ['0x0', '0x1'],
  internalDetails: {
    kind: 'fourmeme',
    progressRate: 42,
  },
  raw: {},
};

const routeFiQuote: QuoteResult = {
  sourceId: 'routefi',
  requestKey: 'routefi_1',
  routeLabel: 'RouteFi',
  routeTokens: ['0x0', '0x1'],
  raw: {},
};

describe('quote display state', () => {
  it('is idle without an active amount', () => {
    expect(
      deriveQuoteDisplayState({
        hasActiveAmount: false,
        hasPreview: false,
        hasEstimate: false,
        isPreviewExecutable: false,
        isLoading: false,
        hasError: false,
      }).mode,
    ).toBe('idle');
  });

  it('marks local estimates as not submittable', () => {
    const state = deriveQuoteDisplayState({
      hasActiveAmount: true,
      hasPreview: false,
      hasEstimate: true,
      isPreviewExecutable: false,
      isLoading: false,
      hasError: false,
    });

    expect(state.mode).toBe('estimated');
    expect(state.canSubmit).toBe(false);
  });

  it('shows a spinner while confirming an estimate', () => {
    const state = deriveQuoteDisplayState({
      hasActiveAmount: true,
      hasPreview: false,
      hasEstimate: true,
      isPreviewExecutable: false,
      isLoading: true,
      hasError: false,
    });

    expect(state.mode).toBe('confirming');
    expect(state.showInputSpinner).toBe(true);
  });

  it('allows submit only when the preview is executable', () => {
    const state = deriveQuoteDisplayState({
      hasActiveAmount: true,
      hasPreview: true,
      hasEstimate: false,
      isPreviewExecutable: true,
      isLoading: false,
      hasError: false,
    });

    expect(state.mode).toBe('confirmed');
    expect(state.canSubmit).toBe(true);
  });

  it('keeps the last internal details visible while a refreshed quote is pending', () => {
    expect(
      selectDisplayQuoteResult({
        hasActiveAmount: true,
        lastInternalQuoteResult: internalQuote,
      }),
    ).toBe(internalQuote);
  });

  it('prefers the fresh quote result over the cached internal details', () => {
    expect(
      selectDisplayQuoteResult({
        hasActiveAmount: true,
        quoteResult: routeFiQuote,
        lastInternalQuoteResult: internalQuote,
      }),
    ).toBe(routeFiQuote);
  });

  it('uses seed quote details only before the user enters an amount', () => {
    expect(
      selectDisplayQuoteResult({
        hasActiveAmount: false,
        seedQuoteResult: internalQuote,
        lastInternalQuoteResult: routeFiQuote,
      }),
    ).toBe(internalQuote);
  });
});

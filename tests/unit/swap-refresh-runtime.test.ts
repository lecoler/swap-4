import { describe, expect, it } from 'vitest';
import type { SwapRefreshEffectInput } from '../../src/ecosystems/evm/features/swap/page/swap-refresh-runtime';
import { canRefreshSwapQuote } from '../../src/ecosystems/evm/features/swap/page/swap-refresh-runtime';

type QuoteRefreshInput = Pick<
  SwapRefreshEffectInput,
  | 'currentQuoteKey'
  | 'estimatedQuoteActive'
  | 'hasActiveAmount'
  | 'pollingQuoteContext'
  | 'quotePollingSubmitting'
  | 'status'
>;

function buildInput(overrides: Partial<QuoteRefreshInput> = {}): QuoteRefreshInput {
  return {
    currentQuoteKey: 'quote-key',
    estimatedQuoteActive: false,
    hasActiveAmount: true,
    pollingQuoteContext: {} as QuoteRefreshInput['pollingQuoteContext'],
    quotePollingSubmitting: false,
    status: 'previewReady',
    ...overrides,
  };
}

describe('RouteFi swap quote refresh gate', () => {
  it('keeps refreshing a ready quote after its display freshness expires', () => {
    expect(canRefreshSwapQuote(buildInput())).toBe(true);
  });

  it('requires a stable amount quote context and pauses while submitting', () => {
    expect(canRefreshSwapQuote(buildInput({ currentQuoteKey: '' }))).toBe(false);
    expect(canRefreshSwapQuote(buildInput({ pollingQuoteContext: undefined }))).toBe(false);
    expect(canRefreshSwapQuote(buildInput({ hasActiveAmount: false }))).toBe(false);
    expect(canRefreshSwapQuote(buildInput({ quotePollingSubmitting: true }))).toBe(false);
  });

  it('lets the initial executable quote replace a display estimate', () => {
    expect(canRefreshSwapQuote(buildInput({
      estimatedQuoteActive: true,
      status: 'previewLoading',
    }))).toBe(true);
    expect(canRefreshSwapQuote(buildInput({ estimatedQuoteActive: true }))).toBe(false);
  });
});

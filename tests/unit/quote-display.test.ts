import { describe, expect, it } from 'vitest';
import {
  deriveQuoteDisplayState,
  isCurrentQuoteAmount,
  selectDisplayQuoteResult,
} from '../../src/ecosystems/evm/features/swap/quote/quote-display';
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

const routeFiQuote: QuoteResult = { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' },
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

  it('does not expose quote details before the user enters an amount', () => {
    expect(
      selectDisplayQuoteResult({
        hasActiveAmount: false,
        lastInternalQuoteResult: routeFiQuote,
      }),
    ).toBeUndefined();
  });

  it('rejects the previous exact-output quote immediately after the receive amount changes', () => {
    const quoteResult: QuoteResult = {
      ...internalQuote,
      inputAmount: '5000000000000000000',
      outputAmount: '1000000000000000000',
    };

    expect(isCurrentQuoteAmount({
      quoteResult,
      editedSide: 'receive',
      activeAmountUnits: '10000000000000000000',
    })).toBe(false);
    expect(isCurrentQuoteAmount({
      quoteResult,
      editedSide: 'receive',
      activeAmountUnits: '1000000000000000000',
    })).toBe(true);
  });

  it('rejects incomplete quote amounts from price-impact calculation', () => {
    expect(isCurrentQuoteAmount({
      quoteResult: {
        inputAmount: '1000000000000000000',
      },
      editedSide: 'pay',
      activeAmountUnits: '1000000000000000000',
    })).toBe(false);
  });

  it('rejects equal-sized quotes from the previous pair, direction or chain when calculating impact', () => {
    const a = '0x0000000000000000000000000000000000000001', b = '0x0000000000000000000000000000000000000002';
    const request = { chainId: 4663, tokenIn: a, tokenOut: b, quoteSide: 'EXACT_INPUT', feeMode: 'FROM_INPUT', slippageBps: 100 } as const;
    const options = { quoteResult: { inputAmount: '100', outputAmount: '100', previewRequest: request },
      editedSide: 'pay' as const, activeAmountUnits: '100', context: { chainId: 4663, tokenIn: a, tokenOut: b } };
    expect(isCurrentQuoteAmount(options)).toBe(true);
    expect(isCurrentQuoteAmount({ ...options, context: { ...options.context, tokenIn: b, tokenOut: a } })).toBe(false);
    expect(isCurrentQuoteAmount({ ...options, context: { ...options.context, tokenOut: a } })).toBe(false);
    expect(isCurrentQuoteAmount({ ...options, context: { ...options.context, chainId: 56 } })).toBe(false);
    expect(isCurrentQuoteAmount({ ...options, editedSide: 'receive' })).toBe(false);
  });

  it('rejects an unconfirmed provisional amount', () => {
    expect(isCurrentQuoteAmount({
      quoteResult: {
        provisional: true,
        inputAmount: '5000000000000000000',
        outputAmount: '1000000000000000000',
      },
      editedSide: 'receive',
      activeAmountUnits: '1000000000000000000',
    })).toBe(false);
  });

  it('keeps impact available for a real current-amount quote while discovery continues', () => {
    const quoteResult = { provisional: true, amountQuoteConfirmed: true, inputAmount: '100', outputAmount: '200' };
    expect(isCurrentQuoteAmount({ quoteResult, editedSide: 'pay', activeAmountUnits: '100' })).toBe(true);
    expect(isCurrentQuoteAmount({ quoteResult, editedSide: 'pay', activeAmountUnits: '101' })).toBe(false);
  });

  it('compares quote quantities numerically and rejects malformed values', () => {
    const quoteResult = {
      inputAmount: '0100',
      outputAmount: '200',
    };

    expect(isCurrentQuoteAmount({
      quoteResult,
      editedSide: 'pay',
      activeAmountUnits: '100',
    })).toBe(true);
    expect(isCurrentQuoteAmount({
      quoteResult,
      editedSide: 'pay',
      activeAmountUnits: 'not-a-number',
    })).toBe(false);
  });
});
